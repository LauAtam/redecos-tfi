import { hideDecorativeIcons, watchDecorativeIcons } from './decorative-icons.util';

describe('decorative icons', () => {
  let root: HTMLElement;

  const icon = (attrs: Record<string, string> = {}): HTMLElement => {
    const el = document.createElement('ion-icon');
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  };

  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  afterEach(() => root.remove());

  it('hides icons that have no accessible name', () => {
    const decorative = icon({ name: 'gift' });
    root.appendChild(decorative);

    hideDecorativeIcons(root);

    expect(decorative.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps icons that already carry a label or an explicit aria-hidden', () => {
    const labelled = icon({ name: 'gift', 'aria-label': 'Regalo' });
    const explicit = icon({ name: 'gift', 'aria-hidden': 'false' });
    root.append(labelled, explicit);

    hideDecorativeIcons(root);

    expect(labelled.hasAttribute('aria-hidden')).toBeFalse();
    expect(explicit.getAttribute('aria-hidden')).toBe('false');
  });

  it('also hides icons rendered later and stops when disposed', async () => {
    const stop = watchDecorativeIcons(root);

    const late = icon({ name: 'car' });
    root.appendChild(late);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r));
    expect(late.getAttribute('aria-hidden')).toBe('true');

    stop();
    const afterStop = icon({ name: 'cube' });
    root.appendChild(afterStop);
    await new Promise((r) => setTimeout(r));
    expect(afterStop.hasAttribute('aria-hidden')).toBeFalse();
  });
});
