/**
 * Punto de entrada SOLO para desarrollo visual (`npm run start:mock`).
 * Reemplaza la autenticación y la API por datos de ejemplo; no se usa en producción.
 * Rol simulado: `?mockRole=admin|nodo|cliente|nonode|guest` (ver src/dev-mocks).
 */
import { bootstrapApplication } from '@angular/platform-browser';
import {
  RouteReuseStrategy,
  provideRouter,
  withPreloading,
  NoPreloading,
} from '@angular/router';
import {
  IonicRouteStrategy,
  provideIonicAngular,
} from '@ionic/angular/standalone';
import { ErrorHandler } from '@angular/core';

import { APP_LOCALE_PROVIDERS } from './app/core/i18n/locale.providers';
import { DECORATIVE_ICONS_PROVIDERS } from './app/core/a11y/decorative-icons.util';
import { routes } from './app/app.routes';
import { AppComponent } from './app/app.component';
import { GlobalErrorHandler } from './app/core/errors/global-error-handler';
import { AUTH_PROVIDER } from './app/core/ports/auth-provider.port';
import { MockAuthProvider, resolveMockRole } from './dev-mocks/mock-auth.provider';
import { installMockApi } from './dev-mocks/mock-api';
import { installMockMercadoPago } from './dev-mocks/mock-mercadopago';

resolveMockRole();
installMockApi();
installMockMercadoPago();

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    { provide: AUTH_PROVIDER, useValue: new MockAuthProvider() },
    ...APP_LOCALE_PROVIDERS,
    ...DECORATIVE_ICONS_PROVIDERS,
    provideIonicAngular(),
    provideRouter(routes, withPreloading(NoPreloading)),
  ],
});
