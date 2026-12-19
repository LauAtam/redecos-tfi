import { NestFactory } from '@nestjs/core';
import * as fs from 'fs';
import * as path from 'path';
import { AppModule } from './app.module';
import { configureApp } from './app.bootstrap';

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

  configureApp(app);

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
