import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../app.bootstrap';
import { PrismaService } from '../prisma/prisma.service';
import { BuyGroupsCronService } from '../buy-groups/buy-groups-cron.service';

const getMockPrisma = () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  productos: {
    count: jest.fn().mockResolvedValue(5),
    findMany: jest.fn().mockResolvedValue([]),
  },
  nodos: {
    count: jest.fn().mockResolvedValue(2),
    findMany: jest.fn().mockResolvedValue([]),
  },
  group_orders: {
    findMany: jest.fn().mockResolvedValue([]),
  },
  buy_groups: {
    findMany: jest.fn().mockResolvedValue([]),
  },
});

describe('HTTP Security & JWKS Integration', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const jwk = {
    ...(publicKey.export({ format: 'jwk' }) as Record<string, string>),
    kid: 'it-es256-kid',
    alg: 'ES256',
    use: 'sig',
  };

  let jwksServer: http.Server;
  let jwksBaseUrl: string;
  let app: INestApplication;
  let mockPrisma: ReturnType<typeof getMockPrisma>;
  let mockCronService: { handleExpiration: jest.Mock };
  const originalEnv = { ...process.env };

  const signEs256 = (
    role: string,
    overrides: Record<string, any> = {},
    signOptions: jwt.SignOptions = {},
  ) => {
    const options: jwt.SignOptions = {
      algorithm: 'ES256',
      keyid: 'it-es256-kid',
      issuer: `${jwksBaseUrl}/auth/v1`,
      audience: 'authenticated',
      ...(overrides.exp === undefined ? { expiresIn: '10m' } : {}),
      ...signOptions,
    };
    return jwt.sign(
      {
        sub: `${role.toLowerCase()}-user-1`,
        email: `${role.toLowerCase()}@redeco.test`,
        app_metadata: { role },
        ...overrides,
      },
      privateKey,
      options,
    );
  };

  beforeAll(async () => {
    jwksServer = http.createServer((req, res) => {
      if (req.url === '/auth/v1/.well-known/jwks.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
    const address = jwksServer.address() as { port: number };
    jwksBaseUrl = `http://127.0.0.1:${address.port}`;

    process.env.NODE_ENV = 'production';
    process.env.ENABLE_SWAGGER = 'false';
    process.env.ALLOWED_ORIGINS = 'https://app.redeco.test';
    process.env.AUTH_PROVIDER = 'supabase';
    process.env.SUPABASE_URL = jwksBaseUrl;
    process.env.SUPABASE_JWT_SECRET = '';
    process.env.CRON_SECRET = 'it-cron-secret';
    process.env.OTP_HASH_SECRET = 'it-otp-secret';
    process.env.MERCADO_PAGO_ACCESS_TOKEN = 'it-prod-token-placeholder';
    process.env.BYPASS_PAYMENTS = 'false';
    process.env.MAIL_HOST = 'smtp.test.local';

    mockPrisma = getMockPrisma();
    mockCronService = { handleExpiration: jest.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .overrideProvider(BuyGroupsCronService)
      .useValue(mockCronService)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve, reject) =>
      jwksServer.close((err) => (err ? reject(err) : resolve())),
    );
    process.env = originalEnv;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
  });

  it('serves /health (200) and /health/ready (200 and 503)', async () => {
    const server = app.getHttpServer();

    await request(server).get('/health').expect(200).expect((res) => {
      expect(res.body.status).toBe('ok');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    await request(server).get('/health/ready').expect(200).expect((res) => {
      expect(res.body.database).toBe('connected');
    });

    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('DB down'));
    await request(server).get('/health/ready').expect(503).expect((res) => {
      expect(res.body.database).toBe('unreachable');
    });
  });

  it('disables Swagger /api/docs in production', async () => {
    await request(app.getHttpServer()).get('/api/docs').expect(404);
  });

  it('accepts valid ES256 JWTs for ADMIN/NODO/CLIENTE and enforces RBAC', async () => {
    const server = app.getHttpServer();
    const adminToken = signEs256('ADMIN');
    const nodoToken = signEs256('NODO');
    const clienteToken = signEs256('CLIENTE');

    await request(server)
      .get('/admin/dashboard-stats')
      .set('Authorization', `Bearer ${clienteToken}`)
      .expect(403);

    await request(server)
      .get('/admin/dashboard-stats')
      .set('Authorization', `Bearer ${nodoToken}`)
      .expect(403);

    await request(server)
      .get('/admin/dashboard-stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.totalProductos).toBe(5);
        expect(res.body.totalNodos).toBe(2);
      });
  });

  it('rejects forged HS256, expired, and tampered JWTs with 401', async () => {
    const server = app.getHttpServer();

    const forgedHs256 = jwt.sign(
      { sub: 'attacker', app_metadata: { role: 'ADMIN' } },
      crypto.randomBytes(32),
      {
        algorithm: 'HS256',
        issuer: `${jwksBaseUrl}/auth/v1`,
        audience: 'authenticated',
        expiresIn: '10m',
      },
    );
    await request(server)
      .get('/admin/dashboard-stats')
      .set('Authorization', `Bearer ${forgedHs256}`)
      .expect(401);

    const expired = signEs256('ADMIN', { exp: Math.floor(Date.now() / 1000) - 120 });
    await request(server)
      .get('/admin/dashboard-stats')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);

    const valid = signEs256('ADMIN');
    const tampered = `${valid.slice(0, -4)}XXXX`;
    await request(server)
      .get('/admin/dashboard-stats')
      .set('Authorization', `Bearer ${tampered}`)
      .expect(401);
  });

  it('enforces ValidationPipe forbidNonWhitelisted (400)', async () => {
    const adminToken = signEs256('ADMIN');
    await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Yerba',
        price: 1000,
        bulk_size: 6,
        unexpectedField: 'blocked',
      })
      .expect(400);
  });

  it('enforces strict CORS allowlist (exact origin allowed, unknown and trailing slash rejected)', async () => {
    const server = app.getHttpServer();

    await request(server)
      .get('/health')
      .set('Origin', 'https://app.redeco.test')
      .expect(200)
      .expect('Access-Control-Allow-Origin', 'https://app.redeco.test');

    await request(server)
      .get('/health')
      .set('Origin', 'https://evil.example.com')
      .expect(200)
      .expect((res) => {
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
      });

    await request(server)
      .get('/health')
      .set('Origin', 'https://app.redeco.test/')
      .expect(200)
      .expect((res) => {
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
      });
  });

  it('protects POST /buy-groups/internal/expire with X-Cron-Secret', async () => {
    const server = app.getHttpServer();

    await request(server).post('/buy-groups/internal/expire').expect(401);
    await request(server)
      .post('/buy-groups/internal/expire')
      .set('X-Cron-Secret', 'wrong-secret')
      .expect(401);

    await request(server)
      .post('/buy-groups/internal/expire')
      .set('X-Cron-Secret', 'it-cron-secret')
      .expect(200)
      .expect((res) => {
        expect(res.body.success).toBe(true);
      });
    expect(mockCronService.handleExpiration).toHaveBeenCalledTimes(1);
  });
});
