import {
  AuthProvider,
  AuthProviderResult,
  AuthSession,
  AuthStateChangeEvent,
  AuthUser,
} from '../app/core/ports/auth-provider.port';
import { MockRole, PROFILES } from './fixtures';

/**
 * Rol simulado. Se elige con `?mockRole=` en la primera URL y se recuerda en sessionStorage:
 *  - admin | nodo | cliente: sesión iniciada con ese rol.
 *  - nonode: cliente sin nodo asignado (flujo de selección de nodo).
 *  - guest: sin sesión (login, registro y pantallas públicas).
 */
export type MockRoleParam = 'admin' | 'nodo' | 'cliente' | 'nonode' | 'guest';

const STORAGE_KEY = 'redeco:mock-role';
const VALID: MockRoleParam[] = ['admin', 'nodo', 'cliente', 'nonode', 'guest'];

let currentRole: MockRoleParam = 'cliente';

export function resolveMockRole(): MockRoleParam {
  const fromUrl = new URLSearchParams(window.location.search).get('mockRole') as MockRoleParam | null;
  const stored = window.sessionStorage.getItem(STORAGE_KEY) as MockRoleParam | null;
  const role = [fromUrl, stored].find((r): r is MockRoleParam => !!r && VALID.includes(r)) ?? 'cliente';
  window.sessionStorage.setItem(STORAGE_KEY, role);
  currentRole = role;
  return role;
}

export function getMockRole(): MockRoleParam {
  return currentRole;
}

export function mockProfileRole(role: MockRoleParam = currentRole): MockRole | null {
  switch (role) {
    case 'admin':
      return 'ADMIN';
    case 'nodo':
      return 'NODO';
    case 'cliente':
    case 'nonode':
      return 'CLIENTE';
    default:
      return null;
  }
}

const base64Url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function buildSession(role: MockRoleParam): AuthSession | null {
  const profileRole = mockProfileRole(role);
  if (!profileRole) return null;
  const profile = PROFILES[profileRole];
  const defaultNodeId = role === 'nonode' ? undefined : profile.default_node_id;
  const user: AuthUser = {
    id: profile.id,
    email: profile.email,
    app_metadata: { role: profileRole },
    user_metadata: {
      first_name: profile.first_name,
      last_name: profile.last_name,
      default_node_id: defaultNodeId,
    },
  };
  const token = `${base64Url({ alg: 'none' })}.${base64Url({ sub: profile.id, app_metadata: { role: profileRole } })}.mock`;
  return { access_token: token, user };
}

export class MockAuthProvider implements AuthProvider {
  private listeners = new Set<(event: AuthStateChangeEvent, session: AuthSession | null) => void>();

  onAuthStateChange(callback: (event: AuthStateChangeEvent, session: AuthSession | null) => void) {
    this.listeners.add(callback);
    setTimeout(() => callback('INITIAL_SESSION', buildSession(currentRole)), 0);
    return { unsubscribe: () => this.listeners.delete(callback) };
  }

  private emit(event: AuthStateChangeEvent, session: AuthSession | null) {
    this.listeners.forEach((listener) => listener(event, session));
  }

  async signUp(params: { email: string }): Promise<AuthProviderResult> {
    return {
      user: { id: 'mock-new-user', email: params.email, identities: [{}] },
      session: null,
      error: null,
    };
  }

  async signInWithPassword(params: { email: string }): Promise<AuthProviderResult> {
    const email = params.email.toLowerCase();
    currentRole = email.includes('admin') ? 'admin' : email.includes('nodo') ? 'nodo' : 'cliente';
    window.sessionStorage.setItem(STORAGE_KEY, currentRole);
    const session = buildSession(currentRole);
    this.emit('SIGNED_IN', session);
    return { user: session?.user ?? null, session, error: null };
  }

  async verifyOtp(params: { email: string }): Promise<AuthProviderResult> {
    currentRole = 'cliente';
    window.sessionStorage.setItem(STORAGE_KEY, currentRole);
    const session = buildSession(currentRole);
    return { user: session?.user ?? { id: 'mock-new-user', email: params.email }, session, error: null };
  }

  async resendOtp(): Promise<{ error: null }> {
    return { error: null };
  }

  async signOut(): Promise<void> {
    currentRole = 'guest';
    window.sessionStorage.setItem(STORAGE_KEY, currentRole);
    this.emit('SIGNED_OUT', null);
  }

  async getSession(): Promise<{ data: { session: AuthSession | null } }> {
    return { data: { session: buildSession(currentRole) } };
  }
}
