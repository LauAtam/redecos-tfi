import { DestroyRef, Signal, inject, signal } from '@angular/core';

export const DESKTOP_MEDIA_QUERY = '(min-width: 768px)';

/** Reactive flag that is true from the `md` breakpoint up. Must run in an injection context. */
export function desktopViewport(): Signal<boolean> {
  const query = window.matchMedia(DESKTOP_MEDIA_QUERY);
  const isDesktop = signal(query.matches);
  const onChange = (event: MediaQueryListEvent) => isDesktop.set(event.matches);
  query.addEventListener('change', onChange);
  inject(DestroyRef).onDestroy(() => query.removeEventListener('change', onChange));
  return isDesktop.asReadonly();
}
