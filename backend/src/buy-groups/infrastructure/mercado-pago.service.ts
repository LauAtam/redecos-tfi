import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  Customer,
  CustomerCard,
  MercadoPagoConfig,
  Order,
  Payment,
} from 'mercadopago';
import type { Options as MercadoPagoRequestOptions } from 'mercadopago/dist/types';
import { AppConfig as SdkAppConfig } from 'mercadopago/dist/utils/config';

const MP_TIMEOUT_MS = 15000;
const OFFICIAL_MP_API_BASE_URL = 'https://api.mercadopago.com';
const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

@Injectable()
export class MercadoPagoService {
  private readonly logger = new Logger(MercadoPagoService.name);
  private readonly accessToken: string;
  private readonly isProduction: boolean;
  private readonly bypassPayments: boolean;
  private readonly apiBaseUrl: string;

  constructor(private readonly config: ConfigService) {
    const nodeEnv = (this.config.get<string>('NODE_ENV') || '').trim().toLowerCase();
    this.accessToken = (this.config.get<string>('MERCADO_PAGO_ACCESS_TOKEN') || '').trim();
    this.isProduction = nodeEnv === 'production';
    this.bypassPayments = this.config.get<string>('BYPASS_PAYMENTS') === 'true';
    this.apiBaseUrl = this.resolveApiBaseUrl(nodeEnv);

    this.logger.log(
      `MercadoPagoService inicializado | Producción: ${this.isProduction} | Credencial configurada: ${Boolean(this.accessToken && !this.accessToken.startsWith('MOCK_'))} | Bypass: ${this.bypassPayments}`,
    );
  }

  private resolveApiBaseUrl(nodeEnv: string): string {
    if (nodeEnv !== 'test') {
      return OFFICIAL_MP_API_BASE_URL;
    }

    const rawBaseUrl = (this.config.get<string>('MERCADO_PAGO_API_BASE_URL') || '').trim();
    if (!rawBaseUrl) {
      return OFFICIAL_MP_API_BASE_URL;
    }

    try {
      const parsed = new URL(rawBaseUrl);
      const isAllowedProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      const isLoopbackHost = ALLOWED_LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
      if (
        isAllowedProtocol &&
        isLoopbackHost &&
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash
      ) {
        return parsed.href.replace(/\/+$/, '');
      }
    } catch {
      // Fall through to official endpoint when override URL is invalid.
    }

    this.logger.warn(
      'Ignorando MERCADO_PAGO_API_BASE_URL inválido o no loopback; usando endpoint oficial de Mercado Pago.',
    );
    return OFFICIAL_MP_API_BASE_URL;
  }

  private assertNotFailingOpenInProduction(): boolean {
    const wantsMock =
      this.bypassPayments ||
      !this.accessToken ||
      this.accessToken.startsWith('MOCK_');

    if (this.isProduction && wantsMock) {
      throw new InternalServerErrorException(
        'Configuración de Mercado Pago inválida: no se permite bypass ni credenciales vacías/MOCK en producción.',
      );
    }

    return wantsMock;
  }

  /**
   * Crea una configuración nueva por llamada para evitar que los clientes del SDK
   * muten `options` compartidas entre requests concurrentes (idempotencyKey / meliSessionId).
   */
  private createSdkConfig(options?: MercadoPagoRequestOptions): MercadoPagoConfig {
    return new MercadoPagoConfig({
      accessToken: this.accessToken,
      options: {
        timeout: MP_TIMEOUT_MS,
        maxRetries: 0,
        ...options,
      },
    });
  }

  private async runWithSdkBaseUrl<T>(operation: () => Promise<T>): Promise<T> {
    if (this.apiBaseUrl === OFFICIAL_MP_API_BASE_URL) {
      return operation();
    }

    const mutableConfig = SdkAppConfig as { BASE_URL: string };
    const previousBaseUrl = mutableConfig.BASE_URL;
    mutableConfig.BASE_URL = this.apiBaseUrl;
    try {
      return await operation();
    } finally {
      mutableConfig.BASE_URL = previousBaseUrl;
    }
  }

  private extractRawError(error: unknown): Record<string, any> {
    if (!error || typeof error !== 'object') {
      return {};
    }

    const err = error as Record<string, any>;
    if (err.raw && typeof err.raw === 'object') {
      return err.raw;
    }

    if (typeof err.message === 'string' && err.message.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(err.message);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch {
        // Fall through to structured properties when message is not JSON.
      }
    }

    return {
      ...(typeof err.message === 'string' ? { message: err.message } : {}),
      ...(typeof err.status === 'number' ? { status: err.status } : {}),
      ...(Array.isArray(err.causes) && err.causes.length > 0 ? { cause: err.causes } : {}),
      ...(Array.isArray(err.cause) && err.cause.length > 0 ? { cause: err.cause } : {}),
      ...(Array.isArray(err.errors) && err.errors.length > 0 ? { errors: err.errors } : {}),
    };
  }

