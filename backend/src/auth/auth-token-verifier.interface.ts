export const AUTH_TOKEN_VERIFIER = Symbol('AUTH_TOKEN_VERIFIER');

export interface VerifiedTokenPayload {
  sub: string;
  email?: string;
  role: string;
  raw?: Record<string, any>;
}

export interface AuthTokenVerifier {
  verify(token: string): Promise<VerifiedTokenPayload>;
}
