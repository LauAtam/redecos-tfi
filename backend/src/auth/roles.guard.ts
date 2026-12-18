import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AUTH_TOKEN_VERIFIER } from './auth-token-verifier.interface';
import type { AuthTokenVerifier } from './auth-token-verifier.interface';
import { SupabaseJwksVerifier } from './supabase-jwks.verifier';

@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);
  private readonly verifier: AuthTokenVerifier;

  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
    @Optional()
    @Inject(AUTH_TOKEN_VERIFIER)
    tokenVerifier?: AuthTokenVerifier,
  ) {
    this.verifier = tokenVerifier ?? new SupabaseJwksVerifier(this.configService);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>('roles', [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      throw new ForbiddenException('Route is missing required role metadata');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractTokenFromHeader(request);
    if (!token) {
      throw new UnauthorizedException('No token provided');
    }

    try {
      const verified = await this.verifier.verify(token);

      if (!verified.sub || !verified.role || !requiredRoles.includes(verified.role)) {
        throw new ForbiddenException('Invalid role permissions');
      }

      (request as any).user = {
        id: verified.sub,
        email: verified.email,
        role: verified.role,
      };

      return true;
    } catch (err: any) {
      if (err instanceof ForbiddenException || err instanceof UnauthorizedException) {
        throw err;
      }
      this.logger.warn(`JWT verification rejected: ${err?.message || 'unknown error'}`);
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
