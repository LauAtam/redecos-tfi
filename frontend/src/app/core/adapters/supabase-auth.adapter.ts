import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import {
  AuthProvider,
  AuthProviderError,
  AuthProviderResult,
  AuthSession,
  AuthStateChangeEvent,
} from '../ports/auth-provider.port';

@Injectable()
export class SupabaseAuthAdapter implements AuthProvider {
  private readonly supabase: SupabaseClient;

  constructor() {
    this.supabase = createClient(environment.supabaseUrl, environment.supabaseKey, {
      auth: {
        // Evita bloqueos del Navigator LockManager al recargar pestañas en SPA
        lock: async (_name, _acquireTimeout, fn) => await fn(),
      },
    });
  }

  onAuthStateChange(
    callback: (event: AuthStateChangeEvent, session: AuthSession | null) => void,
  ): { unsubscribe: () => void } {
    const { data } = this.supabase.auth.onAuthStateChange((event, session) => {
      callback(event, session as AuthSession | null);
    });
    return { unsubscribe: () => data.subscription.unsubscribe() };
  }

  async signUp(params: {
    email: string;
    password: string;
    data?: Record<string, any>;
  }): Promise<AuthProviderResult> {
    const { data, error } = await this.supabase.auth.signUp({
      email: params.email,
      password: params.password,
      options: params.data ? { data: params.data } : undefined,
    });

    return {
      user: (data?.user as AuthProviderResult['user']) ?? null,
      session: (data?.session as AuthSession | null) ?? null,
      error: error
        ? { status: (error as any).status, code: error.code, message: error.message }
        : null,
    };
  }

  async signInWithPassword(params: {
    email: string;
    password: string;
  }): Promise<AuthProviderResult> {
    const { data, error } = await this.supabase.auth.signInWithPassword({
      email: params.email,
      password: params.password,
    });

    return {
      user: (data?.user as AuthProviderResult['user']) ?? null,
      session: (data?.session as AuthSession | null) ?? null,
      error: error
        ? { status: (error as any).status, code: error.code, message: error.message }
        : null,
    };
  }

  async verifyOtp(params: {
    email: string;
    token: string;
    type: 'signup' | 'recovery' | 'email';
  }): Promise<AuthProviderResult> {
    const { data, error } = await this.supabase.auth.verifyOtp({
      email: params.email,
      token: params.token,
      type: params.type,
    });

    return {
      user: (data?.user as AuthProviderResult['user']) ?? null,
      session: (data?.session as AuthSession | null) ?? null,
      error: error
        ? { status: (error as any).status, code: error.code, message: error.message }
        : null,
    };
  }

  async resendOtp(params: {
    email: string;
    type: 'signup';
  }): Promise<{ error: AuthProviderError | null }> {
    const { error } = await this.supabase.auth.resend({
      type: params.type,
      email: params.email,
    });

    return {
      error: error
        ? { status: (error as any).status, code: error.code, message: error.message }
        : null,
    };
  }

  async signOut(): Promise<void> {
    await this.supabase.auth.signOut();
  }

  async getSession(): Promise<{ data: { session: AuthSession | null } }> {
    const { data } = await this.supabase.auth.getSession();
    return { data: { session: (data?.session as AuthSession | null) ?? null } };
  }
}
