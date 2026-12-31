import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { MercadoPagoService } from '../buy-groups/infrastructure/mercado-pago.service';
import { PrismaService } from '../prisma/prisma.service';
import { MercadoPagoWebhooksService } from './mercadopago-webhooks.service';

const SECRET = 'webhook-secret';

function buildSignature(
  dataId: string,
  requestId: string,
  ts: string,
  secret = SECRET,
): string {
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac('sha256', secret).update(manifest).digest('hex');
  return `ts=${ts},v1=${v1}`;
}

describe('MercadoPagoWebhooksService', () => {
  let config: { get: jest.Mock };
  let service: MercadoPagoWebhooksService;
  let mercadoPago: { getPaymentStatus: jest.Mock };
  let groupOrders: { updateMany: jest.Mock; count: jest.Mock };

  beforeEach(() => {
    config = {
      get: jest.fn((key: string) =>
        key === 'MERCADO_PAGO_WEBHOOK_SECRET' ? SECRET : undefined,
      ),
    };
    mercadoPago = { getPaymentStatus: jest.fn() };
    groupOrders = {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      count: jest.fn().mockResolvedValue(0),
    };
    service = new MercadoPagoWebhooksService(
      config as unknown as ConfigService,
      mercadoPago as unknown as MercadoPagoService,
      { group_orders: groupOrders } as unknown as PrismaService,
    );
  });

  it('accepts a valid signature built from data.id, x-request-id and ts', () => {
    const signature = buildSignature('12345', 'req-1', '1700000000');

    expect(service.verifySignature('12345', 'req-1', signature)).toBe(true);
  });

  it('accepts a signature generated with a lowercased alphanumeric data.id', () => {
    const signature = buildSignature('ab12cd', 'req-1', '1700000000');

    expect(service.verifySignature('AB12CD', 'req-1', signature)).toBe(true);
  });

  it('rejects a signature generated for another data.id', () => {
    const signature = buildSignature('99999', 'req-1', '1700000000');

    expect(service.verifySignature('12345', 'req-1', signature)).toBe(false);
  });

  it('rejects malformed or incomplete signature inputs', () => {
    const valid = buildSignature('12345', 'req-1', '1700000000');

    expect(service.verifySignature('12345', 'req-1', 'v1=deadbeef')).toBe(
      false,
    );
    expect(service.verifySignature('12345', 'req-1', undefined)).toBe(false);
    expect(service.verifySignature('12345', undefined, valid)).toBe(false);
    expect(service.verifySignature(undefined, 'req-1', valid)).toBe(false);
  });

  it('fails closed when the webhook secret is missing', () => {
    config.get.mockReturnValue(undefined);
    const signature = buildSignature('12345', 'req-1', '1700000000');

    expect(service.verifySignature('12345', 'req-1', signature)).toBe(false);
  });

  it('accepts valid signatures from either primary or secondary secret and rejects forged ones', () => {
    const secondarySecret = 'mirror-app-webhook-secret';
    config.get.mockImplementation((key: string) => {
      if (key === 'MERCADO_PAGO_WEBHOOK_SECRET') return SECRET;
      if (key === 'MERCADO_PAGO_WEBHOOK_SECRET_SECONDARY') {
        return secondarySecret;
      }
      return undefined;
    });

    const primarySig = buildSignature('ORDTST01ABC', 'req-p', '1700000000', SECRET);
    const secondarySig = buildSignature(
      'ordtst01abc',
      'req-s',
      '1700000000',
      secondarySecret,
    );
    const forgedSig = buildSignature(
      'ORDTST01ABC',
      'req-f',
      '1700000000',
      'wrong-secret',
    );

    expect(service.verifySignature('ORDTST01ABC', 'req-p', primarySig)).toBe(true);
    expect(service.verifySignature('ORDTST01ABC', 'req-s', secondarySig)).toBe(
      true,
    );
    expect(service.verifySignature('ORDTST01ABC', 'req-f', forgedSig)).toBe(false);
  });

  it('accepts valid signatures when x-signature has spaces around commas', () => {
    const raw = buildSignature('12345', 'req-1', '1700000000');
    const spaced = raw.replace(',', ', ');

    expect(service.verifySignature('12345', 'req-1', spaced)).toBe(true);
  });

  it('logs a sanitized rejection reason without leaking secrets or signature hashes', () => {
    const warnSpy = jest
      .spyOn((service as unknown as { logger: { warn: jest.Mock } }).logger, 'warn')
      .mockImplementation(() => undefined);

    const forgedSig = buildSignature('ORDTST01XYZ', 'req-401', '1700000000', 'forged');
    expect(service.verifySignature('ORDTST01XYZ', 'req-401', forgedSig)).toBe(
      false,
    );

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = String(warnSpy.mock.calls[0][0]);
    const parsed = JSON.parse(logged);
    expect(parsed).toEqual({
      event: 'mercadopago.webhook.rejected',
      reason: 'signature_mismatch',
      dataId: 'ORDTST01XYZ',
      requestId: 'req-401',
    });
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain(forgedSig);

    warnSpy.mockClear();
    config.get.mockReturnValue('   ');
    expect(service.verifySignature('ORDTST01XYZ', 'req-402', forgedSig)).toBe(
      false,
    );
    expect(JSON.parse(String(warnSpy.mock.calls[0][0]))).toEqual({
      event: 'mercadopago.webhook.rejected',
      reason: 'missing_secret',
      dataId: 'ORDTST01XYZ',
      requestId: 'req-402',
    });
  });

  it('treats a repeated x-request-id as a duplicate and keeps distinct requests', () => {
    const body = {
      type: 'order',
      action: 'payment.updated',
      data: { id: '12345' },
    };

    expect(service.registerNotification('req-1', body)).toBe(true);
    expect(service.registerNotification('req-1', body)).toBe(false);
    expect(service.registerNotification('req-2', body)).toBe(true);
  });

  it('cancels only the PENDING reservation when the queried order was released', async () => {
    mercadoPago.getPaymentStatus.mockResolvedValue('cancelled');
    groupOrders.updateMany.mockResolvedValue({ count: 1 });

    await service.reconcileOrder('ordtst01abc');

    expect(mercadoPago.getPaymentStatus).toHaveBeenCalledWith('ORDTST01ABC');
    expect(groupOrders.updateMany).toHaveBeenCalledWith({
      where: { payment_intent_id: 'ORDTST01ABC', status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
  });

  it.each(['authorized', 'approved', 'in_process', null])(
    'does not modify reservations when the remote status is %s',
    async (status) => {
      mercadoPago.getPaymentStatus.mockResolvedValue(status);

      await service.reconcileOrder('ORDTST01ABC');

      expect(groupOrders.updateMany).not.toHaveBeenCalled();
    },
  );

  it('ignores notifications that do not reference an order', async () => {
    await service.reconcileOrder('12345');

    expect(mercadoPago.getPaymentStatus).not.toHaveBeenCalled();
  });

  it('does not fail the acknowledgement when reconciliation throws', async () => {
    mercadoPago.getPaymentStatus.mockResolvedValue('refunded');
    groupOrders.updateMany.mockRejectedValue(new Error('db down'));

    await expect(
      service.reconcileOrder('ORDTST01ABC'),
    ).resolves.toBeUndefined();
  });
});