  private resolveCardPaymentType(
    paymentMethodId: string,
    explicitType?: 'credit_card' | 'debit_card',
  ): 'credit_card' | 'debit_card' {
    if (explicitType === 'credit_card' || explicitType === 'debit_card') {
      return explicitType;
    }
    const normalized = String(paymentMethodId || '').trim().toLowerCase();
    return normalized.startsWith('deb') || normalized === 'maestro'
      ? 'debit_card'
      : 'credit_card';
  }

  private normalizeOrderStatus(payload: any): string | null {
    const order = payload?.data ?? payload;
    const status = String(order?.status || '').toLowerCase();
    const statusDetail = String(
      order?.status_detail || order?.transactions?.payments?.[0]?.status_detail || '',
    ).toLowerCase();

    if (status === 'processed' || status === 'approved') {
      return 'approved';
    }
    if (status === 'authorized') {
      return 'authorized';
    }
    if (status === 'action_required') {
      return statusDetail === 'waiting_capture' ? 'authorized' : 'in_process';
    }
    if (
      status === 'processing' ||
      status === 'in_review' ||
      status === 'created' ||
      status === 'pending' ||
      status === 'in_process'
    ) {
      return 'in_process';
    }
    if (status === 'canceled' || status === 'cancelled' || status === 'expired') {
      return 'cancelled';
    }
    if (status === 'refunded') {
      return 'refunded';
    }
    if (status === 'failed' || status === 'rejected') {
      return 'rejected';
    }
    return null;
  }

  private hasOrderError(data: any): boolean {
    const orderData = data?.data ?? data;
    return (
      orderData?.status === 'failed' ||
      (Array.isArray(data?.errors) && data.errors.length > 0)
    );
  }

  private async postOrderAction(
    orderId: string,
    action: 'capture' | 'cancel' | 'refund',
    idempotencyKey?: string,
    actionLabel?: string,
  ): Promise<boolean> {
    const isMock = this.assertNotFailingOpenInProduction();
    if (isMock || (!this.isProduction && orderId.includes('mock'))) {
      this.logger.log(`Ejecutando acción simulada (${action}) sobre orden: ${orderId}`);
      return true;
    }

    try {
      const effectiveKey = idempotencyKey || `${action}-${orderId}`;
      const orderClient = new Order(this.createSdkConfig({ idempotencyKey: effectiveKey }));
      const data = await this.runWithSdkBaseUrl(() => {
        if (action === 'capture') {
          return orderClient.capture({ id: orderId });
        }
        if (action === 'cancel') {
          return orderClient.cancel({ id: orderId });
        }
        return orderClient.refund({ id: orderId });
      });

      if (this.hasOrderError(data)) {
        const msg = (data as any)?.errors?.[0]?.message || (data as any)?.message || 'unknown';
        this.logger.error(
          `Error al ${actionLabel || action} orden ${orderId}: ${msg}`,
        );
        return false;
      }

      this.logger.log(`Orden ${orderId} procesada con éxito (${action}).`);
      return true;
    } catch (error: any) {
      const raw = this.extractRawError(error);
      const status = raw?.status ?? error?.status;
      const msg = raw?.errors?.[0]?.message || raw?.message || error?.message || 'unknown';
      if (status) {
        this.logger.error(
          `Error al ${actionLabel || action} orden ${orderId} (HTTP ${status}): ${msg}`,
        );
      } else {
        this.logger.error(`Excepción en ${action} (${orderId}): ${msg}`);
      }
      return false;
    }
  }

