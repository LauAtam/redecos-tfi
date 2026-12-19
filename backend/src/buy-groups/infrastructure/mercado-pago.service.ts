import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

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

  private async parseJsonSafe(response: Response): Promise<any> {
    return response.json().catch(() => ({}));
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

  private hasOrderError(response: Response, data: any): boolean {
    const orderData = data?.data ?? data;
    return (
      !response.ok ||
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
      const response = await fetch(
        `${this.apiBaseUrl}/v1/orders/${encodeURIComponent(orderId)}/${action}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
            'X-Idempotency-Key': idempotencyKey || `${action}-${orderId}`,
          },
          signal: AbortSignal.timeout(MP_TIMEOUT_MS),
        },
      );

      const data = await this.parseJsonSafe(response);

      if (this.hasOrderError(response, data)) {
        const msg = data?.errors?.[0]?.message || data?.message || 'unknown';
        this.logger.error(
          `Error al ${actionLabel || action} orden ${orderId} (HTTP ${response.status}): ${msg}`,
        );
        return false;
      }

      this.logger.log(`Orden ${orderId} procesada con éxito (${action}).`);
      return true;
    } catch (error: any) {
      this.logger.error(`Excepción en ${action} (${orderId}): ${error.message}`);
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
  ): Promise<{ id: string; status: string }> {
    if (this.assertNotFailingOpenInProduction()) {
      this.logger.warn('Simulando orden pre-autorizada en Mercado Pago (entorno no productivo).');
      return { id: `mp_order_mock_${crypto.randomUUID()}`, status: 'authorized' };
    }

    try {
      const effectiveIdempotencyKey = idempotencyKey || crypto.randomUUID();
      const paymentType = this.resolveCardPaymentType(paymentMethodId, paymentTypeId);
      const formattedAmount = Number(amount).toFixed(2);

      const requestBody: Record<string, any> = {
        type: 'online',
        processing_mode: 'automatic',
        external_reference: (externalReference || effectiveIdempotencyKey).slice(0, 64),
        total_amount: formattedAmount,
        payer: customerId ? { customer_id: customerId } : { email },
        transactions: {
          payments: [
            {
              amount: formattedAmount,
              payment_method: {
                id: paymentMethodId.toLowerCase(),
                type: paymentType,
                token,
                installments: 1,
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

      const response = await fetch(`${this.apiBaseUrl}/v1/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': effectiveIdempotencyKey,
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      });

      const data = await this.parseJsonSafe(response);
      const orderData = data?.data ?? data;

      if (this.hasOrderError(response, data)) {
        this.logger.error(`Error en Mercado Pago al crear orden (HTTP ${response.status}).`);
        const error = new Error(
          data?.errors?.[0]?.message || data?.message || 'Error al comunicarse con Mercado Pago.',
        );
        (error as any).raw = data;
        throw error;
      }

      const normalizedStatus = this.normalizeOrderStatus(orderData) || 'in_process';
      this.logger.log(`Orden creada con éxito en MP: ${orderData.id} (estado: ${normalizedStatus})`);
      return { id: String(orderData.id), status: normalizedStatus };
    } catch (error: any) {
      this.logger.error(`Excepción en createPreauthorizedPayment: ${error.message}`);
      throw error;
    }
  }

  async capturePayment(orderId: string, idempotencyKey?: string): Promise<boolean> {
    return this.postOrderAction(orderId, 'capture', idempotencyKey, 'capturar');
  }

  async cancelPayment(orderId: string, idempotencyKey?: string): Promise<boolean> {
    return this.postOrderAction(orderId, 'cancel', idempotencyKey, 'cancelar/liberar');
  }

  async refundPayment(orderId: string, idempotencyKey?: string): Promise<boolean> {
    return this.postOrderAction(orderId, 'refund', idempotencyKey, 'reembolsar');
  }

  async getPaymentStatus(orderId: string): Promise<string | null> {
    if (this.assertNotFailingOpenInProduction() || (!this.isProduction && orderId.includes('mock'))) {
      return null;
    }

    try {
      const response = await fetch(
        `${this.apiBaseUrl}/v1/orders/${encodeURIComponent(orderId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
          },
          signal: AbortSignal.timeout(MP_TIMEOUT_MS),
        },
      );

      if (!response.ok) {
        return null;
      }

      const data = await this.parseJsonSafe(response);
      return this.normalizeOrderStatus(data);
    } catch {
      return null;
    }
  }

  async getOrCreateCustomer(email: string): Promise<string> {
    if (this.assertNotFailingOpenInProduction()) {
      this.logger.warn('Simulando creación de cliente en Mercado Pago (entorno no productivo).');
      return `mp_cust_mock_${crypto.randomUUID().substring(0, 8)}`;
    }

    try {
      const searchResponse = await fetch(
        `${this.apiBaseUrl}/v1/customers/search?email=${encodeURIComponent(email)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(MP_TIMEOUT_MS),
        },
      );

      if (searchResponse.ok) {
        const searchData = await this.parseJsonSafe(searchResponse);
        if (searchData.results && searchData.results.length > 0) {
          this.logger.log(`Cliente encontrado en Mercado Pago: ${searchData.results[0].id}`);
          return searchData.results[0].id;
        }
      }

      this.logger.log('Creando nuevo cliente en Mercado Pago.');
      const createResponse = await fetch(`${this.apiBaseUrl}/v1/customers`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      });

      const createData = await this.parseJsonSafe(createResponse);

      if (!createResponse.ok) {
        this.logger.error(`Error al crear cliente en Mercado Pago (HTTP ${createResponse.status}).`);
        throw new Error(createData.message || 'Error al crear cliente en Mercado Pago');
      }

      this.logger.log(`Cliente creado con éxito: ${createData.id}`);
      return createData.id;
    } catch (error: any) {
      this.logger.error(`Excepción en getOrCreateCustomer: ${error.message}`);
      throw error;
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
      const response = await fetch(
        `${this.apiBaseUrl}/v1/customers/${encodeURIComponent(customerId)}/cards`,
        {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ token }),
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      });

      const data = await this.parseJsonSafe(response);

      if (!response.ok) {
        this.logger.error(`Error al guardar tarjeta en Mercado Pago (HTTP ${response.status}).`);
        const error = new Error(data.message || 'Error al guardar tarjeta en Mercado Pago');
        (error as any).raw = data;
        throw error;
      }

      this.logger.log(`Tarjeta guardada con éxito en Mercado Pago: ${data.id}`);
      return {
        id: String(data.id),
        last_four: String(data.last_four_digits),
        brand: String(data.payment_method?.id || 'card'),
        expiration_mo: Number(data.expiration_month),
        expiration_yr: Number(data.expiration_year),
      };
    } catch (error: any) {
      this.logger.error(`Excepción en saveCard: ${error.message}`);
      throw error;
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
      const response = await fetch(
        `${this.apiBaseUrl}/v1/customers/${encodeURIComponent(customerId)}/cards/${encodeURIComponent(cardId)}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(MP_TIMEOUT_MS),
        },
      );

      if (!response.ok) {
        const data = await this.parseJsonSafe(response);
        this.logger.error(`Error al borrar tarjeta en Mercado Pago (HTTP ${response.status}): ${data.message || 'unknown'}`);
        return false;
      }

      this.logger.log(`Tarjeta ${cardId} borrada con éxito de Mercado Pago.`);
      return true;
    } catch (error: any) {
      this.logger.error(`Excepción en deleteCard: ${error.message}`);
      return false;
    }
  }
}
