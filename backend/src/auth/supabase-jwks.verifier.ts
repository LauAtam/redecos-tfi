import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';
import { AuthTokenVerifier, VerifiedTokenPayload } from './auth-token-verifier.interface';

@Injectable()
export class SupabaseJwksVerifier implements AuthTokenVerifier {
  private readonly jwksClientInstance?: jwksClient.JwksClient;
  private readonly expectedIssuer?: string;
  private readonly expectedAudience?: string;

  constructor(private readonly configService: ConfigService) {
    const supabaseUrl = this.configService.get<string>('SUPABASE_URL');
    if (!supabaseUrl) {
      throw new Error('SUPABASE_URL is missing in environment configuration');
    }

    const normalizedUrl = supabaseUrl.replace(/\/+$/, '');
    this.jwksClientInstance = jwksClient({
      jwksUri: `${normalizedUrl}/auth/v1/.well-known/jwks.json`,
      cache: true,
      rateLimit: true,
      jwksRequestsPerMinute: 10,
    });

    const configuredIssuer = this.configService.get<string>('JWT_ISSUER');
    this.expectedIssuer =
      configuredIssuer !== undefined
        ? configuredIssuer || undefined
        : `${normalizedUrl}/auth/v1`;

    const configuredAudience = this.configService.get<string>('JWT_AUDIENCE');
    this.expectedAudience =
      configuredAudience !== undefined
        ? configuredAudience || undefined
        : 'authenticated';
  }

  async verify(token: string): Promise<VerifiedTokenPayload> {
    const decodedToken = jwt.decode(token, { complete: true }) as
      | { header?: { alg?: string; kid?: string } }
      | null;

    if (!decodedToken?.header?.alg) {
      throw new UnauthorizedException('Invalid token format');
    }

    const { alg, kid } = decodedToken.header;
    const verifyOptions: jwt.VerifyOptions = {
      ...(this.expectedIssuer ? { issuer: this.expectedIssuer } : {}),
      ...(this.expectedAudience ? { audience: this.expectedAudience } : {}),
    };

    let payload: jwt.JwtPayload;

    if (alg === 'ES256') {
      if (!kid || !this.jwksClientInstance) {
        throw new UnauthorizedException('Missing key identifier for ES256 token');
      }
      const key = await this.jwksClientInstance.getSigningKey(kid);
      const signingKey = key.getPublicKey();
      payload = jwt.verify(token, signingKey, {
        ...verifyOptions,
        algorithms: ['ES256'],
      }) as jwt.JwtPayload;
    } else if (alg === 'HS256') {
      const secret = this.configService.get<string>('SUPABASE_JWT_SECRET');
      if (!secret) {
        throw new UnauthorizedException('HS256 secret is not configured');
      }
      const decodedSecret = Buffer.from(secret, 'base64');
      payload = jwt.verify(token, decodedSecret, {
        ...verifyOptions,
        algorithms: ['HS256'],
      }) as jwt.JwtPayload;
    } else {
      throw new UnauthorizedException('Unsupported token algorithm');
    }

    if (typeof payload.exp !== 'number') {
      throw new UnauthorizedException('Token missing expiration claim');
    }

    const currentTime = Math.floor(Date.now() / 1000);
    if (payload.exp <= currentTime) {
      throw new UnauthorizedException('Token has expired');
    }

    const rawRole = payload.app_metadata?.role;
    const role = typeof rawRole === 'string' ? rawRole.trim().toUpperCase() : '';

    return {
      sub: String(payload.sub || ''),
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role,
      raw: payload,
    };
  }
}
