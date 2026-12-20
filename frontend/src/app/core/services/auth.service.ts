import { Injectable, Inject, Optional, OnDestroy, signal, computed } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AuthResponse, Profile, AppError, UserCard } from '../models/auth.models';
import { AUTH_PROVIDER, AuthProvider, AuthUser } from '../ports/auth-provider.port';
import { SupabaseAuthAdapter } from '../adapters/supabase-auth.adapter';
import { apiFetch } from '../utils/api-client.util';

const RESERVED_SUPABASE_ROLES = new Set(['AUTHENTICATED', 'ANON', 'SERVICE_ROLE']);

@Injectable({
  providedIn: 'root',
})
export class AuthService implements OnDestroy {
  private readonly authProvider: AuthProvider;
  private authSubscription?: { unsubscribe: () => void };

  // CACHE: BehaviorSubject y Signals guardan el estado actual del perfil
  private currentUserSubject = new BehaviorSubject<Profile | null>(null);
  public currentUser$ = this.currentUserSubject.asObservable();

  private currentUserSignal = signal<Profile | null>(null);
  public currentUser = this.currentUserSignal.asReadonly();
  public userRole = computed(() => this.currentUser()?.role || null);
  private authInitializedSubject = new BehaviorSubject<boolean>(false);
  public authInitialized$ = this.authInitializedSubject.asObservable();
  public authInitialized = signal<boolean>(false);

  private lastFetchedProfileId: string | null = null;

  constructor(@Optional() @Inject(AUTH_PROVIDER) injectedProvider?: AuthProvider) {
    this.authProvider = injectedProvider ?? new SupabaseAuthAdapter();

    this.authSubscription = this.authProvider.onAuthStateChange((_event, session) => {
      if (session?.user) {
        if (this.lastFetchedProfileId === session.user.id) {
          return;
        }

        this.authInitialized.set(false);
        this.authInitializedSubject.next(false);

        const baseProfile = this.mapUserToProfile(session.user, session.access_token);
        this.currentUserSubject.next(baseProfile);
        this.currentUserSignal.set(baseProfile);
        const targetUserId = session.user.id;
        this.lastFetchedProfileId = targetUserId;

        this.getUserProfile(targetUserId)
          .then(({ user: dbProfile, error }) => {
            if (this.lastFetchedProfileId !== targetUserId) {
              return;
            }
            if (dbProfile && !error) {
              const authoritativeRole = String(
                dbProfile.role || baseProfile.role || 'CLIENTE',
              ).toUpperCase();
              const enrichedProfile: Profile = {
                ...baseProfile,
                ...dbProfile,
                role: authoritativeRole,
              };
              this.currentUserSubject.next(enrichedProfile);
              this.currentUserSignal.set(enrichedProfile);
            } else if (error) {
              console.error('Error al cargar perfil en inicialización de sesión:', error);
            }
            this.authInitialized.set(true);
            this.authInitializedSubject.next(true);
          })
          .catch((e) => {
            if (this.lastFetchedProfileId !== targetUserId) {
              return;
            }
            console.error('Excepción al cargar perfil en inicialización de sesión:', e);
            this.authInitialized.set(true);
            this.authInitializedSubject.next(true);
          });
      } else {
        this.lastFetchedProfileId = null;
        this.currentUserSubject.next(null);
        this.currentUserSignal.set(null);
        this.authInitialized.set(true);
        this.authInitializedSubject.next(true);
      }
    });
  }

  ngOnDestroy(): void {
    this.authSubscription?.unsubscribe();
  }

  public get currentUserValue(): Profile | null {
    return this.currentUserSubject.value;
  }

  public getRoleFromToken(token: string): string {
    try {
      const payloadBase64 = token.split('.')[1];
      const decoded = JSON.parse(atob(payloadBase64.replace(/-/g, '+').replace(/_/g, '/')));
      const appRole = decoded.app_metadata?.role;
      if (typeof appRole === 'string' && appRole.trim()) {
        return appRole.trim().toUpperCase();
      }
      const fallbackRole = decoded.role;
      if (typeof fallbackRole === 'string' && fallbackRole.trim()) {
        const normalized = fallbackRole.trim().toUpperCase();
        return RESERVED_SUPABASE_ROLES.has(normalized) ? 'CLIENTE' : normalized;
      }
      return 'CLIENTE';
    } catch {
      return 'CLIENTE';
    }
  }

  private mapUserToProfile(user: AuthUser, token?: string): Profile {
    const rawRole = token
      ? this.getRoleFromToken(token)
      : (user.app_metadata?.['role'] || 'CLIENTE');

    return {
      id: user.id || '',
      email: user.email || '',
      first_name: user.user_metadata?.['first_name'] || '',
      last_name: user.user_metadata?.['last_name'] || '',
      role: String(rawRole || 'CLIENTE').trim().toUpperCase(),
      default_node_id: user.user_metadata?.['default_node_id'] || undefined,
    };
  }

