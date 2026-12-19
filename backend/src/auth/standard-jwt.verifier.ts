import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';
import { AuthTokenVerifier, VerifiedTokenPayload } from './auth-token-verifier.interface';

@Injectable()
export class StandardJwtVerifier implements AuthTokenVerifier {
  private readonly jwksClientInstance?: jwksClient.JwksClient;
  private readonly secret?: string;
  private readonly expectedIssuer?: string;
  private readonly expectedAudience?: string;

  constructor(private readonly configService: ConfigService) {
    const jwksUri = this.configService.get<string>('JWT_JWKS_URI');
    this.secret = this.configService.get<string>('JWT_SECRET');

    if (!jwksUri && !this.secret) {
      throw new Error('StandardJwtVerifier requires JWT_JWKS_URI or JWT_SECRET');
    }

    if (jwksUri) {
      this.jwksClientInstance = jwksClient({
        jwksUri,
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 10,
      });
    }

    this.expectedIssuer = this.configService.get<string>('JWT_ISSUER') || undefined;
    this.expectedAudience = this.configService.get<string>('JWT_AUDIENCE') || undefined;
  }

  async verify(token: string): Promise<VerifiedTokenPayload> {
    const decoded = jwt.decode(token, { complete: true }) as
      | { header?: { alg?: string; kid?: string } }
      | null;

    if (!decoded?.header?.alg) {
      throw new UnauthorizedException('Invalid token format');
    }

    const { alg, kid } = decoded.header;
    const verifyOptions: jwt.VerifyOptions = {
      ...(this.expectedIssuer ? { issuer: this.expectedIssuer } : {}),
      ...(this.expectedAudience ? { audience: this.expectedAudience } : {}),
    };

    let payload: jwt.JwtPayload;

    if (this.jwksClientInstance && (alg === 'RS256' || alg === 'ES256')) {
      if (!kid) {
        throw new UnauthorizedException('Missing key identifier');
      }
      const key = await this.jwksClientInstance.getSigningKey(kid);
      payload = jwt.verify(token, key.getPublicKey(), {
        ...verifyOptions,
        algorithms: [alg],
      }) as jwt.JwtPayload;
    } else if (this.secret && alg === 'HS256') {
      payload = jwt.verify(token, this.secret, {
        ...verifyOptions,
        algorithms: ['HS256'],
      }) as jwt.JwtPayload;
    } else {
      throw new UnauthorizedException('Unsupported token verification algorithm');
    }

    if (typeof payload.exp !== 'number') {
      throw new UnauthorizedException('Token missing expiration claim');
    }

    const currentTime = Math.floor(Date.now() / 1000);
    if (payload.exp <= currentTime) {
      throw new UnauthorizedException('Token has expired');
    }

    const rawRole = payload.role ?? payload.app_metadata?.role;
    const role = typeof rawRole === 'string' ? rawRole.trim().toUpperCase() : '';

    return {
      sub: String(payload.sub || ''),
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role,
      raw: payload,
    };
  }
}
