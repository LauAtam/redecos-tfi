import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

export function buildAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS || '';
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function configureApp(app: INestApplication): void {
  app.use(helmet());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const isProduction = process.env.NODE_ENV === 'production';
  const configuredOrigins = buildAllowedOrigins();

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (configuredOrigins.length > 0) {
        const isAllowed = configuredOrigins.includes(origin);
        callback(isAllowed ? null : new Error(`Origen no permitido por CORS: ${origin}`), isAllowed);
        return;
      }

      if (!isProduction) {
        const isLocalDev = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
        callback(isLocalDev ? null : new Error(`Origen no permitido por CORS: ${origin}`), isLocalDev);
        return;
      }

      console.warn(`[CORS] ALLOWED_ORIGINS no está definido en producción; rechazando origen ${origin}`);
      callback(new Error('Origen no permitido por CORS'), false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Cron-Secret'],
  });

  if (!isProduction || process.env.ENABLE_SWAGGER === 'true') {
    const config = new DocumentBuilder()
      .setTitle('Redeco API')
      .setDescription('Core operation backend for Redeco project')
      .setVersion('1.0')
      .addTag('nodes', 'Withdrawal nodes management')
      .addTag('products', 'Product catalog management')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }
}
