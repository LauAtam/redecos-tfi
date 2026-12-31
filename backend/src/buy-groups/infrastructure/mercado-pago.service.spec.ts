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

  const mockJsonResponse = (status: number, body: unknown = {}): Response =>
    ({
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(),
      json: async () => body,
    }) as Response;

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

  it('should create a credit card order on POST /v1/orders with capture_mode manual, payer customer_id, external_reference, and normalize waiting_capture to authorized', async () => {
    const service = new MercadoPagoService(prodConfig());

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(201, {
        id: 'ORD01ABC',
        status: 'action_required',
        status_detail: 'waiting_capture',
      }),
    );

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

  it('should send order items with external_code, title and string unit_price', async () => {
    const service = new MercadoPagoService(prodConfig());

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(201, {
        id: 'ORD_ITEM',
        status: 'processed',
        status_detail: 'accredited',
      }),
    );

    await service.createPreauthorizedPayment(
      3200,
      'tok-item',
      'ana@example.com',
      'master',
      'cust-999',
      'idem-item',
      'credit_card',
      'redeco-order-item',
      {
        payerFirstName: 'Ana',
        payerLastName: 'Vecina',
        itemId: '33333333-3333-4333-8333-333333333301',
        itemDescription: 'Yerba mate',
        itemCategoryId: 'cat-1',
        itemQuantity: 1,
        itemUnitPrice: 3200,
      },
    );

    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.payer).toEqual({
      customer_id: 'cust-999',
      first_name: 'Ana',
      last_name: 'Vecina',
    });
    expect(body.items).toEqual([
      {
        external_code: '333333333333433383333333333333',
        title: 'Yerba mate',
        description: 'Yerba mate',
        category_id: 'cat-1',
        quantity: 1,
        unit_price: '3200.00',
      },
    ]);
    expect(body.items[0].external_code).toHaveLength(30);
  });

  it('should send quality fields in their documented Orders API locations', async () => {
    const service = new MercadoPagoService(prodConfig());

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(201, {
        id: 'ORD_QUALITY',
        status: 'processed',
        status_detail: 'accredited',
      }),
    );

    await service.createPreauthorizedPayment(
      3200,
      'tok-quality',
      'ana@example.com',
      'master',
      'cust-999',
      'idem-quality',
      'credit_card',
      'redeco-order-quality',
      {
        statementDescriptor: 'REDECO',
        deviceId: 'device-session-123',
        payerIdentificationType: 'DNI',
        payerIdentificationNumber: '12345678',
        payerRegistrationDate: '2026-01-02T03:04:05Z',
      },
    );

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.mercadopago.com/v1/orders');
    expect(init?.headers).toEqual(
      expect.objectContaining({
        'X-Meli-Session-Id': 'device-session-123',
        'X-Product-Id': expect.any(String),
        'X-Tracking-Id': expect.stringMatching(/type:SDK/i),
        'User-Agent': expect.stringMatching(/MercadoPago Node\.js SDK/i),
      }),
    );

    const body = JSON.parse(String(init?.body));
    expect(body.statement_descriptor).toBeUndefined();
    expect(body.device_id).toBeUndefined();
    expect(body.notification_url).toBeUndefined();
    expect(body.issuer_id).toBeUndefined();
    expect(body.payer.identification).toEqual({
      type: 'DNI',
      number: '12345678',
    });
    expect(body.additional_info).toEqual({
      'payer.registration_date': '2026-01-02T03:04:05.000Z',
    });
    expect(body.transactions.payments[0].payment_method).toEqual(
      {
        id: 'master',
        type: 'credit_card',
        token: 'tok-quality',
        installments: 1,
        statement_descriptor: 'REDECO',
      },
    );
  });

  it.each([
    ['every payment was released', [{ status: 'cancelled' }], true],
    ['a payment still holds funds', [{ status: 'cancelled' }, { status: 'authorized' }], false],
    ['no payment is found', [], false],
  ])('should resolve a refused cancellation by the payment state when %s', async (_, results, expected) => {
    const service = new MercadoPagoService(prodConfig());
    const reply = (status: number, body: unknown) => mockJsonResponse(status, body);
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(reply(422, { errors: [{ code: 'operation_not_available' }] }))
      .mockResolvedValueOnce(
        reply(200, {
          id: 'ORD_EXPIRED',
          status: 'action_required',
          status_detail: 'waiting_capture',
          external_reference: 'redeco-order-1',
        }),
      )
      .mockResolvedValueOnce(reply(200, { results }));

    await expect(service.cancelPayment('ORD_EXPIRED', 'idem-1')).resolves.toBe(expected);
    expect(fetchSpy.mock.calls[2][0]).toBe(
      'https://api.mercadopago.com/v1/payments/search?external_reference=redeco-order-1',
    );
  });

  it('should read the payer identification from the saved card and never throw when it is unavailable', async () => {
    const service = new MercadoPagoService(prodConfig());
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(200, {
        id: 'card-1',
        cardholder: { name: 'APRO', identification: { type: 'DNI', number: 12345678 } },
      }),
    );

    await expect(service.getSavedCardIdentification('cust-1', 'card-1')).resolves.toEqual({
      type: 'DNI',
      number: '12345678',
    });
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'https://api.mercadopago.com/v1/customers/cust-1/cards/card-1',
    );

    fetchSpy.mockResolvedValueOnce(mockJsonResponse(404, {}));
    await expect(service.getSavedCardIdentification('cust-1', 'card-1')).resolves.toBeNull();

    fetchSpy.mockResolvedValueOnce(
      mockJsonResponse(200, { cardholder: { identification: { type: null, number: null } } }),
    );
    await expect(service.getSavedCardIdentification('cust-1', 'card-1')).resolves.toBeNull();

    fetchSpy.mockRejectedValueOnce(new Error('timeout'));
    await expect(service.getSavedCardIdentification('cust-1', 'card-1')).resolves.toBeNull();
  });

  it('should omit capture_mode manual for debit cards, send payer email when no customerId, and normalize processed to approved', async () => {
    const service = new MercadoPagoService(prodConfig());

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(201, {
        id: 'ORD02DEB',
        status: 'processed',
        status_detail: 'accredited',
      }),
    );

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

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(mockJsonResponse(200, rawResponse));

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
      .mockResolvedValue(mockJsonResponse(200, { id: 'ORD01', status: 'processed' }));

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
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(mockJsonResponse(200, payload));
      expect(await service.getPaymentStatus('ORD-STATUS')).toBe(expected);
    }
  });

  it('should safely handle non-JSON error responses when capturing', async () => {
    const service = new MercadoPagoService(prodConfig());

    jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 502,
      headers: new Headers(),
      json: async () => {
        throw new Error('Invalid JSON');
      },
    } as unknown as Response);

    const ok = await service.capturePayment('ORD502', 'capture-1');
    expect(ok).toBe(false);
  });

  it('should cover authorized/unknown statuses, network exceptions, and non-prod mock paths', async () => {
    const prodService = new MercadoPagoService(prodConfig());
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(mockJsonResponse(200, { status: 'authorized' }));
    expect(await prodService.getPaymentStatus('ORD-AUTH')).toBe('authorized');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(mockJsonResponse(200, { status: 'mystery_state' }));
    expect(await prodService.getPaymentStatus('ORD-MYSTERY')).toBeNull();

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(mockJsonResponse(404, {}));
    expect(await prodService.getPaymentStatus('ORD-404')).toBeNull();

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('network down'));
    expect(await prodService.getPaymentStatus('ORD-ERR')).toBeNull();

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('timeout'));
    expect(await prodService.cancelPayment('ORD-ERR')).toBe(false);

    const mockService = new MercadoPagoService(
      createConfig({
        NODE_ENV: 'development',
        BYPASS_PAYMENTS: 'true',
        MERCADO_PAGO_ACCESS_TOKEN: '',
      }),
    );
    const created = await mockService.createPreauthorizedPayment(100, 'tok', 'a@b.com', 'visa');
    expect(created.id).toMatch(/^mp_order_mock_/);
    expect(created.status).toBe('authorized');
    expect(await mockService.capturePayment('ORD-ANY')).toBe(true);
    expect(await mockService.getPaymentStatus('ORD-ANY')).toBeNull();
    expect(await mockService.getOrCreateCustomer('a@b.com')).toMatch(/^mp_cust_mock_/);
    expect((await mockService.saveCard('mp_cust_1', 'tok')).id).toMatch(/^mp_card_mock_/);
    expect(await mockService.deleteCard('mp_cust_1', 'mp_card_1')).toBe(true);
  });

  it('should search or create customers, save cards, and delete cards over configured non-prod base URL', async () => {
    const service = new MercadoPagoService(
      createConfig({
        NODE_ENV: 'test',
        BYPASS_PAYMENTS: 'false',
        MERCADO_PAGO_ACCESS_TOKEN: 'test-token',
        MERCADO_PAGO_API_BASE_URL: 'http://127.0.0.1:4010///',
      }),
    );

    const fetchSpy = jest.spyOn(global, 'fetch');

    fetchSpy.mockResolvedValueOnce(mockJsonResponse(200, { results: [{ id: 'cust-found' }] }));
    expect(await service.getOrCreateCustomer('vecino@test.com')).toBe('cust-found');
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'http://127.0.0.1:4010/v1/customers/search?email=vecino%40test.com',
    );

    fetchSpy
      .mockResolvedValueOnce(mockJsonResponse(200, { results: [] }))
      .mockResolvedValueOnce(mockJsonResponse(201, { id: 'cust-created' }));
    expect(await service.getOrCreateCustomer('new@test.com')).toBe('cust-created');

    fetchSpy
      .mockResolvedValueOnce(mockJsonResponse(500, {}))
      .mockResolvedValueOnce(mockJsonResponse(400, { message: 'bad email' }));
    await expect(service.getOrCreateCustomer('bad@test.com')).rejects.toThrow('bad email');

    fetchSpy.mockResolvedValueOnce(
      mockJsonResponse(201, {
        id: 987,
        last_four_digits: '4242',
        payment_method: { id: 'master' },
        expiration_month: 8,
        expiration_year: 2029,
      }),
    );
    expect(await service.saveCard('cust-created', 'tok-save')).toEqual({
      id: '987',
      last_four: '4242',
      brand: 'master',
      expiration_mo: 8,
      expiration_yr: 2029,
    });

    fetchSpy.mockResolvedValueOnce(mockJsonResponse(400, { message: 'invalid card token' }));
    await expect(service.saveCard('cust-created', 'tok-bad')).rejects.toMatchObject({
      message: 'invalid card token',
    });

    fetchSpy.mockResolvedValueOnce(mockJsonResponse(200, {}));
    expect(await service.deleteCard('cust-created', 'card-1')).toBe(true);

    fetchSpy.mockResolvedValueOnce(mockJsonResponse(404, { message: 'card not found' }));
    expect(await service.deleteCard('cust-created', 'card-missing')).toBe(false);

    fetchSpy.mockRejectedValueOnce(new Error('socket hang up'));
    expect(await service.deleteCard('cust-created', 'card-err')).toBe(false);
  });

  it('should not leak X-Meli-Session-Id or X-Idempotency-Key across consecutive SDK requests', async () => {
    const service = new MercadoPagoService(prodConfig());
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse(201, { id: 'ORD-1', status: 'action_required', status_detail: 'waiting_capture' }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, { id: 'ORD-2', status: 'processed', status_detail: 'accredited' }),
      );

    await service.createPreauthorizedPayment(
      100,
      'tok-1',
      'a@b.com',
      'visa',
      undefined,
      'idem-first',
      'credit_card',
      'ext-1',
      { deviceId: 'device-1' },
    );
    await service.createPreauthorizedPayment(
      200,
      'tok-2',
      'b@b.com',
      'debvisa',
      undefined,
      'idem-second',
    );

    const firstHeaders = fetchSpy.mock.calls[0][1]?.headers as Record<string, string>;
    const secondHeaders = fetchSpy.mock.calls[1][1]?.headers as Record<string, string>;
    expect(firstHeaders['X-Meli-Session-Id']).toBe('device-1');
    expect(firstHeaders['X-Idempotency-Key']).toBe('idem-first');
    expect(secondHeaders['X-Meli-Session-Id']).toBeUndefined();
    expect(secondHeaders['X-Idempotency-Key']).toBe('idem-second');
  });
});
