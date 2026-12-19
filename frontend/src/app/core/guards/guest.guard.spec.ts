import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { firstValueFrom, Observable, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { guestGuard } from './guest.guard';

describe('guestGuard', () => {
  let mockAuthService: {
    authInitialized$: Observable<boolean>;
    currentUserValue: { role: string } | null;
  };
  let mockRouter: { parseUrl: jasmine.Spy };

  beforeEach(() => {
    mockAuthService = {
      authInitialized$: of(true),
      currentUserValue: null,
    };
    mockRouter = {
      parseUrl: jasmine.createSpy('parseUrl').and.callFake((url: string) => url as unknown as UrlTree),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: mockAuthService },
        { provide: Router, useValue: mockRouter },
      ],
    });
  });

  it('should allow unauthenticated visitors', async () => {
    const result$ = TestBed.runInInjectionContext(() =>
      guestGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;

    expect(await firstValueFrom(result$)).toBeTrue();
  });

  it('should redirect authenticated users according to role', async () => {
    const cases: Array<{ role: string; expected: string }> = [
      { role: 'ADMIN', expected: '/admin/dashboard' },
      { role: 'NODO', expected: '/nodo' },
      { role: 'CLIENTE', expected: '/cliente/home' },
      { role: 'OTHER', expected: '/cliente/home' },
    ];

    for (const testCase of cases) {
      mockAuthService.currentUserValue = { role: testCase.role };
      const result$ = TestBed.runInInjectionContext(() =>
        guestGuard({} as any, {} as any),
      ) as Observable<boolean | UrlTree>;

      expect((await firstValueFrom(result$)) as unknown).toBe(testCase.expected);
    }
  });
});
