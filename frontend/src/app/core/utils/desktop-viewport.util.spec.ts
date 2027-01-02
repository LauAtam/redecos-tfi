import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { desktopViewport } from './desktop-viewport.util';

describe('desktopViewport', () => {
  let listeners: Array<(e: MediaQueryListEvent) => void>;
  let matches: boolean;

  beforeEach(() => {
    listeners = [];
    matches = false;
    spyOn(window, 'matchMedia').and.callFake(
      () =>
        ({
          get matches() {
            return matches;
          },
          addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.push(cb),
          removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => {
            listeners = listeners.filter((l) => l !== cb);
          },
        }) as unknown as MediaQueryList,
    );
  });

  it('reflects the current viewport and reacts to changes', () => {
    const signalValue = runInInjectionContext(TestBed.inject(Injector), () => desktopViewport());
    expect(signalValue()).toBeFalse();
    listeners.forEach((l) => l({ matches: true } as MediaQueryListEvent));
    expect(signalValue()).toBeTrue();
  });

  it('stops listening when the owner is destroyed', () => {
    const injector = TestBed.inject(Injector);
    runInInjectionContext(injector, () => desktopViewport());
    expect(listeners.length).toBe(1);
    TestBed.resetTestingModule();
    expect(listeners.length).toBe(0);
  });
});
