import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { MercadoPagoService } from '../buy-groups/infrastructure/mercado-pago.service';
import { PrismaService } from '../prisma/prisma.service';

const WEBHOOK_SECRET_KEY = 'MERCADO_PAGO_WEBHOOK_SECRET';
const MAX_REMEMBERED_REQUESTS = 10000;
const ORDER_ID_PATTERN = /^ORD[A-Z0-9]+$/i;
const RELEASED_STATUSES = ['cancelled', 'refunded', 'rejected'];

type WebhookNotification = {
  type?: unknown;
  action?: unknown;
  data?: { id?: unknown };
};

@Injectable()
export class MercadoPagoWebhooksService {
  private readonly logger = new Logger(MercadoPagoWebhooksService.name);
  private readonly processedRequestIds = new Set<string>();

  constructor(
    private readonly config: ConfigService,
    private readonly mercadoPago: MercadoPagoService,
    private readonly prisma: PrismaService,
  ) {}

  verifySignature(
    dataId: string | undefined,
    requestId: string | undefined,
    signatureHeader: string | undefined,
  ): boolean {
    const secret = this.readSecret();
    if (!secret || !dataId || !requestId || !signatureHeader) {
      return false;
    }

    const parsed = /^ts=(\d+),v1=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
    if (!parsed) {
      return false;
    }

    const [, ts, v1] = parsed;
    const candidates = new Set<string>([dataId, dataId.toLowerCase()]);

    for (const candidate of candidates) {
      const manifest = `id:${candidate};request-id:${requestId};ts:${ts};`;
      const expected = createHmac('sha256', secret)
        .update(manifest)
        .digest('hex');

      if (this.secureEqual(expected, v1)) {
        return true;
      }
    }

    return false;
  }

  registerNotification(requestId: string, body: unknown): boolean {
    if (this.processedRequestIds.has(requestId)) {
      this.logger.log(
        JSON.stringify({ event: 'mercadopago.webhook.duplicate', requestId }),
      );
      return false;
    }

    if (this.processedRequestIds.size >= MAX_REMEMBERED_REQUESTS) {
      this.processedRequestIds.clear();
    }

    this.processedRequestIds.add(requestId);

    const notification = (body || {}) as WebhookNotification;
    this.logger.log(
      JSON.stringify({
        event: 'mercadopago.webhook.accepted',
        type:
          typeof notification.type === 'string' ? notification.type : undefined,
        action:
          typeof notification.action === 'string'
            ? notification.action
            : undefined,
        dataId:
          typeof notification.data?.id === 'string'
            ? notification.data.id
            : undefined,
      }),
    );

    return true;
  }

  /**
   * Consulta la orden notificada en Mercado Pago (la fuente de verdad, no el body) y cancela
   * la reserva local solo si quedó PENDING con el pago ya liberado: el mismo criterio que usa
   * el cron de limpieza. Nunca lanza: si algo falla, el cron actúa como respaldo.
   */
  async reconcileOrder(notifiedId: string): Promise<void> {
    if (!ORDER_ID_PATTERN.test(notifiedId)) return;
    const orderId = notifiedId.toUpperCase();

    try {
      const remoteStatus = await this.mercadoPago.getPaymentStatus(orderId);
      if (!remoteStatus) {
        this.logger.warn(
          `No se pudo consultar la orden notificada ${orderId}.`,
        );
        return;
      }
      this.logger.log(
        `Orden notificada ${orderId}: estado remoto ${remoteStatus}.`,
      );
      if (!RELEASED_STATUSES.includes(remoteStatus)) return;

      const { count } = await this.prisma.group_orders.updateMany({
        where: { payment_intent_id: orderId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      if (count > 0) {
        this.logger.log(`Reserva cancelada por el pago liberado ${orderId}.`);
        return;
      }

      const active = await this.prisma.group_orders.count({
        where: {
          payment_intent_id: orderId,
          status: { in: ['PAYMENT_HELD', 'CONFIRMED'] },
        },
      });
      if (active > 0) {
        this.logger.warn(
          `La orden ${orderId} figura ${remoteStatus} en Mercado Pago pero su reserva sigue activa; requiere revisión.`,
        );
      }
    } catch (error: unknown) {
      this.logger.error(
        `Error al reconciliar la orden ${orderId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private readSecret(): string {
    return (this.config.get<string>(WEBHOOK_SECRET_KEY) || '').trim();
  }

  private secureEqual(expected: string, received: string): boolean {
    const expectedBuffer = Buffer.from(expected, 'utf8');
    const receivedBuffer = Buffer.from(received, 'utf8');

    return (
      expectedBuffer.length === receivedBuffer.length &&
      timingSafeEqual(expectedBuffer, receivedBuffer)
    );
  }
}
