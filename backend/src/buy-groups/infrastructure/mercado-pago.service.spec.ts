import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MercadoPagoService } from './mercado-pago.service';

describe('MercadoPagoService', () => {
  const createConfig = (env: Record<string, string>) =>
    ({
      get: jest.fn((key: string) => env[key]),
    }) as unknown as ConfigService;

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
    await expect(prodMockToken.capturePayment('123')).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('should send X-Idempotency-Key header on real API calls and parse getPaymentStatus', async () => {
    const service = new MercadoPagoService(
      createConfig({
        NODE_ENV: 'production',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'APP_USR-real-token',
      }),
    );

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({ id: '999', status: 'authorized' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: '999', status: 'approved' }),
      } as Response);

    const created = await service.createPreauthorizedPayment(
      250,
      'tok-1',
      'vecino@example.com',
      'visa',
      undefined,
      'idem-preauth-1',
    );
    expect(created).toEqual({ id: '999', status: 'authorized' });
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'https://api.mercadopago.com/v1/payments',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Idempotency-Key': 'idem-preauth-1',
        }),
      }),
    );

    const status = await service.getPaymentStatus('999');
    expect(status).toBe('approved');
  });

  it('should safely handle non-JSON error responses when capturing', async () => {
    const service = new MercadoPagoService(
      createConfig({
        NODE_ENV: 'production',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'APP_USR-real-token',
      }),
    );

    jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error('Invalid JSON');
      },
    } as unknown as Response);

    const ok = await service.capturePayment('12345', 'capture-1');
    expect(ok).toBe(false);
  });
});
