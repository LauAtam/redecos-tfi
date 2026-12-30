import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { MercadoPagoWebhooksController } from './mercadopago-webhooks.controller';
import { MercadoPagoWebhooksService } from './mercadopago-webhooks.service';

const SECRET = 'webhook-secret';

function buildSignature(dataId: string, requestId: string, ts = '1700000000') {
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac('sha256', SECRET).update(manifest).digest('hex');
  return `ts=${ts},v1=${v1}`;
}

describe('MercadoPagoWebhooksController (HTTP)', () => {
  let app: NestExpressApplication;
  let verifySignature: jest.Mock;
  let registerNotification: jest.Mock;
  let reconcileOrder: jest.Mock;

  beforeAll(async () => {
    verifySignature = jest.fn();
    registerNotification = jest.fn();
    reconcileOrder = jest.fn();

    const moduleRef = await Test.createTestingModule({
      controllers: [MercadoPagoWebhooksController],
      providers: [
        {
          provide: MercadoPagoWebhooksService,
          useValue: { verifySignature, registerNotification, reconcileOrder },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.set('query parser', 'extended');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    verifySignature.mockReset();
    registerNotification.mockReset();
    reconcileOrder.mockReset();
  });

  it('acknowledges a valid notification with HTTP 200 and does not echo payload data', async () => {
    verifySignature.mockReturnValue(true);
    registerNotification.mockReturnValue(true);

    await request(app.getHttpServer())
      .post('/webhooks/mercadopago')
      .query({ 'data.id': '12345' })
      .set('x-signature', buildSignature('12345', 'req-1'))
      .set('x-request-id', 'req-1')
      .send({ type: 'order', action: 'payment.updated', data: { id: '12345' } })
      .expect(200)
      .expect({ received: true });

    expect(verifySignature).toHaveBeenCalledWith(
      '12345',
      'req-1',
      buildSignature('12345', 'req-1'),
    );
    expect(registerNotification).toHaveBeenCalledWith('req-1', {
      type: 'order',
      action: 'payment.updated',
      data: { id: '12345' },
    });
    expect(reconcileOrder).toHaveBeenCalledWith('12345');
  });

  it('rejects an invalid signature with HTTP 401 and never registers the notification', async () => {
    verifySignature.mockReturnValue(false);

    await request(app.getHttpServer())
      .post('/webhooks/mercadopago')
      .query({ 'data.id': '12345' })
      .set('x-signature', 'ts=1700000000,v1=deadbeef')
      .set('x-request-id', 'req-2')
      .send({ type: 'order', action: 'payment.updated', data: { id: '12345' } })
      .expect(401);

    expect(registerNotification).not.toHaveBeenCalled();
    expect(reconcileOrder).not.toHaveBeenCalled();
  });

  it('acknowledges duplicate deliveries without reprocessing them', async () => {
    verifySignature.mockReturnValue(true);
    registerNotification.mockReturnValue(false);

    await request(app.getHttpServer())
      .post('/webhooks/mercadopago')
      .query({ 'data.id': '12345' })
      .set('x-signature', buildSignature('12345', 'req-1'))
      .set('x-request-id', 'req-1')
      .send({ type: 'order', action: 'payment.updated', data: { id: '12345' } })
      .expect(200)
      .expect({ received: true });

    expect(registerNotification).toHaveBeenCalledTimes(1);
    expect(reconcileOrder).not.toHaveBeenCalled();
  });
});
