import { SupabaseAuthAdapter } from './supabase-auth.adapter';
import { AuthSession } from '../ports/auth-provider.port';

const getMockSupabaseAuthUser = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  email: 'vecino@redeco.test',
  identities: [{ id: 'identity-1' }],
  app_metadata: { role: 'CLIENTE' },
  user_metadata: { first_name: 'Ana', last_name: 'Gómez' },
  ...overrides,
});

const getMockSupabaseSession = (overrides: Record<string, unknown> = {}) => ({
  access_token: 'mock-access-token',
  user: getMockSupabaseAuthUser(),
  ...overrides,
});

describe('SupabaseAuthAdapter', () => {
  let adapter: SupabaseAuthAdapter;
  let supabaseAuth: any;

  beforeEach(() => {
    spyOn(window, 'fetch').and.callFake(async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    adapter = new SupabaseAuthAdapter();
    supabaseAuth = (adapter as any).supabase.auth;
  });

  afterEach(async () => {
    try {
      await supabaseAuth.stopAutoRefresh?.();
    } catch {
      // Ignore cleanup errors from mocked internals
    }
  });

  describe('onAuthStateChange', () => {
    it('should forward auth state events and unsubscribe cleanly', () => {
      const unsubscribeSpy = jasmine.createSpy('unsubscribe');
      let capturedCallback: ((event: string, session: unknown) => void) | undefined;

      spyOn(supabaseAuth, 'onAuthStateChange').and.callFake((cb: any) => {
        capturedCallback = cb;
        return { data: { subscription: { unsubscribe: unsubscribeSpy } } };
      });

      const listener = jasmine.createSpy('listener');
      const subscription = adapter.onAuthStateChange(listener);
      const mockSession = getMockSupabaseSession() as unknown as AuthSession;

      capturedCallback!('SIGNED_IN', mockSession);
      expect(listener).toHaveBeenCalledWith('SIGNED_IN', mockSession);

      subscription.unsubscribe();
      expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('signUp', () => {
    it('should preserve identities including empty array on repeated signup and pass metadata', async () => {
      const repeatedUser = getMockSupabaseAuthUser({ identities: [] });
      const signUpSpy = spyOn(supabaseAuth, 'signUp').and.resolveTo({
        data: { user: repeatedUser, session: null },
        error: null,
      });

      const result = await adapter.signUp({
        email: 'vecino@redeco.test',
        password: 'Password123!',
        data: { first_name: 'Ana', last_name: 'Gómez' },
      });

      expect(signUpSpy).toHaveBeenCalledWith({
        email: 'vecino@redeco.test',
        password: 'Password123!',
        options: { data: { first_name: 'Ana', last_name: 'Gómez' } },
      });
      expect(result.error).toBeNull();
      expect(result.session).toBeNull();
      expect(result.user?.identities).toEqual([]);
    });

    it('should pass undefined options when data is omitted and map errors', async () => {
      const signUpSpy = spyOn(supabaseAuth, 'signUp').and.resolveTo({
        data: { user: null, session: null },
        error: { status: 422, code: 'weak_password', message: 'Weak password' },
      });

      const result = await adapter.signUp({
        email: 'vecino@redeco.test',
        password: '123',
      });

      expect(signUpSpy).toHaveBeenCalledWith({
        email: 'vecino@redeco.test',
        password: '123',
        options: undefined,
      });
      expect(result.user).toBeNull();
      expect(result.session).toBeNull();
      expect(result.error).toEqual({
        status: 422,
        code: 'weak_password',
        message: 'Weak password',
      });
    });

    it('should normalize missing data fields to null', async () => {
      spyOn(supabaseAuth, 'signUp').and.resolveTo({ data: undefined, error: null });

      const result = await adapter.signUp({
        email: 'vecino@redeco.test',
        password: 'Password123!',
      });

      expect(result).toEqual({ user: null, session: null, error: null });
    });

    it('should preserve top-level GoTrue user with empty identities on repeated signup', async () => {
      (window.fetch as jasmine.Spy).and.callFake(async () =>
        new Response(
          JSON.stringify({
            id: 'fake-uuid-1',
            aud: 'authenticated',
            email: 'dup@redeco.test',
            identities: [],
            created_at: '2026-01-01T00:00:00Z',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );

      const result = await adapter.signUp({
        email: 'dup@redeco.test',
        password: 'Password123!',
      });

      expect(result.error).toBeNull();
      expect(result.session).toBeNull();
      expect(result.user?.id).toBe('fake-uuid-1');
      expect(result.user?.identities).toEqual([]);
    });

    it('should preserve top-level GoTrue user with identities on new signup', async () => {
      (window.fetch as jasmine.Spy).and.callFake(async () =>
        new Response(
          JSON.stringify({
            id: 'new-uuid-1',
            aud: 'authenticated',
            email: 'new@redeco.test',
            identities: [{ id: 'ident-1', provider: 'email' }],
            created_at: '2026-01-01T00:00:00Z',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );

      const result = await adapter.signUp({
        email: 'new@redeco.test',
        password: 'Password123!',
      });

      expect(result.error).toBeNull();
      expect(result.session).toBeNull();
      expect(result.user?.id).toBe('new-uuid-1');
      expect(result.user?.identities?.length).toBe(1);
    });
  });

  describe('signInWithPassword', () => {
    it('should return user and session on success', async () => {
      const mockSession = getMockSupabaseSession();
      spyOn(supabaseAuth, 'signInWithPassword').and.resolveTo({
        data: { user: mockSession.user, session: mockSession },
        error: null,
      });

      const result = await adapter.signInWithPassword({
        email: 'vecino@redeco.test',
        password: 'Password123!',
      });

      expect(result.error).toBeNull();
      expect(result.user?.id).toBe('user-1');
      expect(result.session?.access_token).toBe('mock-access-token');
    });

    it('should map sign-in error and handle missing data', async () => {
      spyOn(supabaseAuth, 'signInWithPassword').and.resolveTo({
        data: undefined,
        error: { status: 400, code: 'invalid_credentials', message: 'Invalid login' },
      });

      const result = await adapter.signInWithPassword({
        email: 'vecino@redeco.test',
        password: 'wrong',
      });

      expect(result).toEqual({
        user: null,
        session: null,
        error: { status: 400, code: 'invalid_credentials', message: 'Invalid login' },
      });
    });
  });

  describe('verifyOtp', () => {
    it('should return verified user and session', async () => {
      const mockSession = getMockSupabaseSession();
      const verifySpy = spyOn(supabaseAuth, 'verifyOtp').and.resolveTo({
        data: { user: mockSession.user, session: mockSession },
        error: null,
      });

      const result = await adapter.verifyOtp({
        email: 'vecino@redeco.test',
        token: '123456',
        type: 'signup',
      });

      expect(verifySpy).toHaveBeenCalledWith({
        email: 'vecino@redeco.test',
        token: '123456',
        type: 'signup',
      });
      expect(result.error).toBeNull();
      expect(result.user?.email).toBe('vecino@redeco.test');
    });

    it('should map OTP verification error and handle null data', async () => {
      spyOn(supabaseAuth, 'verifyOtp').and.resolveTo({
        data: { user: null, session: null },
        error: { status: 403, code: 'otp_expired', message: 'Token expired' },
      });

      const result = await adapter.verifyOtp({
        email: 'vecino@redeco.test',
        token: '000000',
        type: 'signup',
      });

      expect(result).toEqual({
        user: null,
        session: null,
        error: { status: 403, code: 'otp_expired', message: 'Token expired' },
      });
    });
  });

  describe('resendOtp', () => {
    it('should delegate to supabase.auth.resend and return null error on success', async () => {
      const resendSpy = spyOn(supabaseAuth, 'resend').and.resolveTo({
        data: { user: null, session: null },
        error: null,
      });

      const result = await adapter.resendOtp({
        email: 'vecino@redeco.test',
        type: 'signup',
      });

      expect(resendSpy).toHaveBeenCalledWith({
        type: 'signup',
        email: 'vecino@redeco.test',
      });
      expect(result).toEqual({ error: null });
    });

    it('should map status, code, and message when resend fails', async () => {
      spyOn(supabaseAuth, 'resend').and.resolveTo({
        data: { user: null, session: null },
        error: { status: 429, code: 'over_email_send_rate_limit', message: 'Rate limited' },
      });

      const result = await adapter.resendOtp({
        email: 'vecino@redeco.test',
        type: 'signup',
      });

      expect(result).toEqual({
        error: {
          status: 429,
          code: 'over_email_send_rate_limit',
          message: 'Rate limited',
        },
      });
    });
  });

  describe('signOut and getSession', () => {
    it('should call supabase.auth.signOut', async () => {
      const signOutSpy = spyOn(supabaseAuth, 'signOut').and.resolveTo({ error: null });

      await adapter.signOut();

      expect(signOutSpy).toHaveBeenCalledTimes(1);
    });

    it('should return session when present and null when absent', async () => {
      const mockSession = getMockSupabaseSession();
      const getSessionSpy = spyOn(supabaseAuth, 'getSession').and.resolveTo({
        data: { session: mockSession },
        error: null,
      });

      const withSession = await adapter.getSession();
      expect(withSession.data.session?.access_token).toBe('mock-access-token');

      getSessionSpy.and.resolveTo({ data: undefined, error: null });
      const withoutSession = await adapter.getSession();
      expect(withoutSession.data.session).toBeNull();
    });
  });
});
