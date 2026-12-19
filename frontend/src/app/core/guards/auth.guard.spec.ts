import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { BehaviorSubject, firstValueFrom, Observable } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { authGuard } from './auth.guard';

describe('authGuard', () => {
  let initialized$: BehaviorSubject<boolean>;
  let mockAuthService: {
    authInitialized$: Observable<boolean>;
    currentUserValue: { id: string; role: string } | null;
  };
  let mockRouter: { parseUrl: jasmine.Spy };

  beforeEach(() => {
    initialized$ = new BehaviorSubject<boolean>(false);
    mockAuthService = {
      authInitialized$: initialized$.asObservable(),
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

  it('should wait for initialization and allow authenticated users', async () => {
    mockAuthService.currentUserValue = { id: 'u-1', role: 'CLIENTE' };

    const guard$ = TestBed.runInInjectionContext(() =>
      authGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    const resultPromise = firstValueFrom(guard$);

    initialized$.next(true);
    expect(await resultPromise).toBeTrue();
    expect(mockRouter.parseUrl).not.toHaveBeenCalled();
  });

  it('should redirect unauthenticated users to /login', async () => {
    mockAuthService.currentUserValue = null;
    initialized$.next(true);

    const guard$ = TestBed.runInInjectionContext(() =>
      authGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;

    const result = await firstValueFrom(guard$);
    expect(result as unknown).toBe('/login');
    expect(mockRouter.parseUrl).toHaveBeenCalledWith('/login');
  });
});
