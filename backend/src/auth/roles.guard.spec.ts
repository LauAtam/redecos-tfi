import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import { RolesGuard } from './roles.guard';
import { StandardJwtVerifier } from './standard-jwt.verifier';

describe('RolesGuard & StandardJwtVerifier', () => {
  const createMockContext = (authHeader?: string): ExecutionContext => {
    const request: any = {
      headers: authHeader ? { authorization: authHeader } : {},
    };

    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;
  };

  describe('RolesGuard', () => {
    let reflector: Reflector;
    let mockConfigService: ConfigService;
    let mockVerifier: { verify: jest.Mock };
    let guard: RolesGuard;

    beforeEach(() => {
      reflector = new Reflector();
      mockConfigService = { get: jest.fn() } as unknown as ConfigService;
      mockVerifier = { verify: jest.fn() };
      guard = new RolesGuard(reflector, mockConfigService, mockVerifier);
    });

    it('should fail-closed with ForbiddenException when route has no @Roles metadata', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(undefined);
      const ctx = createMockContext('Bearer valid-token');

      await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
      expect(mockVerifier.verify).not.toHaveBeenCalled();
    });

    it('should throw UnauthorizedException when Authorization header is missing', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(['ADMIN']);
      const ctx = createMockContext();

      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });

    it('should throw ForbiddenException when verified role is not in allowed roles', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(['ADMIN']);
      mockVerifier.verify.mockResolvedValueOnce({
        sub: 'user-1',
        email: 'client@example.com',
        role: 'CLIENTE',
      });
      const ctx = createMockContext('Bearer client-token');

      await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    });

    it('should throw UnauthorizedException when token verification fails', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(['CLIENTE']);
      mockVerifier.verify.mockRejectedValueOnce(new Error('invalid signature'));
      const ctx = createMockContext('Bearer bad-token');

      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });

    it('should populate request.user and allow access when role matches', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(['ADMIN', 'NODO']);
      mockVerifier.verify.mockResolvedValueOnce({
        sub: 'user-2',
        email: 'nodo@example.com',
        role: 'NODO',
      });
      const ctx = createMockContext('Bearer good-token');

      const allowed = await guard.canActivate(ctx);
      expect(allowed).toBe(true);
      const req = ctx.switchToHttp().getRequest<any>();
      expect(req.user).toEqual({
        id: 'user-2',
        email: 'nodo@example.com',
        role: 'NODO',
      });
    });
  });

  describe('StandardJwtVerifier', () => {
    it('should verify a valid HS256 JWT and extract normalized role', async () => {
      const config = {
        get: jest.fn((key: string) => {
          if (key === 'JWT_SECRET') return 'super-secret-hs256-key';
          return undefined;
        }),
      } as unknown as ConfigService;

      const verifier = new StandardJwtVerifier(config);
      const token = jwt.sign(
        { sub: 'u-123', email: 'a@b.com', app_metadata: { role: ' admin ' } },
        'super-secret-hs256-key',
        { algorithm: 'HS256', expiresIn: '1h' },
      );

      const verified = await verifier.verify(token);
      expect(verified).toEqual(
        expect.objectContaining({
          sub: 'u-123',
          email: 'a@b.com',
          role: 'ADMIN',
        }),
      );
    });

    it('should reject expired HS256 JWT', async () => {
      const config = {
        get: jest.fn((key: string) => (key === 'JWT_SECRET' ? 'secret-key' : undefined)),
      } as unknown as ConfigService;

      const verifier = new StandardJwtVerifier(config);
      const expiredToken = jwt.sign(
        { sub: 'u-123', role: 'CLIENTE', exp: Math.floor(Date.now() / 1000) - 60 },
        'secret-key',
        { algorithm: 'HS256' },
      );

      await expect(verifier.verify(expiredToken)).rejects.toThrow(/expired/i);
    });
  });
});
