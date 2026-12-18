import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as fs from 'fs';
import * as path from 'path';
import helmet from 'helmet';
import { AppModule } from './app.module';

function buildAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS || '';
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

async function bootstrap() {
  let httpsOptions: { key: Buffer; cert: Buffer } | undefined;

  if (process.env.ENABLE_LOCAL_HTTPS === 'true') {
    try {
      const keyPath = path.join(process.cwd(), 'ssl', 'key.pem');
      const certPath = path.join(process.cwd(), 'ssl', 'cert.pem');
      if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
        httpsOptions = {
          key: fs.readFileSync(keyPath),
          cert: fs.readFileSync(certPath),
        };
        console.log('HTTPS local habilitado vía ENABLE_LOCAL_HTTPS=true.');
      } else {
        console.warn('ENABLE_LOCAL_HTTPS=true pero faltan ssl/key.pem o ssl/cert.pem; iniciando en HTTP.');
      }
    } catch (error) {
      console.warn('No se pudieron cargar los certificados SSL locales; iniciando en HTTP.', error);
    }
  }

  const app = await NestFactory.create(AppModule, {
    ...(httpsOptions ? { httpsOptions } : {}),
  });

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

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
