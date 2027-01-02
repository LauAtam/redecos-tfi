/**
 * Tokens de color de Redeco (ver DESIGN.md y `@theme` en `src/global.scss`).
 *
 * Chart.js dibuja en un <canvas> y necesita colores literales, no clases de
 * Tailwind. Este helper lee el valor real de la variable CSS del token para que
 * los gráficos sigan a la marca. Los valores de respaldo solo se usan cuando la
 * hoja de estilos no está cargada (por ejemplo, en pruebas unitarias).
 */
export type BrandColorToken = 'brand' | 'navy' | 'ink-faint' | 'danger';

const FALLBACK: Record<BrandColorToken, string> = {
  brand: '#006b4d',
  navy: '#002d4b',
  'ink-faint': '#64748b',
  danger: '#dc2626',
};

export function brandColor(token: BrandColorToken): string {
  const value =
    typeof document === 'undefined'
      ? ''
      : getComputedStyle(document.documentElement).getPropertyValue(`--color-${token}`).trim();
  return value || FALLBACK[token];
}

/** Convierte un hexadecimal de 6 dígitos a `rgba()`; cualquier otro formato se devuelve sin cambios. */
export function withAlpha(color: string, alpha: number): string {
  const match = /^#([0-9a-fA-F]{6})$/.exec(color);
  if (!match) return color;
  const value = parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

/**
 * Paleta para series sin significado de estado (categorías, rankings). Respeta la
 * Regla de las Dos Tintas: verde y azul de marca, un gris neutro y sus versiones
 * atenuadas. Para estados con carga semántica (éxito, error) usar `brandColor`.
 */
export function categoricalPalette(count: number): string[] {
  const brand = brandColor('brand');
  const navy = brandColor('navy');
  const neutral = brandColor('ink-faint');
  const base = [brand, navy, neutral, withAlpha(brand, 0.45), withAlpha(navy, 0.45), withAlpha(neutral, 0.45)];
  return Array.from({ length: count }, (_, i) => base[i % base.length]);
}
