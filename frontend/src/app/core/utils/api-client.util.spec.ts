import { apiFetch } from './api-client.util';

describe('apiFetch utility', () => {
  afterEach(() => {
    jasmine.getEnv();
  });

  it('should attach Bearer token, JSON content-type, and parse JSON response', async () => {
    const fetchSpy = spyOn(window, 'fetch').and.returnValue(
      Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const res = await apiFetch<{ ok: boolean }>('/health', {
      method: 'POST',
      token: 'jwt-123',
      body: { ping: 1 },
    });

    expect(res.error).toBeNull();
    expect(res.data).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledWith(
      jasmine.stringMatching(/\/health$/),
      jasmine.objectContaining({
        method: 'POST',
        headers: jasmine.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer jwt-123',
        }),
      }),
    );
  });

  it('should normalize array validation error messages from backend', async () => {
    spyOn(window, 'fetch').and.returnValue(
      Promise.resolve(
        new Response(JSON.stringify({ message: ['campo requerido', 'formato inválido'] }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const res = await apiFetch('/products', { method: 'POST', body: {} });
    expect(res.data).toBeNull();
    expect(res.error?.code).toBe('api/400');
    expect(res.error?.message).toBe('campo requerido, formato inválido');
  });

  it('should return null data without error on HTTP 204', async () => {
    spyOn(window, 'fetch').and.returnValue(Promise.resolve(new Response(null, { status: 204 })));

    const res = await apiFetch('/nodes/1', { method: 'DELETE' });
    expect(res.data).toBeNull();
    expect(res.error).toBeNull();
  });

  it('should map TimeoutError to api/timeout', async () => {
    const timeoutErr = new DOMException('Timed out', 'TimeoutError');
    spyOn(window, 'fetch').and.returnValue(Promise.reject(timeoutErr));

    const res = await apiFetch('/products');
    expect(res.data).toBeNull();
    expect(res.error?.code).toBe('api/timeout');
  });
});
