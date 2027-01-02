import { CurrencyPipe, DatePipe } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { LOCALE_ID } from '@angular/core';
import { formatArsCurrency } from '../utils/format.util';
import { APP_LOCALE_PROVIDERS } from './locale.providers';

describe('APP_LOCALE_PROVIDERS', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...APP_LOCALE_PROVIDERS, CurrencyPipe, DatePipe] });
  });

  it('provee el locale es-AR', () => {
    expect(TestBed.inject(LOCALE_ID)).toBe('es-AR');
  });

  it('el CurrencyPipe muestra los montos con separadores argentinos', () => {
    const pipe = TestBed.inject(CurrencyPipe);
    const value = pipe.transform(3150, 'ARS', 'symbol-narrow', '1.2-2') ?? '';
    expect(value).toContain('3.150,00');
    expect(value).not.toContain('3,150.00');
  });

  it('el CurrencyPipe y formatArsCurrency muestran el mismo monto', () => {
    const pipe = TestBed.inject(CurrencyPipe);
    const normalize = (text: string) => text.replace(/\s/g, ' ');
    const fromPipe = normalize(pipe.transform(1240000, 'ARS', 'symbol-narrow', '1.2-2') ?? '');
    const fromHelper = normalize(formatArsCurrency(1240000));
    expect(fromPipe.replace(/[^\d,.]/g, '')).toBe(fromHelper.replace(/[^\d,.]/g, ''));
  });

  it('el DatePipe usa el orden día/mes/año', () => {
    const pipe = TestBed.inject(DatePipe);
    expect(pipe.transform(new Date(2027, 0, 5), 'shortDate')).toBe('5/1/27');
  });
});
