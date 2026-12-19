import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { firstValueFrom, Observable, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { roleGuard } from './role.guard';

describe('roleGuard', () => {
  let roleSignal = signal<string | null>(null);
  let mockRouter: { parseUrl: jasmine.Spy };

  beforeEach(() => {
    roleSignal = signal<string | null>(null);
    mockRouter = {
      parseUrl: jasmine.createSpy('parseUrl').and.callFake((url: string) => url as unknown as UrlTree),
    };

    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            authInitialized$: of(true),
            userRole: roleSignal,
          },
        },
        { provide: Router, useValue: mockRouter },
      ],
    });
  });

  it('should allow access when userRole is included in expectedRoles', async () => {
    roleSignal.set('ADMIN');

    const result$ = TestBed.runInInjectionContext(() =>
      roleGuard({ data: { expectedRoles: ['ADMIN', 'NODO'] } } as any, {} as any),
    ) as Observable<boolean | UrlTree>;

    expect(await firstValueFrom(result$)).toBeTrue();
  });

  it('should redirect to /restricted when role is missing or unauthorized', async () => {
    roleSignal.set(null);
    const noRole$ = TestBed.runInInjectionContext(() =>
      roleGuard({ data: { expectedRoles: ['ADMIN'] } } as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    expect((await firstValueFrom(noRole$)) as unknown).toBe('/restricted');

    roleSignal.set('CLIENTE');
    const unauthorized$ = TestBed.runInInjectionContext(() =>
      roleGuard({ data: { expectedRoles: ['ADMIN'] } } as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    expect((await firstValueFrom(unauthorized$)) as unknown).toBe('/restricted');
    expect(mockRouter.parseUrl).toHaveBeenCalledWith('/restricted');
  });
});
