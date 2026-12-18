import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

const MP_TIMEOUT_MS = 15000;

@Injectable()
export class MercadoPagoService {
  private readonly logger = new Logger(MercadoPagoService.name);
  private readonly accessToken: string;
  private readonly isProduction: boolean;
  private readonly bypassPayments: boolean;

  constructor(private readonly config: ConfigService) {
    this.accessToken = (this.config.get<string>('MERCADO_PAGO_ACCESS_TOKEN') || '').trim();
    this.isProduction = this.config.get<string>('NODE_ENV') === 'production';
    this.bypassPayments = this.config.get<string>('BYPASS_PAYMENTS') === 'true';

    this.logger.log(
      `MercadoPagoService inicializado | Producción: ${this.isProduction} | Credencial configurada: ${Boolean(this.accessToken && !this.accessToken.startsWith('MOCK_'))} | Bypass: ${this.bypassPayments}`,
    );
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

  async createPreauthorizedPayment(
    amount: number,
    token: string,
    email: string,
    paymentMethodId: string,
    customerId?: string,
    idempotencyKey?: string,
  ): Promise<{ id: string; status: string }> {
    if (this.assertNotFailingOpenInProduction()) {
      this.logger.warn('Simulando pre-autorización de Mercado Pago (entorno no productivo).');
      return { id: `mp_hold_mock_${crypto.randomUUID()}`, status: 'authorized' };
    }

    try {
      const effectiveIdempotencyKey = idempotencyKey || crypto.randomUUID();
      const payer: Record<string, any> = { email };
      if (customerId) {
        payer.id = customerId;
      }

      const requestBody = {
        transaction_amount: amount,
        token,
        description: 'Redeco - Reserva de Compra Colectiva',
        installments: 1,
        payment_method_id: paymentMethodId,
        payer,
        capture: false,
      };

      this.logger.log(
        `Enviando pre-autorización a MP | Monto: $${amount} | Método: ${paymentMethodId} | IdempotencyKey: ${effectiveIdempotencyKey}`,
      );

      const response = await fetch('https://api.mercadopago.com/v1/payments', {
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

      if (!response.ok) {
        this.logger.error(`Error en Mercado Pago al pre-autorizar (HTTP ${response.status}).`);
        const error = new Error(data.message || 'Error al comunicarse con Mercado Pago.');
        (error as any).raw = data;
        throw error;
      }

      this.logger.log(`Pago pre-autorizado creado con éxito: ${data.id}`);
      return { id: String(data.id), status: data.status };
    } catch (error: any) {
      this.logger.error(`Excepción en createPreauthorizedPayment: ${error.message}`);
      throw error;
    }
  }

  async capturePayment(paymentId: string, idempotencyKey?: string): Promise<boolean> {
    const isMock = this.assertNotFailingOpenInProduction();
    if (isMock || (!this.isProduction && paymentId.includes('mock'))) {
      this.logger.log(`Capturando pago simulado: ${paymentId}`);
      return true;
    }

    try {
      const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey || `capture-${paymentId}`,
        },
        body: JSON.stringify({ capture: true }),
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      });

      const data = await this.parseJsonSafe(response);

      if (!response.ok) {
        this.logger.error(`Error al capturar pago ${paymentId} (HTTP ${response.status}): ${data.message || 'unknown'}`);
        return false;
      }

      this.logger.log(`Pago ${paymentId} capturado con éxito.`);
      return true;
    } catch (error: any) {
      this.logger.error(`Excepción en capturePayment (${paymentId}): ${error.message}`);
      return false;
    }
  }

  async cancelPayment(paymentId: string, idempotencyKey?: string): Promise<boolean> {
    const isMock = this.assertNotFailingOpenInProduction();
    if (isMock || (!this.isProduction && paymentId.includes('mock'))) {
      this.logger.log(`Cancelando pago simulado: ${paymentId}`);
      return true;
    }

    try {
      const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey || `cancel-${paymentId}`,
        },
        body: JSON.stringify({ status: 'cancelled' }),
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      });

      const data = await this.parseJsonSafe(response);

      if (!response.ok) {
        this.logger.error(`Error al cancelar/liberar pago ${paymentId} (HTTP ${response.status}): ${data.message || 'unknown'}`);
        return false;
      }

      this.logger.log(`Pago ${paymentId} cancelado con éxito.`);
      return true;
    } catch (error: any) {
      this.logger.error(`Excepción en cancelPayment (${paymentId}): ${error.message}`);
      return false;
    }
  }

  async refundPayment(paymentId: string, idempotencyKey?: string): Promise<boolean> {
    const isMock = this.assertNotFailingOpenInProduction();
    if (isMock || (!this.isProduction && paymentId.includes('mock'))) {
      this.logger.log(`Reembolsando pago simulado: ${paymentId}`);
      return true;
    }

    try {
      const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}/refunds`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey || `refund-${paymentId}`,
        },
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      });

      const data = await this.parseJsonSafe(response);

      if (!response.ok) {
        this.logger.error(`Error al reembolsar pago ${paymentId} (HTTP ${response.status}): ${data.message || 'unknown'}`);
        return false;
      }

      this.logger.log(`Pago ${paymentId} reembolsado con éxito.`);
      return true;
    } catch (error: any) {
      this.logger.error(`Excepción en refundPayment (${paymentId}): ${error.message}`);
      return false;
    }
  }

  async getPaymentStatus(paymentId: string): Promise<string | null> {
    if (this.assertNotFailingOpenInProduction() || (!this.isProduction && paymentId.includes('mock'))) {
      return null;
    }

    try {
      const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      });

      if (!response.ok) {
        return null;
      }

      const data = await this.parseJsonSafe(response);
      return typeof data?.status === 'string' ? data.status : null;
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
        `https://api.mercadopago.com/v1/customers/search?email=${encodeURIComponent(email)}`,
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
      const createResponse = await fetch('https://api.mercadopago.com/v1/customers', {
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
      const response = await fetch(`https://api.mercadopago.com/v1/customers/${customerId}/cards`, {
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
        `https://api.mercadopago.com/v1/customers/${customerId}/cards/${cardId}`,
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
