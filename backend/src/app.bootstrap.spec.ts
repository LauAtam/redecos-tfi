import { INestApplication } from '@nestjs/common';
import { buildAllowedOrigins, configureApp } from './app.bootstrap';

const mockSetup = jest.fn();
const mockCreateDocument = jest.fn().mockReturnValue({ openapi: '3.0.0' });

jest.mock('@nestjs/swagger', () => ({
  DocumentBuilder: jest.fn().mockImplementation(() => ({
    setTitle: jest.fn().mockReturnThis(),
    setDescription: jest.fn().mockReturnThis(),
    setVersion: jest.fn().mockReturnThis(),
    addTag: jest.fn().mockReturnThis(),
    addBearerAuth: jest.fn().mockReturnThis(),
    build: jest.fn().mockReturnValue({}),
  })),
  SwaggerModule: {
    createDocument: (...args: any[]) => mockCreateDocument(...args),
    setup: (...args: any[]) => mockSetup(...args),
  },
}));

describe('app.bootstrap', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('buildAllowedOrigins', () => {
    it('returns empty array when ALLOWED_ORIGINS is unset or blank', () => {
      delete process.env.ALLOWED_ORIGINS;
      expect(buildAllowedOrigins()).toEqual([]);
      process.env.ALLOWED_ORIGINS = ' , , ';
      expect(buildAllowedOrigins()).toEqual([]);
    });

    it('splits, trims, and filters configured origins', () => {
      process.env.ALLOWED_ORIGINS = ' https://app.redeco.test , https://admin.redeco.test, ';
      expect(buildAllowedOrigins()).toEqual([
        'https://app.redeco.test',
        'https://admin.redeco.test',
      ]);
    });
  });

  describe('configureApp', () => {
    const createMockApp = () => {
      let corsOptions: any;
      const app = {
        use: jest.fn(),
        useGlobalPipes: jest.fn(),
        enableCors: jest.fn((opts) => {
          corsOptions = opts;
        }),
      };
      return {
        app: app as unknown as INestApplication,
        getCorsOptions: () => corsOptions,
        spies: app,
      };
    };

    const evalOrigin = (corsOptions: any, origin?: string) =>
      new Promise<{ err: Error | null; allow?: boolean }>((resolve) => {
        corsOptions.origin(origin, (err: Error | null, allow?: boolean) => {
          resolve({ err, allow });
        });
      });

    it('allows requests with no origin and exact configured origins', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://redeco.example.com';
      delete process.env.ENABLE_SWAGGER;

      const { app, getCorsOptions, spies } = createMockApp();
      configureApp(app);

      expect(spies.use).toHaveBeenCalled();
      expect(spies.useGlobalPipes).toHaveBeenCalled();
      expect(mockSetup).not.toHaveBeenCalled();

      await expect(evalOrigin(getCorsOptions(), undefined)).resolves.toEqual({
        err: null,
        allow: true,
      });
      await expect(evalOrigin(getCorsOptions(), 'https://redeco.example.com')).resolves.toEqual({
        err: null,
        allow: true,
      });
      const rejected = await evalOrigin(getCorsOptions(), 'https://redeco.example.com/');
      expect(rejected.allow).toBe(false);
      expect(rejected.err?.message).toMatch(/Origen no permitido/);
    });

    it('allows localhost in non-production without ALLOWED_ORIGINS and mounts Swagger', async () => {
      process.env.NODE_ENV = 'test';
      delete process.env.ALLOWED_ORIGINS;

      const { app, getCorsOptions } = createMockApp();
      configureApp(app);

      expect(mockSetup).toHaveBeenCalledWith('api/docs', app, expect.any(Object));
      await expect(evalOrigin(getCorsOptions(), 'http://localhost:8100')).resolves.toEqual({
        err: null,
        allow: true,
      });
      const blocked = await evalOrigin(getCorsOptions(), 'https://evil.example.com');
      expect(blocked.allow).toBe(false);
      expect(blocked.err).toBeInstanceOf(Error);
    });

    it('rejects all origins in production when ALLOWED_ORIGINS is empty and enables Swagger when flagged', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.ALLOWED_ORIGINS;
      process.env.ENABLE_SWAGGER = 'true';
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      const { app, getCorsOptions } = createMockApp();
      configureApp(app);

      expect(mockSetup).toHaveBeenCalled();
      const blocked = await evalOrigin(getCorsOptions(), 'http://localhost:8100');
      expect(blocked.allow).toBe(false);
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });
});