  async createPreauthorizedPayment(
    amount: number,
    token: string,
    email: string,
    paymentMethodId: string,
    customerId?: string,
    idempotencyKey?: string,
    paymentTypeId?: 'credit_card' | 'debit_card',
    externalReference?: string,
    options?: {
      payerFirstName?: string;
      payerLastName?: string;
      itemId?: string;
      itemDescription?: string;
      itemCategoryId?: string;
      itemQuantity?: number;
      itemUnitPrice?: number;
      deviceId?: string;
      statementDescriptor?: string;
      payerIdentificationType?: string;
      payerIdentificationNumber?: string;
      payerRegistrationDate?: string | Date;
    },
  ): Promise<{ id: string; status: string }> {
    if (this.assertNotFailingOpenInProduction()) {
      this.logger.warn('Simulando orden pre-autorizada en Mercado Pago (entorno no productivo).');
      return { id: `mp_order_mock_${crypto.randomUUID()}`, status: 'authorized' };
    }

    try {
      const effectiveIdempotencyKey = idempotencyKey || crypto.randomUUID();
      const paymentType = this.resolveCardPaymentType(paymentMethodId, paymentTypeId);
      const formattedAmount = Number(amount).toFixed(2);

      // El token de una tarjeta guardada solo se acepta con su customer_id, y Orders API
      // rechaza combinar customer_id con email (el email ya pertenece al customer).
      const payer: Record<string, any> = customerId ? { customer_id: customerId } : { email };
      if (options?.payerFirstName || options?.payerLastName) {
        payer.first_name = options.payerFirstName;
        payer.last_name = options.payerLastName;
      }
      if (options?.payerIdentificationType || options?.payerIdentificationNumber) {
        payer.identification = {
          type: options.payerIdentificationType ?? '',
          number: options.payerIdentificationNumber ?? '',
        };
      }

      const additionalInfo: Record<string, any> = {};
      if (options?.payerRegistrationDate) {
        const registrationDate = new Date(options.payerRegistrationDate);
        if (!Number.isNaN(registrationDate.getTime())) {
          additionalInfo['payer.registration_date'] = registrationDate.toISOString();
        }
      }

      const items: Array<Record<string, any>> | undefined =
        options?.itemId ||
        options?.itemDescription ||
        options?.itemCategoryId ||
        options?.itemQuantity ||
        options?.itemUnitPrice
          ? [
              {
                external_code: String(options.itemId || '').replace(/-/g, '').slice(0, 30),
                title: options.itemDescription || '',
                description: options.itemDescription || '',
                ...(options.itemCategoryId ? { category_id: String(options.itemCategoryId) } : {}),
                ...(options.itemQuantity ? { quantity: Number(options.itemQuantity) } : {}),
                ...(options.itemUnitPrice
                  ? { unit_price: Number(options.itemUnitPrice).toFixed(2) }
                  : {}),
              },
            ]
          : undefined;

      const requestBody: Record<string, any> = {
        type: 'online',
        processing_mode: 'automatic',
        external_reference: (externalReference || effectiveIdempotencyKey).slice(0, 64),
        total_amount: formattedAmount,
        payer,
        ...(items ? { items } : {}),
        ...(Object.keys(additionalInfo).length ? { additional_info: additionalInfo } : {}),
        transactions: {
          payments: [
            {
              amount: formattedAmount,
              payment_method: {
                id: paymentMethodId.toLowerCase(),
                type: paymentType,
                token,
                installments: 1,
                ...(options?.statementDescriptor
                  ? { statement_descriptor: options.statementDescriptor }
                  : {}),
              },
            },
          ],
        },
      };

      if (paymentType === 'credit_card') {
        requestBody.capture_mode = 'manual';
      }

      this.logger.log(
        `Enviando orden a MP (/v1/orders) | Monto: $${formattedAmount} | Método: ${paymentMethodId} (${paymentType}) | IdempotencyKey: ${effectiveIdempotencyKey}`,
      );

      const orderClient = new Order(
        this.createSdkConfig({
          idempotencyKey: effectiveIdempotencyKey,
          ...(options?.deviceId ? { meliSessionId: options.deviceId } : {}),
        }),
      );

      const data: any = await this.runWithSdkBaseUrl(() =>
        orderClient.create({ body: requestBody as any }),
      );
      const orderData = data?.data ?? data;

      if (this.hasOrderError(data)) {
        const reasons = (Array.isArray(data?.errors) ? data.errors : [])
          .flatMap((item: any) => [item?.code, ...(item?.details ?? [])])
          .filter(Boolean)
          .join(' | ');
        this.logger.error(
          `Error en Mercado Pago al crear orden (HTTP ${data?.api_response?.status ?? 200}): ${reasons || 'sin detalle'}`,
        );
        const error = new Error(
          data?.errors?.[0]?.message ||
            data?.message ||
            'Error al comunicarse con Mercado Pago.',
        );
        (error as any).raw = data;
        throw error;
      }

      const normalizedStatus = this.normalizeOrderStatus(orderData) || 'in_process';
      this.logger.log(`Orden creada con éxito en MP: ${orderData.id} (estado: ${normalizedStatus})`);
      return { id: String(orderData.id), status: normalizedStatus };
    } catch (error: any) {
      if (error?.raw) {
        this.logger.error(`Excepción en createPreauthorizedPayment: ${error.message}`);
        throw error;
      }

      const raw = this.extractRawError(error);
      const reasons = (Array.isArray(raw?.errors) ? raw.errors : [])
        .flatMap((item: any) => [item?.code, ...(item?.details ?? [])])
        .filter(Boolean)
        .join(' | ');
      const status = raw?.status ?? error?.status;
      if (status) {
        this.logger.error(
          `Error en Mercado Pago al crear orden (HTTP ${status}): ${reasons || raw?.message || 'sin detalle'}`,
        );
      }

      const message =
        raw?.errors?.[0]?.message ||
        raw?.message ||
        error?.message ||
        'Error al comunicarse con Mercado Pago.';
      this.logger.error(`Excepción en createPreauthorizedPayment: ${message}`);
      const wrapped = new Error(message);
      (wrapped as any).raw = raw;
      throw wrapped;
    }
  }

