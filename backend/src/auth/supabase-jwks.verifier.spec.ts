import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import * as jwt from 'jsonwebtoken';
import { SupabaseJwksVerifier } from './supabase-jwks.verifier';

const getMockConfig = (values: Record<string, string | undefined>) =>
  ({
    get: jest.fn((key: string) => values[key]),
  }) as unknown as ConfigService;

describe('SupabaseJwksVerifier', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const jwk = {
    ...(publicKey.export({ format: 'jwk' }) as Record<string, string>),
    kid: 'test-es256-kid',
    alg: 'ES256',
    use: 'sig',
  };

  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/auth/v1/.well-known/jwks.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  const signEs256 = (
    payload: Record<string, any>,
    options: jwt.SignOptions = {},
  ) =>
    jwt.sign(payload, privateKey, {
      algorithm: 'ES256',
      keyid: 'test-es256-kid',
      issuer: `${baseUrl}/auth/v1`,
      audience: 'authenticated',
      expiresIn: '10m',
      ...options,
    });

  it('throws when SUPABASE_URL is missing', () => {
    expect(() => new SupabaseJwksVerifier(getMockConfig({}))).toThrow(
      /SUPABASE_URL is missing/,
    );
  });

  it('verifies a valid ES256 token via local JWKS and normalizes app_metadata.role', async () => {
    const verifier = new SupabaseJwksVerifier(
      getMockConfig({ SUPABASE_URL: `${baseUrl}/` }),
    );
    const token = signEs256({
      sub: 'user-123',
      email: 'admin@redeco.test',
      app_metadata: { role: ' admin ' },
    });

    const verified = await verifier.verify(token);
    expect(verified.sub).toBe('user-123');
    expect(verified.email).toBe('admin@redeco.test');
    expect(verified.role).toBe('ADMIN');
  });

  it('ignores user_metadata.role when app_metadata.role is missing', async () => {
    const verifier = new SupabaseJwksVerifier(
      getMockConfig({ SUPABASE_URL: baseUrl }),
    );
    const token = signEs256({
      sub: 'user-456',
      user_metadata: { role: 'ADMIN' },
    });

    const verified = await verifier.verify(token);
    expect(verified.role).toBe('');
    expect(verified.email).toBeUndefined();
  });

  it('rejects malformed tokens, missing kid, and unsupported algorithms', async () => {
    const verifier = new SupabaseJwksVerifier(
      getMockConfig({ SUPABASE_URL: baseUrl }),
    );
    await expect(verifier.verify('not-a-jwt')).rejects.toThrow(UnauthorizedException);

    const noKidToken = jwt.sign(
      { sub: 'u1', iss: `${baseUrl}/auth/v1`, aud: 'authenticated' },
      privateKey,
      { algorithm: 'ES256', expiresIn: '10m' },
    );
    await expect(verifier.verify(noKidToken)).rejects.toThrow(/Missing key identifier/);

    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const nonePayload = Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64url');
    await expect(verifier.verify(`${noneHeader}.${nonePayload}.`)).rejects.toThrow(
      /Unsupported token algorithm/,
    );
  });

  it('verifies HS256 when secret is configured and rejects when omitted', async () => {
    const verifierWithoutSecret = new SupabaseJwksVerifier(
      getMockConfig({ SUPABASE_URL: baseUrl }),
    );
    const rawSecret = crypto.randomBytes(32);
    const hsToken = jwt.sign(
      {
        sub: 'hs-user',
        app_metadata: { role: 'cliente' },
      },
      rawSecret,
      {
        algorithm: 'HS256',
        issuer: `${baseUrl}/auth/v1`,
        audience: 'authenticated',
        expiresIn: '5m',
      },
    );

    await expect(verifierWithoutSecret.verify(hsToken)).rejects.toThrow(
      /HS256 secret is not configured/,
    );

    const verifierWithSecret = new SupabaseJwksVerifier(
      getMockConfig({
        SUPABASE_URL: baseUrl,
        SUPABASE_JWT_SECRET: rawSecret.toString('base64'),
      }),
    );
    const verified = await verifierWithSecret.verify(hsToken);
    expect(verified.sub).toBe('hs-user');
    expect(verified.role).toBe('CLIENTE');
  });

  it('rejects tokens missing exp claim and respects empty issuer/audience overrides', async () => {
    const verifier = new SupabaseJwksVerifier(
      getMockConfig({
        SUPABASE_URL: baseUrl,
        JWT_ISSUER: '',
        JWT_AUDIENCE: '',
      }),
    );
    const noExpToken = jwt.sign({ sub: 'u-no-exp' }, privateKey, {
      algorithm: 'ES256',
      keyid: 'test-es256-kid',
    });

    await expect(verifier.verify(noExpToken)).rejects.toThrow(
      /missing expiration claim/,
    );
  });

  it('rejects expired ES256 tokens', async () => {
    const verifier = new SupabaseJwksVerifier(
      getMockConfig({ SUPABASE_URL: baseUrl }),
    );
    const pastExp = Math.floor(Date.now() / 1000) - 60;
    const expiredToken = jwt.sign(
      {
        sub: 'u-exp',
        exp: pastExp,
        iss: `${baseUrl}/auth/v1`,
        aud: 'authenticated',
      },
      privateKey,
      { algorithm: 'ES256', keyid: 'test-es256-kid' },
    );

    await expect(verifier.verify(expiredToken)).rejects.toThrow();
  });
});
