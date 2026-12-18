import { TestBed } from '@angular/core/testing';
import {
  AUTH_PROVIDER,
  AuthProvider,
  AuthSession,
  AuthStateChangeEvent,
} from '../ports/auth-provider.port';
import { AuthService } from './auth.service';

function makeJwt(payload: Record<string, any>): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const body = btoa(JSON.stringify(payload))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${header}.${body}.sig`;
}

describe('AuthService (decoupled AUTH_PROVIDER)', () => {
  let stateCallback:
    | ((event: AuthStateChangeEvent, session: AuthSession | null) => void)
    | undefined;
  let mockProvider: jasmine.SpyObj<AuthProvider>;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    stateCallback = undefined;

    mockProvider = jasmine.createSpyObj<AuthProvider>('AuthProvider', [
      'onAuthStateChange',
      'signUp',
      'signInWithPassword',
      'verifyOtp',
      'signOut',
      'getSession',
    ]);

    mockProvider.onAuthStateChange.and.callFake((cb) => {
      stateCallback = cb;
      return { unsubscribe: jasmine.createSpy('unsubscribe') };
    });

    mockProvider.signOut.and.returnValue(Promise.resolve());
    mockProvider.getSession.and.returnValue(
      Promise.resolve({ data: { session: { access_token: 'tok-1', user: { id: 'u-1' } } } }),
    );

    fetchSpy = spyOn(window, 'fetch').and.callFake(async () =>
      new Response(
        JSON.stringify({
          id: 'u-1',
          email: 'vecino@example.com',
          role: 'CLIENTE',
          default_node_id: 'node-1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    TestBed.configureTestingModule({
      providers: [{ provide: AUTH_PROVIDER, useValue: mockProvider }, AuthService],
    });
  });

  it('should ignore user_metadata.role and trust app_metadata.role or fallback CLIENTE', () => {
    const service = TestBed.inject(AuthService);

    const forgedToken = makeJwt({
      sub: 'u-1',
      user_metadata: { role: 'ADMIN' },
    });
    expect(service.getRoleFromToken(forgedToken)).toBe('CLIENTE');

    const adminToken = makeJwt({
      sub: 'u-1',
      app_metadata: { role: 'admin' },
      user_metadata: { role: 'CLIENTE' },
    });
    expect(service.getRoleFromToken(adminToken)).toBe('ADMIN');
  });

  it('should reset lastFetchedProfileId when session clears so next login re-fetches /profiles/me', async () => {
    TestBed.inject(AuthService);
    const token = makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } });
    const session: AuthSession = {
      access_token: token,
      user: { id: 'u-1', email: 'vecino@example.com', app_metadata: { role: 'CLIENTE' } },
    };

    stateCallback!('SIGNED_IN', session);
    await Promise.resolve();
    await Promise.resolve();
    const firstCallCount = fetchSpy.calls.count();
    expect(firstCallCount).toBeGreaterThanOrEqual(1);

    // Clear session (session expired / SIGNED_OUT)
    stateCallback!('SIGNED_OUT', null);

    // Re-login with same user id should fetch profile again instead of returning stale cache
    stateCallback!('SIGNED_IN', session);
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchSpy.calls.count()).toBeGreaterThan(firstCallCount);
  });

  it('register should never trust user_metadata.role and should force CLIENTE', async () => {
    const service = TestBed.inject(AuthService);
    mockProvider.signUp.and.returnValue(
      Promise.resolve({
        user: {
          id: 'new-1',
          email: 'new@example.com',
          user_metadata: { role: 'ADMIN', first_name: 'Ana', last_name: 'Gomez' },
        },
        session: null,
        error: null,
      }),
    );

    const res = await service.register('new@example.com', 'Secret123!', 'Ana', 'Gomez');
    expect(res.error).toBeNull();
    expect(res.user?.role).toBe('CLIENTE');
  });
});
