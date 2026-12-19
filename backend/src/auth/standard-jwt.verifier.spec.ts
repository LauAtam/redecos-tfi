import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import * as jwt from 'jsonwebtoken';
import { StandardJwtVerifier } from './standard-jwt.verifier';

const getMockConfig = (values: Record<string, string | undefined>) =>
  ({
    get: jest.fn((key: string) => values[key]),
  }) as unknown as ConfigService;

describe('StandardJwtVerifier', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const jwk = {
    ...(publicKey.export({ format: 'jwk' }) as Record<string, string>),
    kid: 'std-es256-kid',
    alg: 'ES256',
    use: 'sig',
  };

  let server: http.Server;
  let jwksUri: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/jwks.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    jwksUri = `http://127.0.0.1:${address.port}/jwks.json`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  it('throws when neither JWT_JWKS_URI nor JWT_SECRET is configured', () => {
    expect(() => new StandardJwtVerifier(getMockConfig({}))).toThrow(
      /requires JWT_JWKS_URI or JWT_SECRET/,
    );
  });

  it('verifies ES256 tokens using JWKS and extracts app_metadata.role fallback', async () => {
    const verifier = new StandardJwtVerifier(
      getMockConfig({
        JWT_JWKS_URI: jwksUri,
        JWT_ISSUER: 'https://issuer.redeco.test',
        JWT_AUDIENCE: 'redeco-api',
      }),
    );

    const token = jwt.sign(
      { sub: 'u-jwks', email: 'nodo@redeco.test', app_metadata: { role: 'nodo' } },
      privateKey,
      {
        algorithm: 'ES256',
        keyid: 'std-es256-kid',
        issuer: 'https://issuer.redeco.test',
        audience: 'redeco-api',
        expiresIn: '10m',
      },
    );

    const verified = await verifier.verify(token);
    expect(verified.sub).toBe('u-jwks');
    expect(verified.email).toBe('nodo@redeco.test');
    expect(verified.role).toBe('NODO');
  });

  it('rejects JWKS token without kid and rejects unsupported algorithm', async () => {
    const verifier = new StandardJwtVerifier(getMockConfig({ JWT_JWKS_URI: jwksUri }));

    const missingKid = jwt.sign({ sub: 'u1' }, privateKey, {
      algorithm: 'ES256',
      expiresIn: '5m',
    });
    await expect(verifier.verify(missingKid)).rejects.toThrow(/Missing key identifier/);

    await expect(verifier.verify('invalid-token')).rejects.toThrow(UnauthorizedException);

    const hsToken = jwt.sign({ sub: 'u1' }, 'some-secret', {
      algorithm: 'HS256',
      expiresIn: '5m',
    });
    await expect(verifier.verify(hsToken)).rejects.toThrow(
      /Unsupported token verification algorithm/,
    );
  });

  it('verifies HS256 tokens with JWT_SECRET and enforces exp claim', async () => {
    const secret = crypto.randomBytes(24).toString('hex');
    const verifier = new StandardJwtVerifier(getMockConfig({ JWT_SECRET: secret }));

    const validToken = jwt.sign({ sub: 'hs-1', role: 'admin' }, secret, {
      algorithm: 'HS256',
      expiresIn: '10m',
    });
    const verified = await verifier.verify(validToken);
    expect(verified.sub).toBe('hs-1');
    expect(verified.role).toBe('ADMIN');

    const noExp = jwt.sign({ sub: 'hs-2', role: 'cliente' }, secret, {
      algorithm: 'HS256',
    });
    await expect(verifier.verify(noExp)).rejects.toThrow(/missing expiration claim/);

    const expired = jwt.sign(
      { sub: 'hs-3', exp: Math.floor(Date.now() / 1000) - 10 },
      secret,
      { algorithm: 'HS256' },
    );
    await expect(verifier.verify(expired)).rejects.toThrow();
  });
});
