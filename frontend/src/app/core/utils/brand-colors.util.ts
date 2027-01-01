/**
 * Tokens de color de Redeco (ver DESIGN.md y `@theme` en `src/global.scss`).
 *
 * Chart.js dibuja en un <canvas> y necesita colores literales, no clases de
 * Tailwind. Este helper lee el valor real de la variable CSS del token para que
 * los gráficos sigan a la marca. Los valores de respaldo solo se usan cuando la
 * hoja de estilos no está cargada (por ejemplo, en pruebas unitarias).
 */
export type BrandColorToken = 'brand' | 'navy' | 'ink-faint';

const FALLBACK: Record<BrandColorToken, string> = {
  brand: '#006b4d',
  navy: '#002d4b',
  'ink-faint': '#64748b',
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
