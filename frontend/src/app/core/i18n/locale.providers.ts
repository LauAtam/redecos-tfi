import { registerLocaleData } from '@angular/common';
import localeEsAr from '@angular/common/locales/es-AR';
import { LOCALE_ID, Provider } from '@angular/core';

/**
 * Redeco opera en Argentina: montos como `$ 3.150,00` y fechas día/mes/año.
 * Sin esto Angular usa en-US y el CurrencyPipe muestra `$3,150.00`, distinto de `formatArsCurrency`.
 */
registerLocaleData(localeEsAr);

export const APP_LOCALE_PROVIDERS: Provider[] = [{ provide: LOCALE_ID, useValue: 'es-AR' }];