  private mapError(error: any): AppError {
    if (!error) {
      return { code: 'unknown', message: 'Error desconocido' };
    }

    const status = error.status;
    const errorCode = error.code;
    const errorMessage = (error.message || '').toLowerCase();

    let code = 'auth/error';
    let message = error.message || 'Error de conexión con el servidor.';

    if (errorCode === 'user_already_exists') {
      return {
        code: 'auth/user-already-exists',
        message: 'El correo electrónico ya se encuentra registrado.',
        originalError: error,
      };
    }
    if (errorCode === 'invalid_credentials') {
      return {
        code: 'auth/invalid-credentials',
        message: 'Credenciales inválidas. Por favor, verifica tu correo y contraseña.',
        originalError: error,
      };
    }
    if (errorCode === 'otp_expired' || (status === 403 && /expired|invalid|token/i.test(errorMessage))) {
      return {
        code: 'auth/otp-expired',
        message: 'El código de verificación es inválido o expiró. Solicitá uno nuevo.',
        originalError: error,
      };
    }
    if (errorCode === 'over_query_limit' || errorCode === 'over_email_send_rate_limit') {
      return {
        code: 'auth/too-many-requests',
        message: 'Se ha excedido el límite de solicitudes. Intente más tarde.',
        originalError: error,
      };
    }

    switch (status) {
      case 400:
        if (/already registered|already in use|ya existe/i.test(errorMessage)) {
          code = 'auth/user-already-exists';
          message = 'El correo electrónico ya se encuentra registrado.';
        } else if (/invalid.*credentials|invalid login/i.test(errorMessage)) {
          code = 'auth/invalid-credentials';
          message = 'Credenciales inválidas. Por favor, verifica tu correo y contraseña.';
        } else {
          code = 'auth/bad-request';
          message = 'La solicitud es inválida. Revisa los datos ingresados.';
        }
        break;
      case 403:
        code = 'auth/forbidden';
        message = 'El código es inválido o no tenés permiso para realizar esta acción.';
        break;
      case 422:
        code = 'auth/invalid-data';
        message = 'Los datos proporcionados no son válidos.';
        break;
      case 429:
        code = 'auth/too-many-requests';
        message = 'Demasiados intentos. Por favor, espera un momento.';
        break;
    }

    return { code, message, originalError: error };
  }

  async register(
    email: string,
    password: string,
    firstName: string,
    lastName: string,
  ): Promise<AuthResponse> {
    try {
      const { user, error } = await this.authProvider.signUp({
        email,
        password,
        data: {
          first_name: firstName,
          last_name: lastName,
        },
      });

      if (error) {
        return { user: null, error: this.mapError(error) };
      }

      if (!user) {
        return {
          user: null,
          error: {
            code: 'auth/unexpected',
            message: 'No se pudo completar el registro. Intentá nuevamente en unos momentos.',
          },
        };
      }

      if (Array.isArray(user.identities) && user.identities.length === 0) {
        return {
          user: null,
          error: {
            code: 'auth/user-already-exists',
            message:
              'El correo electrónico ya se encuentra registrado. Iniciá sesión o probá con otro correo.',
          },
        };
      }

      const profile: Profile = {
        id: user?.id || '',
        email: user?.email || email,
        first_name: user?.user_metadata?.['first_name'] || firstName,
        last_name: user?.user_metadata?.['last_name'] || lastName,
        role: 'CLIENTE',
      };

      return { user: profile, error: null };
    } catch (err) {
      return {
        user: null,
        error: {
          code: 'auth/unexpected',
          message: 'Ocurrió un error inesperado durante el registro.',
          originalError: err,
        },
      };
    }
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    try {
      const { user, session, error } = await this.authProvider.signInWithPassword({
        email,
        password,
      });

      if (error || !user) {
        return { user: null, error: this.mapError(error) };
      }

      const baseProfile = this.mapUserToProfile(user, session?.access_token);
      this.currentUserSubject.next(baseProfile);
      this.currentUserSignal.set(baseProfile);
      this.lastFetchedProfileId = user.id;

      const { user: dbProfile, error: profileErr } = await this.getUserProfile(user.id);
      if (dbProfile && !profileErr) {
        const merged: Profile = {
          ...baseProfile,
          ...dbProfile,
          role: String(dbProfile.role || baseProfile.role || 'CLIENTE').toUpperCase(),
        };
        this.currentUserSubject.next(merged);
        this.currentUserSignal.set(merged);
        return { user: merged, error: null };
      }

      return { user: baseProfile, error: null };
    } catch (err) {
      return {
        user: null,
        error: {
          code: 'auth/unexpected',
          message: 'Ocurrió un error inesperado al intentar iniciar sesión.',
          originalError: err,
        },
      };
    }
  }

  async getUserProfile(userId: string): Promise<AuthResponse> {
    const token = await this.getSessionToken();
    if (!token) {
      return {
        user: null,
        error: { code: 'auth/no-session', message: 'No hay sesión de autenticación activa.' },
      };
    }

    const isCurrentUser = userId === this.currentUserSubject.value?.id;
    const path = userId && !isCurrentUser ? `/profiles/${userId}` : '/profiles/me';

    const { data, error } = await apiFetch<Profile>(path, {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener el perfil del servidor.',
    });

    return { user: data, error };
  }

