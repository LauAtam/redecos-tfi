import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { MercadoPagoService } from '../buy-groups/infrastructure/mercado-pago.service';
import { PrismaService } from '../prisma/prisma.service';

const WEBHOOK_SECRET_KEY = 'MERCADO_PAGO_WEBHOOK_SECRET';
const WEBHOOK_SECRET_SECONDARY_KEY = 'MERCADO_PAGO_WEBHOOK_SECRET_SECONDARY';
const MAX_REMEMBERED_REQUESTS = 10000;
const ORDER_ID_PATTERN = /^ORD[A-Z0-9]+$/i;
const RELEASED_STATUSES = ['cancelled', 'refunded', 'rejected'];
const TIMESTAMP_PATTERN = /^\d+$/;
const HEX_SHA256_PATTERN = /^[a-f0-9]{64}$/i;

type RejectionReason =
  | 'missing_secret'
  | 'missing_headers'
  | 'invalid_signature_format'
  | 'signature_mismatch';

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
    const secrets = this.readSecrets();
    if (secrets.length === 0) {
      this.logRejection('missing_secret', dataId, requestId);
      return false;
    }

    if (!dataId || !requestId || !signatureHeader) {
      this.logRejection('missing_headers', dataId, requestId);
      return false;
    }

    const parsed = this.parseSignatureHeader(signatureHeader);
    if (!parsed) {
      this.logRejection('invalid_signature_format', dataId, requestId);
      return false;
    }

    const { ts, v1 } = parsed;
    const candidates = new Set<string>([dataId, dataId.toLowerCase()]);

    for (const secret of secrets) {
      for (const candidate of candidates) {
        const manifest = `id:${candidate};request-id:${requestId};ts:${ts};`;
        const expected = createHmac('sha256', secret)
          .update(manifest)
          .digest('hex');

        if (this.secureEqual(expected, v1)) {
          return true;
        }
      }
    }

    this.logRejection('signature_mismatch', dataId, requestId);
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

  private readSecrets(): string[] {
    const rawValues = [
      this.config.get<string>(WEBHOOK_SECRET_KEY),
      this.config.get<string>(WEBHOOK_SECRET_SECONDARY_KEY),
    ];
    const unique = new Set<string>();
    for (const raw of rawValues) {
      const trimmed = (raw || '').trim();
      if (trimmed) {
        unique.add(trimmed);
      }
    }
    return [...unique];
  }

  private parseSignatureHeader(
    signatureHeader: string,
  ): { ts: string; v1: string } | null {
    let ts: string | undefined;
    let v1: string | undefined;

    for (const part of signatureHeader.split(',')) {
      const sepIndex = part.indexOf('=');
      if (sepIndex === -1) continue;
      const key = part.slice(0, sepIndex).trim();
      const value = part.slice(sepIndex + 1).trim();
      if (key === 'ts') ts = value;
      if (key === 'v1') v1 = value;
    }

    if (
      !ts ||
      !v1 ||
      !TIMESTAMP_PATTERN.test(ts) ||
      !HEX_SHA256_PATTERN.test(v1)
    ) {
      return null;
    }

    return { ts, v1: v1.toLowerCase() };
  }

  private logRejection(
    reason: RejectionReason,
    dataId: string | undefined,
    requestId: string | undefined,
  ): void {
    this.logger.warn(
      JSON.stringify({
        event: 'mercadopago.webhook.rejected',
        reason,
        dataId,
        requestId,
      }),
    );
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
