import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MercadoPagoService } from './mercado-pago.service';

describe('MercadoPagoService (Orders API)', () => {
  const createConfig = (env: Record<string, string>) =>
    ({
      get: jest.fn((key: string) => env[key]),
    }) as unknown as ConfigService;

  const prodConfig = () =>
    createConfig({
      NODE_ENV: 'production',
      BYPASS_PAYMENTS: 'false',
      MERCADO_PAGO_ACCESS_TOKEN: 'APP_USR-real-token',
    });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should fail-closed in production if BYPASS_PAYMENTS=true or access token is empty/MOCK_', async () => {
    const prodBypass = new MercadoPagoService(
      createConfig({
        NODE_ENV: 'production',
        BYPASS_PAYMENTS: 'true',
        MERCADO_PAGO_ACCESS_TOKEN: 'APP_USR-real',
      }),
    );
    await expect(
      prodBypass.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa'),
    ).rejects.toThrow(InternalServerErrorException);

    const prodMockToken = new MercadoPagoService(
      createConfig({
        NODE_ENV: 'production',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'MOCK_TOKEN',
      }),
    );
    await expect(prodMockToken.capturePayment('ORD123')).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('should create a credit card order on POST /v1/orders with capture_mode manual, customer_id, external_reference, and normalize waiting_capture to authorized', async () => {
    const service = new MercadoPagoService(prodConfig());

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        id: 'ORD01ABC',
        status: 'action_required',
        status_detail: 'waiting_capture',
      }),
    } as Response);

    const created = await service.createPreauthorizedPayment(
      250,
      'tok-1',
      'vecino@example.com',
      'visa',
      'cust-999',
      'idem-preauth-1',
      'credit_card',
      'redeco-order-123',
    );

    expect(created).toEqual({ id: 'ORD01ABC', status: 'authorized' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.mercadopago.com/v1/orders');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual(
      expect.objectContaining({
        Authorization: 'Bearer APP_USR-real-token',
        'X-Idempotency-Key': 'idem-preauth-1',
      }),
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      type: 'online',
      processing_mode: 'automatic',
      capture_mode: 'manual',
      external_reference: 'redeco-order-123',
      total_amount: '250.00',
      payer: { customer_id: 'cust-999' },
      transactions: {
        payments: [
          {
            amount: '250.00',
            payment_method: {
              id: 'visa',
              type: 'credit_card',
              token: 'tok-1',
              installments: 1,
            },
          },
        ],
      },
    });
  });

  it('should omit capture_mode manual for debit cards, send payer email when no customerId, and normalize processed to approved', async () => {
    const service = new MercadoPagoService(prodConfig());

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        id: 'ORD02DEB',
        status: 'processed',
        status_detail: 'accredited',
      }),
    } as Response);

    const created = await service.createPreauthorizedPayment(
      125.5,
      'tok-deb',
      'deb@example.com',
      'debvisa',
      undefined,
      'idem-deb-1',
    );

    expect(created).toEqual({ id: 'ORD02DEB', status: 'approved' });
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.capture_mode).toBeUndefined();
    expect(body.payer).toEqual({ email: 'deb@example.com' });
    expect(body.total_amount).toBe('125.50');
    expect(body.transactions.payments[0].payment_method.type).toBe('debit_card');
  });

  it('should throw with raw payload preserved when Orders API returns status failed or errors array', async () => {
    const service = new MercadoPagoService(prodConfig());
    const rawResponse = {
      errors: [
        {
          code: 'failed',
          message: 'The following transactions failed',
          details: ['pay_123: required_call_for_authorize'],
        },
      ],
      data: {
        id: 'ORD_FAIL',
        status: 'failed',
        status_detail: 'failed',
      },
    };

    jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => rawResponse,
    } as Response);

    await expect(
      service.createPreauthorizedPayment(100, 'tok-fail', 'a@b.com', 'master'),
    ).rejects.toMatchObject({
      message: 'The following transactions failed',
      raw: rawResponse,
    });
  });

  it('should invoke /capture, /cancel, and singular /refund endpoints without body on Orders API', async () => {
    const service = new MercadoPagoService(prodConfig());
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'ORD01', status: 'processed' }),
      } as Response);

    expect(await service.capturePayment('ORD01', 'cap-1')).toBe(true);
    expect(await service.cancelPayment('ORD01', 'can-1')).toBe(true);
    expect(await service.refundPayment('ORD01', 'ref-1')).toBe(true);

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'https://api.mercadopago.com/v1/orders/ORD01/capture',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Idempotency-Key': 'cap-1' }),
      }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      'https://api.mercadopago.com/v1/orders/ORD01/cancel',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Idempotency-Key': 'can-1' }),
      }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      3,
      'https://api.mercadopago.com/v1/orders/ORD01/refund',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Idempotency-Key': 'ref-1' }),
      }),
    );
    expect(fetchSpy.mock.calls[0][1]?.body).toBeUndefined();
    expect(fetchSpy.mock.calls[1][1]?.body).toBeUndefined();
    expect(fetchSpy.mock.calls[2][1]?.body).toBeUndefined();
  });

  it('should normalize all Orders API statuses from getPaymentStatus (GET /v1/orders/:id)', async () => {
    const service = new MercadoPagoService(prodConfig());
    const cases: Array<[any, string | null]> = [
      [{ status: 'processed', status_detail: 'accredited' }, 'approved'],
      [{ status: 'action_required', status_detail: 'waiting_capture' }, 'authorized'],
      [{ status: 'processing', status_detail: 'in_process' }, 'in_process'],
      [{ status: 'canceled', status_detail: 'canceled' }, 'cancelled'],
      [{ status: 'expired', status_detail: 'expired' }, 'cancelled'],
      [{ status: 'refunded', status_detail: 'refunded' }, 'refunded'],
      [{ status: 'failed', status_detail: 'failed' }, 'rejected'],
    ];

    for (const [payload, expected] of cases) {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => payload,
      } as Response);
      expect(await service.getPaymentStatus('ORD-STATUS')).toBe(expected);
    }
  });

  it('should safely handle non-JSON error responses when capturing', async () => {
    const service = new MercadoPagoService(prodConfig());

    jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error('Invalid JSON');
      },
    } as unknown as Response);

    const ok = await service.capturePayment('ORD502', 'capture-1');
    expect(ok).toBe(false);
  });
});