  async updateProfile(dto: {
    first_name?: string;
    last_name?: string;
    default_node_id?: string;
  }): Promise<AuthResponse> {
    const token = await this.getSessionToken();
    const { data, error } = await apiFetch<Profile>('/profiles/me', {
      method: 'PATCH',
      token,
      body: dto,
      defaultErrorMessage: 'Error al actualizar el perfil.',
    });

    if (error || !data) {
      return { user: null, error };
    }

    this.currentUserSubject.next(data);
    this.currentUserSignal.set(data);
    return { user: data, error: null };
  }

  async logout(): Promise<void> {
    await this.authProvider.signOut();
    this.lastFetchedProfileId = null;
    this.currentUserSubject.next(null);
    this.currentUserSignal.set(null);
  }

  async getSession() {
    return this.authProvider.getSession();
  }

  async getSessionToken(): Promise<string> {
    const { data } = await this.authProvider.getSession();
    return data.session?.access_token || '';
  }

  async getHeaders(): Promise<HeadersInit> {
    const token = await this.getSessionToken();
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  async verifyOtp(email: string, token: string): Promise<AuthResponse> {
    try {
      const { user, session, error } = await this.authProvider.verifyOtp({
        email,
        token: token.trim(),
        type: 'signup',
      });

      if (error) {
        return { user: null, error: this.mapError(error) };
      }

      if (user && session?.access_token) {
        const baseProfile = this.mapUserToProfile(user, session.access_token);
        this.lastFetchedProfileId = user.id;
        this.currentUserSubject.next(baseProfile);
        this.currentUserSignal.set(baseProfile);
        this.authInitialized.set(true);
        this.authInitializedSubject.next(true);

        const { user: dbProfile, error: profileErr } = await this.getUserProfile(user.id);
        if (dbProfile && !profileErr && this.lastFetchedProfileId === user.id) {
          const merged: Profile = {
            ...baseProfile,
            ...dbProfile,
            role: String(dbProfile.role || baseProfile.role || 'CLIENTE').toUpperCase(),
          };
          this.currentUserSubject.next(merged);
          this.currentUserSignal.set(merged);
          return { user: merged, error: null };
        }

        return { user: baseProfile, error: null };
      }

      if (user) {
        return {
          user: null,
          error: {
            code: 'auth/no-session',
            message: 'No se pudo iniciar la sesión tras verificar el código. Intentá iniciar sesión.',
          },
        };
      }

      return {
        user: null,
        error: { code: 'auth/unexpected', message: 'No se pudo obtener el usuario.' },
      };
    } catch (err) {
      return {
        user: null,
        error: {
          code: 'auth/unexpected',
          message: 'Error al verificar el código.',
          originalError: err,
        },
      };
    }
  }

  async resendOtp(email: string): Promise<{ error: AppError | null }> {
    try {
      const { error } = await this.authProvider.resendOtp({
        email,
        type: 'signup',
      });

      if (error) {
        return { error: this.mapError(error) };
      }

      return { error: null };
    } catch (err) {
      return {
        error: {
          code: 'auth/unexpected',
          message: 'Ocurrió un error inesperado al reenviar el código.',
          originalError: err,
        },
      };
    }
  }

  async listSavedCards(): Promise<{ data: UserCard[] | null; error: AppError | null }> {
    const token = await this.getSessionToken();
    return await apiFetch<UserCard[]>('/profiles/cards', {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener tus tarjetas guardadas.',
    });
  }

  async addSavedCard(cardToken: string): Promise<{ data: UserCard | null; error: AppError | null }> {
    const token = await this.getSessionToken();
    return await apiFetch<UserCard>('/profiles/cards', {
      method: 'POST',
      token,
      body: { token: cardToken },
      defaultErrorMessage: 'Error al guardar la tarjeta.',
    });
  }

  async deleteSavedCard(cardId: string): Promise<{ success: boolean; error: AppError | null }> {
    const token = await this.getSessionToken();
    const { error } = await apiFetch(`/profiles/cards/${cardId}`, {
      method: 'DELETE',
      token,
      defaultErrorMessage: 'Error al eliminar la tarjeta.',
    });
    return { success: !error, error };
  }

  async requestAccountDeletion(reason: string): Promise<{ success: boolean; error: AppError | null }> {
    const token = await this.getSessionToken();
    if (!token) {
      return {
        success: false,
        error: {
          code: 'auth/no-session',
          message: 'Debe iniciar sesión para solicitar la eliminación de su cuenta.',
        },
      };
    }

    const { error } = await apiFetch('/profiles/me/delete-account', {
      method: 'POST',
      token,
      body: { reason },
      defaultErrorMessage: 'Ocurrió un error al procesar su solicitud.',
    });
    return { success: !error, error };
  }
}
