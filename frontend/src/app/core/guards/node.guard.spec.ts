import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { firstValueFrom, Observable, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { nodeGuard } from './node.guard';

describe('nodeGuard', () => {
  let mockAuthService: {
    authInitialized$: Observable<boolean>;
    currentUserValue: any;
  };
  let mockRouter: {
    parseUrl: jasmine.Spy;
  };

  beforeEach(() => {
    mockRouter = {
      parseUrl: jasmine.createSpy('parseUrl').and.callFake((url: string) => url as unknown as UrlTree),
    };

    mockAuthService = {
      authInitialized$: of(true),
      currentUserValue: null,
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: mockAuthService },
        { provide: Router, useValue: mockRouter },
      ],
    });
  });

  it('should allow access if user is not logged in', async () => {
    mockAuthService.currentUserValue = null;

    const result$ = TestBed.runInInjectionContext(() =>
      nodeGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    const result = await firstValueFrom(result$);

    expect(result).toBeTrue();
  });

  it('should allow access if user has role CLIENTE and default_node_id is set', async () => {
    mockAuthService.currentUserValue = { role: 'CLIENTE', default_node_id: 'node-123' };

    const result$ = TestBed.runInInjectionContext(() =>
      nodeGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    const result = await firstValueFrom(result$);

    expect(result).toBeTrue();
  });

  it('should redirect to /cliente/seleccionar-nodo if user has role CLIENTE without default_node_id', async () => {
    mockAuthService.currentUserValue = { role: 'CLIENTE' };

    const result$ = TestBed.runInInjectionContext(() =>
      nodeGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    const result = await firstValueFrom(result$);

    expect(result as any).toBe('/cliente/seleccionar-nodo');
    expect(mockRouter.parseUrl).toHaveBeenCalledWith('/cliente/seleccionar-nodo');
  });

  it('should redirect NODO users to /nodo', async () => {
    mockAuthService.currentUserValue = { role: 'NODO', default_node_id: 'node-1' };

    const result$ = TestBed.runInInjectionContext(() =>
      nodeGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    const result = await firstValueFrom(result$);

    expect(result as any).toBe('/nodo');
    expect(mockRouter.parseUrl).toHaveBeenCalledWith('/nodo');
  });

  it('should allow ADMIN access even without default_node_id', async () => {
    mockAuthService.currentUserValue = { role: 'ADMIN' };

    const result$ = TestBed.runInInjectionContext(() =>
      nodeGuard({} as any, {} as any),
    ) as Observable<boolean | UrlTree>;
    const result = await firstValueFrom(result$);

    expect(result).toBeTrue();
  });
});
