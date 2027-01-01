import { brandColor, withAlpha } from './brand-colors.util';

describe('brand-colors.util', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--color-brand');
    document.documentElement.style.removeProperty('--color-navy');
  });

  describe('brandColor', () => {
    it('lee el valor desde la variable CSS del token cuando está definida', () => {
      document.documentElement.style.setProperty('--color-brand', ' #112233 ');

      expect(brandColor('brand')).toBe('#112233');
    });

    it('usa el valor de respaldo de la marca cuando la variable no está definida', () => {
      expect(brandColor('navy')).toBe('#002d4b');
    });

    it('devuelve el respaldo para todos los tokens usados por los gráficos', () => {
      expect(brandColor('brand')).toBe('#006b4d');
      expect(brandColor('ink-faint')).toBe('#64748b');
    });
  });

  describe('withAlpha', () => {
    it('convierte un color hexadecimal de 6 dígitos a rgba', () => {
      expect(withAlpha('#006b4d', 0.45)).toBe('rgba(0, 107, 77, 0.45)');
    });

    it('devuelve el color original si no es un hexadecimal válido', () => {
      expect(withAlpha('rgb(1, 2, 3)', 0.5)).toBe('rgb(1, 2, 3)');
    });
  });
});
