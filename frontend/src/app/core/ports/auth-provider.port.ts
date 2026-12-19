import { InjectionToken } from '@angular/core';

export type AuthStateChangeEvent =
  | 'INITIAL_SESSION'
  | 'SIGNED_IN'
  | 'SIGNED_OUT'
  | 'TOKEN_REFRESHED'
  | 'USER_UPDATED'
  | string;

export interface AuthUser {
  id: string;
  email?: string;
  identities?: unknown[];
  app_metadata?: Record<string, any>;
  user_metadata?: Record<string, any>;
}

export interface AuthSession {
  access_token: string;
  user: AuthUser;
}

export interface AuthProviderError {
  status?: number;
  code?: string;
  message: string;
}

export interface AuthProviderResult {
  user: AuthUser | null;
  session: AuthSession | null;
  error: AuthProviderError | null;
}

export interface AuthProvider {
  onAuthStateChange(
    callback: (event: AuthStateChangeEvent, session: AuthSession | null) => void,
  ): { unsubscribe: () => void };

  signUp(params: {
    email: string;
    password: string;
    data?: Record<string, any>;
  }): Promise<AuthProviderResult>;

  signInWithPassword(params: {
    email: string;
    password: string;
  }): Promise<AuthProviderResult>;

  verifyOtp(params: {
    email: string;
    token: string;
    type: 'signup' | 'recovery' | 'email';
  }): Promise<AuthProviderResult>;

  resendOtp(params: {
    email: string;
    type: 'signup';
  }): Promise<{ error: AuthProviderError | null }>;

  signOut(): Promise<void>;

  getSession(): Promise<{ data: { session: AuthSession | null } }>;
}

export const AUTH_PROVIDER = new InjectionToken<AuthProvider>('AUTH_PROVIDER');
