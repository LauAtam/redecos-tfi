import { TestBed } from '@angular/core/testing';
import {
  AUTH_PROVIDER,
  AuthProvider,
  AuthSession,
  AuthStateChangeEvent,
  AuthUser,
} from '../ports/auth-provider.port';
import { Profile, UserCard } from '../models/auth.models';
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

const getMockAuthUser = (overrides: Partial<AuthUser> = {}): AuthUser => ({
  id: 'u-1',
  email: 'vecino@example.com',
  identities: [{ id: 'ident-1' }],
  app_metadata: { role: 'CLIENTE' },
  user_metadata: { first_name: 'Ana', last_name: 'Gomez', default_node_id: 'node-1' },
  ...overrides,
});

const getMockProfile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'u-1',
  email: 'vecino@example.com',
  first_name: 'Ana',
  last_name: 'Gomez',
  role: 'CLIENTE',
  default_node_id: 'node-1',
  ...overrides,
});

const getMockUserCard = (overrides: Partial<UserCard> = {}): UserCard => ({
  id: 'card-1',
  profile_id: 'u-1',
  card_id: 'mp-card-1',
  last_four: '4242',
  brand: 'visa',
  expiration_mo: 8,
  expiration_yr: 2030,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const createJsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const flushMicrotasks = async (predicate?: () => boolean) => {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (predicate && predicate()) return;
  }
};

describe('AuthService (decoupled AUTH_PROVIDER)', () => {
  let stateCallback:
    | ((event: AuthStateChangeEvent, session: AuthSession | null) => void)
    | undefined;
  let unsubscribeSpy: jasmine.Spy;
  let mockProvider: jasmine.SpyObj<AuthProvider>;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    stateCallback = undefined;
    unsubscribeSpy = jasmine.createSpy('unsubscribe');

    mockProvider = jasmine.createSpyObj<AuthProvider>('AuthProvider', [
      'onAuthStateChange',
      'signUp',
      'signInWithPassword',
      'verifyOtp',
      'resendOtp',
      'signOut',
      'getSession',
    ]);

    mockProvider.onAuthStateChange.and.callFake((cb) => {
      stateCallback = cb;
      return { unsubscribe: unsubscribeSpy };
    });

    mockProvider.signOut.and.resolveTo();
    mockProvider.getSession.and.resolveTo({
      data: { session: { access_token: 'tok-1', user: getMockAuthUser() } },
    });
    mockProvider.resendOtp.and.resolveTo({ error: null });

    fetchSpy = spyOn(window, 'fetch').and.callFake(async () =>
      createJsonResponse(getMockProfile()),
    );

    TestBed.configureTestingModule({
      providers: [{ provide: AUTH_PROVIDER, useValue: mockProvider }, AuthService],
    });
  });

  describe('constructor auth state handling', () => {
    it('should enrich profile from backend on SIGNED_IN and skip duplicate fetch for same user', async () => {
      const service = TestBed.inject(AuthService);
      fetchSpy.and.callFake(async () =>
        createJsonResponse(getMockProfile({ role: 'admin', first_name: 'Elena' })),
      );
      const token = makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } });
      const session: AuthSession = { access_token: token, user: getMockAuthUser() };

      stateCallback!('SIGNED_IN', session);
      await flushMicrotasks(() => service.authInitialized());

      expect(service.authInitialized()).toBeTrue();
      expect(service.currentUserValue?.role).toBe('ADMIN');
      expect(service.userRole()).toBe('ADMIN');
      expect(service.currentUser()?.first_name).toBe('Elena');
      expect(fetchSpy.calls.count()).toBe(1);

      stateCallback!('TOKEN_REFRESHED', session);
      await flushMicrotasks();
      expect(fetchSpy.calls.count()).toBe(1);
    });

    it('should reset lastFetchedProfileId when session clears so next login re-fetches /profiles/me', async () => {
      const service = TestBed.inject(AuthService);
      const token = makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } });
      const session: AuthSession = { access_token: token, user: getMockAuthUser() };

      stateCallback!('SIGNED_IN', session);
      await flushMicrotasks(() => service.authInitialized());
      const firstCallCount = fetchSpy.calls.count();
      expect(firstCallCount).toBeGreaterThanOrEqual(1);

      stateCallback!('SIGNED_OUT', null);
      stateCallback!('SIGNED_IN', session);
      await flushMicrotasks(() => service.authInitialized());
      expect(fetchSpy.calls.count()).toBeGreaterThan(firstCallCount);
    });

    it('should mark authInitialized true when profile load returns error or rejects', async () => {
      const service = TestBed.inject(AuthService);
      spyOn(console, 'error');
      fetchSpy.and.resolveTo(createJsonResponse({ message: 'Server error' }, 500));

      const session: AuthSession = {
        access_token: makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } }),
        user: getMockAuthUser(),
      };

      stateCallback!('SIGNED_IN', session);
      await flushMicrotasks(() => service.authInitialized());
      expect(service.authInitialized()).toBeTrue();
      expect(console.error).toHaveBeenCalled();

      stateCallback!('SIGNED_OUT', null);
      spyOn(service, 'getUserProfile').and.rejectWith(new Error('Boom'));
      stateCallback!('SIGNED_IN', session);
      await flushMicrotasks(() => service.authInitialized());
      expect(service.authInitialized()).toBeTrue();
    });

    it('should ignore stale onAuthStateChange profile response after logout or account switch', async () => {
      const service = TestBed.inject(AuthService);
      let resolveFirst!: (val: { user: Profile | null; error: any }) => void;
      const pendingFirst = new Promise<{ user: Profile | null; error: any }>((resolve) => {
        resolveFirst = resolve;
      });
      spyOn(service, 'getUserProfile').and.returnValue(pendingFirst);

      stateCallback!('SIGNED_IN', {
        access_token: makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } }),
        user: getMockAuthUser({ id: 'u-1' }),
      });
      stateCallback!('SIGNED_OUT', null);

      resolveFirst({ user: getMockProfile({ id: 'u-1', first_name: 'Stale' }), error: null });
      await flushMicrotasks();

      expect(service.currentUserValue).toBeNull();
    });

    it('should ignore stale onAuthStateChange rejection after logout', async () => {
      const service = TestBed.inject(AuthService);
      spyOn(console, 'error');
      let rejectFirst!: (err: Error) => void;
      const pendingFirst = new Promise<{ user: Profile | null; error: any }>((_res, rej) => {
        rejectFirst = rej;
      });
      spyOn(service, 'getUserProfile').and.returnValue(pendingFirst);

      stateCallback!('SIGNED_IN', {
        access_token: makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } }),
        user: getMockAuthUser({ id: 'u-1' }),
      });
      stateCallback!('SIGNED_OUT', null);

      rejectFirst(new Error('late error'));
      await flushMicrotasks();

      expect(service.currentUserValue).toBeNull();
      expect(console.error).not.toHaveBeenCalled();
    });

    it('should unsubscribe on ngOnDestroy', () => {
      const service = TestBed.inject(AuthService);
      service.ngOnDestroy();
      expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('getRoleFromToken', () => {
    it('should ignore user_metadata.role and trust app_metadata.role or fallback CLIENTE', () => {
      const service = TestBed.inject(AuthService);

      const forgedToken = makeJwt({
        sub: 'u-1',
        user_metadata: { role: 'ADMIN' },
      });
      expect(service.getRoleFromToken(forgedToken)).toBe('CLIENTE');

      const adminToken = makeJwt({
        sub: 'u-1',
        app_metadata: { role: ' admin ' },
        user_metadata: { role: 'CLIENTE' },
      });
      expect(service.getRoleFromToken(adminToken)).toBe('ADMIN');

      const directRoleToken = makeJwt({ sub: 'u-1', role: 'nodo' });
      expect(service.getRoleFromToken(directRoleToken)).toBe('NODO');

      for (const reserved of ['authenticated', 'anon', 'service_role']) {
        const reservedToken = makeJwt({ sub: 'u-1', role: reserved });
        expect(service.getRoleFromToken(reservedToken)).toBe('CLIENTE');
      }

      const blankRoleToken = makeJwt({ sub: 'u-1', app_metadata: { role: '   ' } });
      expect(service.getRoleFromToken(blankRoleToken)).toBe('CLIENTE');

      expect(service.getRoleFromToken('not-a-jwt')).toBe('CLIENTE');
    });
  });

  describe('register', () => {
    it('should never trust user_metadata.role and should force CLIENTE', async () => {
      const service = TestBed.inject(AuthService);
      mockProvider.signUp.and.resolveTo({
        user: getMockAuthUser({
          id: 'new-1',
          email: 'new@example.com',
          identities: [{ id: 'ident-new' }],
          user_metadata: { role: 'ADMIN', first_name: 'Ana', last_name: 'Gomez' },
        }),
        session: null,
        error: null,
      });

      const res = await service.register('new@example.com', 'Secret123!', 'Ana', 'Gomez');
      expect(res.error).toBeNull();
      expect(res.user?.role).toBe('CLIENTE');
    });

    it('should return auth/user-already-exists when repeated signup returns empty identities array', async () => {
      const service = TestBed.inject(AuthService);
      mockProvider.signUp.and.resolveTo({
        user: getMockAuthUser({ identities: [] }),
        session: null,
        error: null,
      });

      const res = await service.register('vecino@example.com', 'Secret123!', 'Ana', 'Gomez');
      expect(res.user).toBeNull();
      expect(res.error).toEqual({
        code: 'auth/user-already-exists',
        message:
          'El correo electrónico ya se encuentra registrado. Iniciá sesión o probá con otro correo.',
      });
    });

    it('should map provider errors on register', async () => {
      const service = TestBed.inject(AuthService);
      mockProvider.signUp.and.resolveTo({
        user: null,
        session: null,
        error: { code: 'user_already_exists', message: 'exists' },
      });

      const res = await service.register('dup@example.com', 'Secret123!', 'Ana', 'Gomez');
      expect(res.user).toBeNull();
      expect(res.error?.code).toBe('auth/user-already-exists');
    });

    it('should fail closed with auth/unexpected when signUp returns null user without error', async () => {
      const service = TestBed.inject(AuthService);
      mockProvider.signUp.and.resolveTo({ user: null, session: null, error: null });

      const res = await service.register('anon@example.com', 'Secret123!', 'Luz', 'Diaz');
      expect(res.user).toBeNull();
      expect(res.error).toEqual({
        code: 'auth/unexpected',
        message: 'No se pudo completar el registro. Intentá nuevamente en unos momentos.',
      });
    });

    it('should catch unexpected exceptions during register', async () => {
      const service = TestBed.inject(AuthService);
      mockProvider.signUp.and.rejectWith(new Error('network fail'));

      const res = await service.register('err@example.com', 'Secret123!', 'Ana', 'Gomez');
      expect(res.user).toBeNull();
      expect(res.error?.code).toBe('auth/unexpected');
    });
  });

  describe('login and mapError branches', () => {
    it('should sign in and merge backend profile', async () => {
      const service = TestBed.inject(AuthService);
      const token = makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } });
      mockProvider.signInWithPassword.and.resolveTo({
        user: getMockAuthUser(),
        session: { access_token: token, user: getMockAuthUser() },
        error: null,
      });
      fetchSpy.and.resolveTo(createJsonResponse(getMockProfile({ role: 'nodo' })));

      const res = await service.login('vecino@example.com', 'Secret123!');
      expect(res.error).toBeNull();
      expect(res.user?.role).toBe('NODO');
      expect(service.currentUserValue?.role).toBe('NODO');
    });

    it('should fall back to base profile when backend profile fetch fails', async () => {
      const service = TestBed.inject(AuthService);
      mockProvider.signInWithPassword.and.resolveTo({
        user: getMockAuthUser({ app_metadata: { role: 'ADMIN' } }),
        session: null,
        error: null,
      });
      fetchSpy.and.resolveTo(createJsonResponse({ message: 'Unavailable' }, 500));

      const res = await service.login('vecino@example.com', 'Secret123!');
      expect(res.error).toBeNull();
      expect(res.user?.role).toBe('ADMIN');
    });

    it('should map known auth error codes and HTTP statuses', async () => {
      const service = TestBed.inject(AuthService);
      const cases: Array<{ error: any; expectedCode: string }> = [
        { error: null, expectedCode: 'unknown' },
        { error: { code: 'invalid_credentials', message: 'bad' }, expectedCode: 'auth/invalid-credentials' },
        { error: { status: 400, message: 'User already registered' }, expectedCode: 'auth/user-already-exists' },
        { error: { status: 400, message: 'Invalid login credentials' }, expectedCode: 'auth/invalid-credentials' },
        { error: { status: 400, message: 'Bad payload' }, expectedCode: 'auth/bad-request' },
        { error: { status: 403, message: 'Access denied' }, expectedCode: 'auth/forbidden' },
        { error: { status: 403, code: 'otp_expired', message: 'Token expired' }, expectedCode: 'auth/otp-expired' },
        { error: { status: 403, message: 'Token has expired or is invalid' }, expectedCode: 'auth/otp-expired' },
        { error: { status: 422, message: 'Unprocessable' }, expectedCode: 'auth/invalid-data' },
        { error: { code: 'over_query_limit', message: 'Limit' }, expectedCode: 'auth/too-many-requests' },
        { error: { code: 'over_email_send_rate_limit', message: 'Email limit' }, expectedCode: 'auth/too-many-requests' },
        { error: { status: 429, message: 'Too many' }, expectedCode: 'auth/too-many-requests' },
        { error: { status: 503, message: '' }, expectedCode: 'auth/error' },
      ];

      for (const testCase of cases) {
        mockProvider.signInWithPassword.and.resolveTo({
          user: null,
          session: null,
          error: testCase.error,
        });

        const res = await service.login('vecino@example.com', 'pw');
        expect(res.user).toBeNull();
        expect(res.error?.code).toBe(testCase.expectedCode);
      }
    });

    it('should catch unexpected login exceptions', async () => {
      const service = TestBed.inject(AuthService);
      mockProvider.signInWithPassword.and.rejectWith(new Error('offline'));

      const res = await service.login('vecino@example.com', 'pw');
      expect(res.user).toBeNull();
      expect(res.error?.code).toBe('auth/unexpected');
    });
  });

  describe('verifyOtp and resendOtp', () => {
    it('should verify OTP, enrich profile from backend, and require session access_token', async () => {
      const service = TestBed.inject(AuthService);
      const token = makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } });
      mockProvider.verifyOtp.and.resolveTo({
        user: getMockAuthUser(),
        session: { access_token: token, user: getMockAuthUser() },
        error: null,
      });
      fetchSpy.and.resolveTo(createJsonResponse(getMockProfile({ first_name: 'Clara', role: 'cliente' })));

      const res = await service.verifyOtp('vecino@example.com', ' 123456 ');
      expect(mockProvider.verifyOtp).toHaveBeenCalledWith({
        email: 'vecino@example.com',
        token: '123456',
        type: 'signup',
      });
      expect(res.error).toBeNull();
      expect(res.user?.id).toBe('u-1');
      expect(res.user?.first_name).toBe('Clara');
      expect(service.authInitialized()).toBeTrue();
      expect(service.currentUserValue?.email).toBe('vecino@example.com');

      mockProvider.verifyOtp.and.resolveTo({
        user: getMockAuthUser(),
        session: null,
        error: null,
      });
      const noSessionRes = await service.verifyOtp('vecino@example.com', '123456');
      expect(noSessionRes.user).toBeNull();
      expect(noSessionRes.error?.code).toBe('auth/no-session');
    });

    it('should handle verifyOtp error, missing user, and unexpected exception', async () => {
      const service = TestBed.inject(AuthService);

      mockProvider.verifyOtp.and.resolveTo({
        user: null,
        session: null,
        error: { status: 400, message: 'Bad token' },
      });
      expect((await service.verifyOtp('a@b.com', '000000')).error?.code).toBe('auth/bad-request');

      mockProvider.verifyOtp.and.resolveTo({ user: null, session: null, error: null });
      const missingUserRes = await service.verifyOtp('a@b.com', '000000');
      expect(missingUserRes.error).toEqual({
        code: 'auth/unexpected',
        message: 'No se pudo obtener el usuario.',
      });

      mockProvider.verifyOtp.and.rejectWith(new Error('crash'));
      expect((await service.verifyOtp('a@b.com', '000000')).error?.code).toBe('auth/unexpected');
    });

    it('should resend OTP successfully, map errors, and catch exceptions', async () => {
      const service = TestBed.inject(AuthService);

      const okRes = await service.resendOtp('vecino@example.com');
      expect(mockProvider.resendOtp).toHaveBeenCalledWith({
        email: 'vecino@example.com',
        type: 'signup',
      });
      expect(okRes).toEqual({ error: null });

      mockProvider.resendOtp.and.resolveTo({
        error: { status: 429, message: 'Too many requests' },
      });
      const errRes = await service.resendOtp('vecino@example.com');
      expect(errRes.error?.code).toBe('auth/too-many-requests');

      mockProvider.resendOtp.and.rejectWith(new Error('socket closed'));
      const exRes = await service.resendOtp('vecino@example.com');
      expect(exRes.error?.code).toBe('auth/unexpected');
    });
  });

  describe('profiles, session helpers, cards, and account deletion', () => {
    it('should require session token for getUserProfile and route /profiles/me vs /profiles/:id', async () => {
      const service = TestBed.inject(AuthService);

      mockProvider.getSession.and.resolveTo({ data: { session: null } });
      const noSessionRes = await service.getUserProfile('u-1');
      expect(noSessionRes.error?.code).toBe('auth/no-session');

      mockProvider.getSession.and.resolveTo({
        data: { session: { access_token: 'tok-1', user: getMockAuthUser() } },
      });
      await service.getUserProfile('u-2');
      expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/profiles\/u-2$/);

      stateCallback!('SIGNED_IN', {
        access_token: makeJwt({ sub: 'u-1', app_metadata: { role: 'CLIENTE' } }),
        user: getMockAuthUser(),
      });
      await flushMicrotasks();
      await service.getUserProfile('u-1');
      expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/profiles\/me$/);
    });

    it('should update profile and handle error response', async () => {
      const service = TestBed.inject(AuthService);
      const updated = getMockProfile({ first_name: 'Sofía' });
      fetchSpy.and.resolveTo(createJsonResponse(updated));

      const okRes = await service.updateProfile({ first_name: 'Sofía' });
      expect(okRes.error).toBeNull();
      expect(service.currentUserValue?.first_name).toBe('Sofía');

      fetchSpy.and.resolveTo(createJsonResponse({ message: 'Forbidden' }, 403));
      const errRes = await service.updateProfile({ first_name: 'X' });
      expect(errRes.user).toBeNull();
      expect(errRes.error?.code).toBe('api/403');
    });

    it('should logout, getSession, getSessionToken, and build headers with or without token', async () => {
      const service = TestBed.inject(AuthService);
      expect(await service.getSessionToken()).toBe('tok-1');
      expect(await service.getHeaders()).toEqual({
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-1',
      });
      expect((await service.getSession()).data.session?.access_token).toBe('tok-1');

      mockProvider.getSession.and.resolveTo({ data: { session: null } });
      expect(await service.getSessionToken()).toBe('');
      expect(await service.getHeaders()).toEqual({ 'Content-Type': 'application/json' });

      await service.logout();
      expect(mockProvider.signOut).toHaveBeenCalledTimes(1);
      expect(service.currentUserValue).toBeNull();
    });

    it('should manage saved cards and account deletion requests', async () => {
      const service = TestBed.inject(AuthService);
      const card = getMockUserCard();

      fetchSpy.and.resolveTo(createJsonResponse([card]));
      expect((await service.listSavedCards()).data).toEqual([card]);

      fetchSpy.and.resolveTo(createJsonResponse(card));
      expect((await service.addSavedCard('card-tok')).data).toEqual(card);

      fetchSpy.and.resolveTo(new Response(null, { status: 204 }));
      expect(await service.deleteSavedCard('card-1')).toEqual({ success: true, error: null });

      fetchSpy.and.resolveTo(createJsonResponse({ message: 'Not found' }, 404));
      expect((await service.deleteSavedCard('missing')).success).toBeFalse();

      mockProvider.getSession.and.resolveTo({ data: { session: null } });
      const noSessionDel = await service.requestAccountDeletion('Moving out');
      expect(noSessionDel.success).toBeFalse();
      expect(noSessionDel.error?.code).toBe('auth/no-session');

      mockProvider.getSession.and.resolveTo({
        data: { session: { access_token: 'tok-1', user: getMockAuthUser() } },
      });
      fetchSpy.and.resolveTo(createJsonResponse({ ok: true }));
      expect(await service.requestAccountDeletion('No longer needed')).toEqual({
        success: true,
        error: null,
      });
    });
  });
});
