import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { LoginPage } from './login.page';
import { AppFacadeService } from '../../app-facade.service';
import { AuthResponse, Profile } from '../../core/models/auth.models';

const getMockProfile = (overrides?: Partial<Profile>): Profile => ({
  id: 'user-1',
  email: 'user@redeco.test',
  first_name: 'Ana',
  last_name: 'Gómez',
  role: 'CLIENTE',
  ...overrides,
});

describe('LoginPage', () => {
  let component: LoginPage;
  let fixture: ComponentFixture<LoginPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let router: Router;

  beforeEach(async () => {
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', ['login']);

    await TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(LoginPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create with invalid empty form and hidden password', () => {
    expect(component).toBeTruthy();
    expect(component.loginForm.invalid).toBeTrue();
    expect(component.showPassword).toBeFalse();
    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBeNull();
    expect(component.f['email']).toBeDefined();
    expect(component.f['password']).toBeDefined();
  });

  it('should validate email format and required fields', () => {
    component.loginForm.setValue({ email: 'not-an-email', password: '' });
    expect(component.f['email'].hasError('email')).toBeTrue();
    expect(component.f['password'].hasError('required')).toBeTrue();

    component.loginForm.setValue({ email: 'valid@redeco.test', password: 'secret' });
    expect(component.loginForm.valid).toBeTrue();
  });

  it('should toggle password visibility', () => {
    component.togglePassword();
    expect(component.showPassword).toBeTrue();

    component.togglePassword();
    expect(component.showPassword).toBeFalse();
  });

  it('should mark controls as touched and skip login when form is invalid', fakeAsync(() => {
    component.onLogin();
    tick();

    expect(component.f['email'].touched).toBeTrue();
    expect(component.f['password'].touched).toBeTrue();
    expect(mockFacade.login).not.toHaveBeenCalled();
  }));

  it('should display error message when login returns an error', fakeAsync(() => {
    const response: AuthResponse = {
      user: null,
      error: { code: 'AUTH_INVALID', message: 'Credenciales inválidas' },
    };
    mockFacade.login.and.resolveTo(response);

    component.loginForm.setValue({ email: 'user@redeco.test', password: 'wrong' });
    component.onLogin();
    tick();

    expect(mockFacade.login).toHaveBeenCalledWith('user@redeco.test', 'wrong');
    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBe('Credenciales inválidas');
    expect(router.navigate).not.toHaveBeenCalled();
  }));

  it('should navigate ADMIN users to /admin/dashboard', fakeAsync(() => {
    mockFacade.login.and.resolveTo({ user: getMockProfile({ role: 'ADMIN' }), error: null });

    component.loginForm.setValue({ email: 'admin@redeco.test', password: 'secret' });
    component.onLogin();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/admin/dashboard']);
  }));

  it('should navigate NODO users to /nodo/dashboard', fakeAsync(() => {
    mockFacade.login.and.resolveTo({ user: getMockProfile({ role: 'NODO' }), error: null });

    component.loginForm.setValue({ email: 'nodo@redeco.test', password: 'secret' });
    component.onLogin();
    tick();

    expect(router.navigate).toHaveBeenCalledWith(['/nodo/dashboard']);
  }));

  it('should navigate CLIENTE and unknown roles to /cliente/home', fakeAsync(() => {
    mockFacade.login.and.resolveTo({ user: getMockProfile({ role: 'CLIENTE' }), error: null });

    component.loginForm.setValue({ email: 'cliente@redeco.test', password: 'secret' });
    component.onLogin();
    tick();

    expect(router.navigate).toHaveBeenCalledWith(['/cliente/home']);

    mockFacade.login.and.resolveTo({ user: getMockProfile({ role: 'OTHER' }), error: null });
    component.onLogin();
    tick();

    expect(router.navigate).toHaveBeenCalledTimes(2);
    expect(router.navigate).toHaveBeenCalledWith(['/cliente/home']);
  }));

  it('should handle empty response without error or user gracefully', fakeAsync(() => {
    mockFacade.login.and.resolveTo({ user: null, error: null });

    component.loginForm.setValue({ email: 'user@redeco.test', password: 'secret' });
    component.onLogin();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
  }));
});