  async capturePayment(orderId: string, idempotencyKey?: string): Promise<boolean> {
    return this.postOrderAction(orderId, 'capture', idempotencyKey, 'capturar');
  }

  async cancelPayment(orderId: string, idempotencyKey?: string): Promise<boolean> {
    const cancelled = await this.postOrderAction(orderId, 'cancel', idempotencyKey, 'cancelar/liberar');
    return cancelled || (await this.isPaymentAlreadyReleased(orderId));
  }

  /**
   * Mercado Pago cancela solo las reservas que no se capturan a tiempo. En ese caso la orden puede
   * seguir informando `waiting_capture` y rechazar la cancelación, por lo que se consulta el pago.
   * Solo devuelve true si todos los pagos de la orden figuran sin fondos retenidos.
   */
  private async isPaymentAlreadyReleased(orderId: string): Promise<boolean> {
    try {
      const orderClient = new Order(this.createSdkConfig());
      const order: any = await this.runWithSdkBaseUrl(() => orderClient.get({ id: orderId }));
      const reference = (order?.data ?? order)?.external_reference;
      if (!reference) return false;

      const paymentClient = new Payment(this.createSdkConfig());
      const search: any = await this.runWithSdkBaseUrl(() =>
        paymentClient.search({ options: { external_reference: reference } }),
      );
      const payments: any[] = Array.isArray(search?.results) ? search.results : [];
      const released =
        payments.length > 0 &&
        payments.every((payment) => ['cancelled', 'rejected'].includes(payment?.status));
      if (released) {
        this.logger.log(`La reserva de la orden ${orderId} ya estaba liberada en Mercado Pago.`);
      }
      return released;
    } catch (error: any) {
      this.logger.error(`No se pudo verificar la liberación de la orden ${orderId}: ${error.message}`);
      return false;
    }
  }

  async refundPayment(orderId: string, idempotencyKey?: string): Promise<boolean> {
    return this.postOrderAction(orderId, 'refund', idempotencyKey, 'reembolsar');
  }

  async getPaymentStatus(orderId: string): Promise<string | null> {
    if (this.assertNotFailingOpenInProduction() || (!this.isProduction && orderId.includes('mock'))) {
      return null;
    }

    try {
      const orderClient = new Order(this.createSdkConfig());
      const data = await this.runWithSdkBaseUrl(() => orderClient.get({ id: orderId }));
      return this.normalizeOrderStatus(data);
    } catch {
      return null;
    }
  }

  /**
   * Devuelve el documento del titular guardado en Mercado Pago, o null si no está disponible.
   * Es un dato opcional para prevención de fraude: su ausencia nunca debe impedir el pago.
   */
  async getSavedCardIdentification(
    customerId: string,
    cardId: string,
  ): Promise<{ type: string; number: string } | null> {
    if (this.assertNotFailingOpenInProduction() || (!this.isProduction && customerId.includes('mock'))) {
      return null;
    }

    try {
      const cardClient = new CustomerCard(this.createSdkConfig());
      const card: any = await this.runWithSdkBaseUrl(() =>
        cardClient.get({ customerId, cardId }),
      );
      const { type, number } = card?.cardholder?.identification ?? {};
      return type && number ? { type: String(type), number: String(number) } : null;
    } catch (error: any) {
      const status = error?.status;
      if (status) {
        this.logger.warn(`No se pudo consultar la tarjeta guardada (HTTP ${status}).`);
      } else {
        this.logger.warn(`Excepción al consultar la tarjeta guardada: ${error.message}`);
      }
      return null;
    }
  }

