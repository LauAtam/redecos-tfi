import { provideAppInitializer } from '@angular/core';

const SELECTOR = 'ion-icon:not([aria-label]):not([aria-hidden])';

/**
 * Icons in this app sit next to visible text or inside a labelled button, so
 * without an accessible name they are decorative. Marking them aria-hidden
 * stops screen readers announcing nameless images (axe: role-img-alt).
 * Icons that need a name keep it by declaring their own aria-label.
 */
export function hideDecorativeIcons(root: ParentNode = document): void {
  root.querySelectorAll(SELECTOR).forEach((icon) => icon.setAttribute('aria-hidden', 'true'));
}

/** Applies the rule now and to every icon added later. Returns a disposer. */
export function watchDecorativeIcons(root: HTMLElement = document.body): () => void {
  hideDecorativeIcons(root);
  const observer = new MutationObserver(() => hideDecorativeIcons(root));
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}

export const DECORATIVE_ICONS_PROVIDERS = [
  provideAppInitializer(() => {
    watchDecorativeIcons();
  }),
];
