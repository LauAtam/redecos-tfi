import { InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as http from 'node:http';
import { MercadoPagoService } from '../buy-groups/infrastructure/mercado-pago.service';
import { MercadoPagoErrorMapper } from '../buy-groups/infrastructure/mercado-pago-error.mapper';

interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}

const getMockConfig = (values: Record<string, string | undefined>) =>
  ({
    get: jest.fn((key: string) => values[key]),
  }) as unknown as ConfigService;

describe('MercadoPagoService HTTP Integration (local TCP server)', () => {
  let server: http.Server;
  let baseUrl: string;
  let recorded: RecordedRequest[];
  let customResponder:
    | ((req: RecordedRequest, res: http.ServerResponse) => boolean)
    | undefined;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsedBody: any = undefined;
        if (rawBody) {
          try {
            parsedBody = JSON.parse(rawBody);
          } catch {
            parsedBody = rawBody;
          }
        }

        const entry: RecordedRequest = {
          method: req.method || 'GET',
          url: req.url || '/',
          headers: req.headers,
          body: parsedBody,
        };
        recorded.push(entry);

        if (customResponder && customResponder(entry, res)) {
          return;
        }

        if (entry.method === 'POST' && entry.url === '/v1/orders') {
          const paymentMethod = entry.body?.transactions?.payments?.[0]?.payment_method;
          res.writeHead(201, { 'Content-Type': 'application/json' });
          if (paymentMethod?.type === 'credit_card') {
            res.end(
              JSON.stringify({
                id: 'ORD-CREDIT-1',
                status: 'action_required',
                status_detail: 'waiting_capture',
              }),
            );
            return;
          }
          res.end(
            JSON.stringify({
              id: 'ORD-DEBIT-1',
              status: 'processed',
              status_detail: 'accredited',
            }),
          );
          return;
        }

        if (
          entry.method === 'POST' &&
          /^\/v1\/orders\/[^/]+\/(capture|cancel|refund)$/.test(entry.url)
        ) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: 'ORD-CREDIT-1', status: 'processed' }));
          return;
        }

        if (entry.method === 'GET' && entry.url.startsWith('/v1/customers/search')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (entry.url.includes('existing%40redeco.test')) {
            res.end(JSON.stringify({ results: [{ id: 'cust-existing-1' }] }));
            return;
          }
          res.end(JSON.stringify({ results: [] }));
          return;
        }

        if (entry.method === 'POST' && entry.url === '/v1/customers') {
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: 'cust-new-1' }));
          return;
        }

        if (entry.method === 'POST' && /^\/v1\/customers\/[^/]+\/cards$/.test(entry.url)) {
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: 'card-saved-1',
              last_four_digits: '4242',
              payment_method: { id: 'visa' },
              expiration_month: 11,
              expiration_year: 2030,
            }),
          );
          return;
        }

        if (entry.method === 'DELETE' && /^\/v1\/customers\/[^/]+\/cards\/[^/]+$/.test(entry.url)) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ deleted: true }));
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Not found' }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    recorded = [];
    customResponder = undefined;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  const buildTestService = (overrides: Record<string, string | undefined> = {}) =>
    new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'test',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'integration-local-token',
        MERCADO_PAGO_API_BASE_URL: `${baseUrl}/`,
        ...overrides,
      }),
    );

  it('sends credit card order with capture_mode=manual and debit card order without capture_mode over real TCP', async () => {
    const service = buildTestService();

    const credit = await service.createPreauthorizedPayment(
      1500.5,
      'tok-credit',
      'buyer@redeco.test',
      'visa',
      'cust-1',
      'idem-credit-1',
      'credit_card',
      'ext-credit-1',
    );
    expect(credit).toEqual({ id: 'ORD-CREDIT-1', status: 'authorized' });

    const debit = await service.createPreauthorizedPayment(
      850,
      'tok-debit',
      'debit@redeco.test',
      'debvisa',
      undefined,
      'idem-debit-1',
    );
    expect(debit).toEqual({ id: 'ORD-DEBIT-1', status: 'approved' });

    expect(recorded).toHaveLength(2);
    expect(recorded[0].headers.authorization).toBe('Bearer integration-local-token');
    expect(recorded[0].headers['x-idempotency-key']).toBe('idem-credit-1');
    expect(recorded[0].body.capture_mode).toBe('manual');
    expect(recorded[0].body.payer).toEqual({ customer_id: 'cust-1' });

    expect(recorded[1].headers['x-idempotency-key']).toBe('idem-debit-1');
    expect(recorded[1].body.capture_mode).toBeUndefined();
    expect(recorded[1].body.payer).toEqual({ email: 'debit@redeco.test' });
  });

  it('sends the device session header and quality fields in their documented order locations over real TCP', async () => {
    const service = buildTestService();

    await service.createPreauthorizedPayment(
      1500.5,
      'tok-quality',
      'buyer@redeco.test',
      'visa',
      undefined,
      'idem-quality-1',
      'credit_card',
      'ext-quality-1',
      {
        statementDescriptor: 'REDECO',
        deviceId: 'device-session-123',
        payerIdentificationType: 'DNI',
        payerIdentificationNumber: '12345678',
        payerRegistrationDate: '2026-01-02T03:04:05.000Z',
      },
    );

    expect(recorded).toHaveLength(1);
    expect(recorded[0].headers['x-meli-session-id']).toBe('device-session-123');
    expect(recorded[0].headers['x-product-id']).toBeTruthy();
    expect(recorded[0].headers['x-tracking-id']).toMatch(/type:SDK/i);
    expect(recorded[0].headers['user-agent']).toMatch(/MercadoPago Node\.js SDK/i);
    expect(recorded[0].body.transactions.payments[0].payment_method.statement_descriptor).toBe(
      'REDECO',
    );
    expect(recorded[0].body.payer.identification).toEqual({ type: 'DNI', number: '12345678' });
    expect(recorded[0].body.additional_info['payer.registration_date']).toBe(
      '2026-01-02T03:04:05.000Z',
    );
    expect(recorded[0].body.statement_descriptor).toBeUndefined();
    expect(recorded[0].body.device_id).toBeUndefined();
  });

  it('performs capture, cancel, refund, customer lookup/create, and card save/delete over real TCP', async () => {
    const service = buildTestService();

    await expect(service.capturePayment('ORD-CREDIT-1', 'cap-key')).resolves.toBe(true);
    await expect(service.cancelPayment('ORD-CREDIT-1', 'can-key')).resolves.toBe(true);
    await expect(service.refundPayment('ORD-CREDIT-1', 'ref-key')).resolves.toBe(true);

    await expect(service.getOrCreateCustomer('existing@redeco.test')).resolves.toBe(
      'cust-existing-1',
    );
    await expect(service.getOrCreateCustomer('new@redeco.test')).resolves.toBe('cust-new-1');

    const card = await service.saveCard('cust-new-1', 'tok-card');
    expect(card).toEqual({
      id: 'card-saved-1',
      last_four: '4242',
      brand: 'visa',
      expiration_mo: 11,
      expiration_yr: 2030,
    });
    await expect(service.deleteCard('cust-new-1', 'card-saved-1')).resolves.toBe(true);

    expect(recorded.map((r) => `${r.method} ${r.url}`)).toEqual([
      'POST /v1/orders/ORD-CREDIT-1/capture',
      'POST /v1/orders/ORD-CREDIT-1/cancel',
      'POST /v1/orders/ORD-CREDIT-1/refund',
      'GET /v1/customers/search?email=existing%40redeco.test',
      'GET /v1/customers/search?email=new%40redeco.test',
      'POST /v1/customers',
      'POST /v1/customers/cust-new-1/cards',
      'DELETE /v1/customers/cust-new-1/cards/card-saved-1',
    ]);
    expect(recorded[0].headers['x-idempotency-key']).toBe('cap-key');
    expect(recorded[1].headers['x-idempotency-key']).toBe('can-key');
    expect(recorded[2].headers['x-idempotency-key']).toBe('ref-key');
  });

  it('maps HTTP 400, 422, and 502 responses accurately', async () => {
    const service = buildTestService();

    customResponder = (_req, res) => {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          errors: [
            {
              code: 'failed',
              message: 'Validation failed',
              details: ['pay_1: insufficient_amount'],
            },
          ],
        }),
      );
      return true;
    };
    const err400 = await service
      .createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa')
      .catch((e) => e);
    expect(MercadoPagoErrorMapper.map(err400.raw || err400).message).toMatch(/fondos suficientes/i);

    customResponder = (_req, res) => {
      res.writeHead(422, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          errors: [{ code: 'invalid_token', message: 'Token expired' }],
        }),
      );
      return true;
    };
    const err422 = await service
      .createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa')
      .catch((e) => e);
    expect(MercadoPagoErrorMapper.map(err422.raw || err422).message).toMatch(
      /token de la tarjeta expiró/i,
    );

    customResponder = (_req, res) => {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Bad Gateway');
      return true;
    };
    await expect(service.capturePayment('ORD-502', 'cap-502')).resolves.toBe(false);
  });

  it('ignores MERCADO_PAGO_API_BASE_URL and fails closed for mock/bypass in production', async () => {
    const prodMockService = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'production',
        BYPASS_PAYMENTS: 'true',
        MERCADO_PAGO_ACCESS_TOKEN: 'MOCK_SHOULD_FAIL',
        MERCADO_PAGO_API_BASE_URL: baseUrl,
      }),
    );
    await expect(
      prodMockService.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa'),
    ).rejects.toThrow(InternalServerErrorException);
    expect(recorded).toHaveLength(0);

    const prodService = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'production',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'prod-token-placeholder',
        MERCADO_PAGO_API_BASE_URL: baseUrl,
      }),
    );
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 201,
      headers: new Headers(),
      json: async () => ({ id: 'ORD-PROD', status: 'action_required', status_detail: 'waiting_capture' }),
    } as Response);

    await prodService.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa');
    expect(fetchSpy.mock.calls[0][0]).toBe('https://api.mercadopago.com/v1/orders');
    expect(recorded).toHaveLength(0);
  });

  it('normalizes NODE_ENV and restricts MERCADO_PAGO_API_BASE_URL overrides to loopback in test only', async () => {
    const normalizedProdMock = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'Production ',
        BYPASS_PAYMENTS: 'true',
        MERCADO_PAGO_ACCESS_TOKEN: 'MOCK_SHOULD_FAIL',
        MERCADO_PAGO_API_BASE_URL: baseUrl,
      }),
    );
    await expect(
      normalizedProdMock.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa'),
    ).rejects.toThrow(InternalServerErrorException);

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 201,
      headers: new Headers(),
      json: async () => ({
        id: 'ORD-SAFE',
        status: 'action_required',
        status_detail: 'waiting_capture',
      }),
    } as Response);

    const normalizedProd = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'Production ',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'prod-token-placeholder',
        MERCADO_PAGO_API_BASE_URL: baseUrl,
      }),
    );
    await normalizedProd.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa');

    const devService = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'development',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'dev-token-placeholder',
        MERCADO_PAGO_API_BASE_URL: baseUrl,
      }),
    );
    await devService.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa');

    const testRemoteOverride = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'test',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'test-token-placeholder',
        MERCADO_PAGO_API_BASE_URL: 'https://evil.example.com',
      }),
    );
    await testRemoteOverride.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa');

    const testQueryOverride = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'test',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'test-token-placeholder',
        MERCADO_PAGO_API_BASE_URL: `${baseUrl}?foo=bar`,
      }),
    );
    await testQueryOverride.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa');

    const testHashOverride = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'test',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'test-token-placeholder',
        MERCADO_PAGO_API_BASE_URL: `${baseUrl}#frag`,
      }),
    );
    await testHashOverride.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa');

    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      'https://api.mercadopago.com/v1/orders',
      'https://api.mercadopago.com/v1/orders',
      'https://api.mercadopago.com/v1/orders',
      'https://api.mercadopago.com/v1/orders',
      'https://api.mercadopago.com/v1/orders',
    ]);
    expect(recorded).toHaveLength(0);
  });

  it('URL-encodes customerId and cardId in saveCard and deleteCard requests', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        id: 'card/1',
        last_four_digits: '4242',
        payment_method: { id: 'visa' },
        expiration_month: 12,
        expiration_year: 2030,
      }),
    } as Response);

    const svc = new MercadoPagoService(
      getMockConfig({
        NODE_ENV: 'test',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'test-token-placeholder',
        MERCADO_PAGO_API_BASE_URL: baseUrl,
      }),
    );
    await svc.saveCard('cust/with space', 'tok-1');
    await svc.deleteCard('cust/with space', 'card/with space');

    expect(fetchSpy.mock.calls[0][0]).toBe(
      `${baseUrl}/v1/customers/cust%2Fwith%20space/cards`,
    );
    expect(fetchSpy.mock.calls[1][0]).toBe(
      `${baseUrl}/v1/customers/cust%2Fwith%20space/cards/card%2Fwith%20space`,
    );
  });
});
