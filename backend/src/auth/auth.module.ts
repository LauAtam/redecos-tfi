import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AUTH_TOKEN_VERIFIER } from './auth-token-verifier.interface';
import { SupabaseJwksVerifier } from './supabase-jwks.verifier';
import { StandardJwtVerifier } from './standard-jwt.verifier';

@Global()
@Module({
  providers: [
    {
      provide: AUTH_TOKEN_VERIFIER,
      useFactory: (configService: ConfigService) => {
        const provider = (configService.get<string>('AUTH_PROVIDER') || 'supabase').toLowerCase();
        if (provider === 'jwt') {
          return new StandardJwtVerifier(configService);
        }
        return new SupabaseJwksVerifier(configService);
      },
      inject: [ConfigService],
    },
  ],
  exports: [AUTH_TOKEN_VERIFIER],
})
export class AuthModule {}