  async getOrCreateCustomer(email: string): Promise<string> {
    if (this.assertNotFailingOpenInProduction()) {
      this.logger.warn('Simulando creación de cliente en Mercado Pago (entorno no productivo).');
      return `mp_cust_mock_${crypto.randomUUID().substring(0, 8)}`;
    }

    try {
      try {
        const searchClient = new Customer(this.createSdkConfig());
        const searchData: any = await this.runWithSdkBaseUrl(() =>
          searchClient.search({ options: { email } }),
        );
        if (searchData?.results && searchData.results.length > 0 && searchData.results[0]?.id) {
          this.logger.log(`Cliente encontrado en Mercado Pago: ${searchData.results[0].id}`);
          return String(searchData.results[0].id);
        }
      } catch {
        // Fall through to customer creation when search fails.
      }

      this.logger.log('Creando nuevo cliente en Mercado Pago.');
      const createClient = new Customer(this.createSdkConfig());
      const createData: any = await this.runWithSdkBaseUrl(() =>
        createClient.create({ body: { email } }),
      );

      this.logger.log(`Cliente creado con éxito: ${createData.id}`);
      return String(createData.id);
    } catch (error: any) {
      const raw = this.extractRawError(error);
      const status = raw?.status ?? error?.status;
      if (status) {
        this.logger.error(`Error al crear cliente en Mercado Pago (HTTP ${status}).`);
      }
      const message = raw?.message || error?.message || 'Error al crear cliente en Mercado Pago';
      this.logger.error(`Excepción en getOrCreateCustomer: ${message}`);
      throw new Error(message);
    }
  }

  async saveCard(
    customerId: string,
    token: string,
  ): Promise<{ id: string; last_four: string; brand: string; expiration_mo: number; expiration_yr: number }> {
    const isMock = this.assertNotFailingOpenInProduction();
    if (isMock || (!this.isProduction && customerId.includes('mock'))) {
      this.logger.warn('Simulando guardado de tarjeta en Mercado Pago (entorno no productivo).');
      return {
        id: `mp_card_mock_${crypto.randomUUID().substring(0, 8)}`,
        last_four: '1234',
        brand: 'visa',
        expiration_mo: 12,
        expiration_yr: 2030,
      };
    }

    try {
      const cardClient = new CustomerCard(this.createSdkConfig());
      const data: any = await this.runWithSdkBaseUrl(() =>
        cardClient.create({ customerId, body: { token } }),
      );

      this.logger.log(`Tarjeta guardada con éxito en Mercado Pago: ${data.id}`);
      return {
        id: String(data.id),
        last_four: String(data.last_four_digits),
        brand: String(data.payment_method?.id || 'card'),
        expiration_mo: Number(data.expiration_month),
        expiration_yr: Number(data.expiration_year),
      };
    } catch (error: any) {
      const raw = this.extractRawError(error);
      const status = raw?.status ?? error?.status;
      if (status) {
        this.logger.error(`Error al guardar tarjeta en Mercado Pago (HTTP ${status}).`);
      }
      const message = raw?.message || error?.message || 'Error al guardar tarjeta en Mercado Pago';
      this.logger.error(`Excepción en saveCard: ${message}`);
      const wrapped = new Error(message);
      (wrapped as any).raw = raw;
      throw wrapped;
    }
  }

  async deleteCard(customerId: string, cardId: string): Promise<boolean> {
    const isMock = this.assertNotFailingOpenInProduction();
    if (
      isMock ||
      (!this.isProduction && (customerId.includes('mock') || cardId.includes('mock')))
    ) {
      this.logger.warn(`Simulando eliminación de tarjeta ${cardId} en Mercado Pago.`);
      return true;
    }

    try {
      const cardClient = new CustomerCard(this.createSdkConfig());
      await this.runWithSdkBaseUrl(() => cardClient.remove({ customerId, cardId }));
      this.logger.log(`Tarjeta ${cardId} borrada con éxito de Mercado Pago.`);
      return true;
    } catch (error: any) {
      const raw = this.extractRawError(error);
      const status = raw?.status ?? error?.status;
      const msg = raw?.message || error?.message || 'unknown';
      if (status) {
        this.logger.error(`Error al borrar tarjeta en Mercado Pago (HTTP ${status}): ${msg}`);
      } else {
        this.logger.error(`Excepción en deleteCard: ${msg}`);
      }
      return false;
    }
  }
}
