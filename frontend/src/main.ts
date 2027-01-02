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
import { SupabaseAuthAdapter } from './app/core/adapters/supabase-auth.adapter';

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    { provide: AUTH_PROVIDER, useClass: SupabaseAuthAdapter },
    ...APP_LOCALE_PROVIDERS,
    ...DECORATIVE_ICONS_PROVIDERS,
    provideIonicAngular(),
    provideRouter(routes, withPreloading(NoPreloading)),
  ],
});
