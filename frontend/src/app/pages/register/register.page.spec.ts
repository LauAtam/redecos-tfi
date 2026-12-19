import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { of } from 'rxjs';
import { RegisterPage } from './register.page';
import { AppFacadeService } from '../../app-facade.service';

const fillValidRegisterForm = (component: RegisterPage) => {
  component.registerForm.setValue({
    firstName: 'Ana',
    lastName: 'Gómez',
    email: 'ana@redeco.test',
    password: 'Password123!',
    confirmPassword: 'Password123!',
  });
};

describe('RegisterPage', () => {
  let component: RegisterPage;
  let fixture: ComponentFixture<RegisterPage>;
  let appFacadeSpy: jasmine.SpyObj<AppFacadeService>;
  let routerSpy: any;

  beforeEach(async () => {
    appFacadeSpy = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'register',
      'verifyOtp',
      'resendOtp',
    ]);
    routerSpy = {
      navigate: jasmine.createSpy('navigate'),
      events: of(),
      createUrlTree: jasmine.createSpy('createUrlTree').and.returnValue({}),
      serializeUrl: jasmine.createSpy('serializeUrl').and.returnValue('/'),
    };

    await TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        { provide: AppFacadeService, useValue: appFacadeSpy },
        { provide: Router, useValue: routerSpy },
        { provide: ActivatedRoute, useValue: { queryParams: of({}), snapshot: {} } },
        {
          provide: NavController,
          useValue: {
            navigateBack: jasmine.createSpy('navigateBack'),
            navigateForward: jasmine.createSpy('navigateForward'),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RegisterPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and validate passwordMatchValidator cleanly without stomping required errors', () => {
    const password = component.registerForm.get('password')!;
    const confirmPassword = component.registerForm.get('confirmPassword')!;

    password.setValue('Secret123');
    confirmPassword.setValue('');
    expect(confirmPassword.errors?.['required']).toBeTrue();
    expect(confirmPassword.errors?.['passwordMismatch']).toBeTrue();

    confirmPassword.setValue('Other123');
    expect(confirmPassword.errors).toEqual({ passwordMismatch: true });

    confirmPassword.setValue('Secret123');
    expect(confirmPassword.errors).toBeNull();
  });

  it('should toggle password visibility flags and reject invalid registration submission', async () => {
    component.togglePassword();
    expect(component.showPassword).toBeTrue();
    component.toggleConfirmPassword();
    expect(component.showConfirmPassword).toBeTrue();

    await component.onRegister();
    expect(appFacadeSpy.register).not.toHaveBeenCalled();
    expect(component.f['email'].touched).toBeTrue();
  });

  it('should stay on form step and display error on repeated signup', async () => {
    fillValidRegisterForm(component);
    appFacadeSpy.register.and.resolveTo({
      user: null,
      error: {
        code: 'auth/user-already-exists',
        message:
          'El correo electrónico ya se encuentra registrado. Iniciá sesión o probá con otro correo.',
      },
    });

    await component.onRegister();
    expect(component.step).toBe('form');
    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toContain('ya se encuentra registrado');
  });

  it('should transition to verification step on successful registration and render spam hint and resend button', async () => {
    fillValidRegisterForm(component);
    component.resendMessage = 'stale';
    appFacadeSpy.register.and.resolveTo({
      user: {
        id: 'u-1',
        email: 'ana@redeco.test',
        first_name: 'Ana',
        last_name: 'Gómez',
        role: 'CLIENTE',
      },
      error: null,
    });

    await component.onRegister();
    fixture.detectChanges();

    expect(component.step).toBe('verification');
    expect(component.registeredEmail).toBe('ana@redeco.test');
    expect(component.resendMessage).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('spam');
    expect(fixture.nativeElement.textContent).toContain('Reenviar código');
  });

  it('should handle OTP validation, in-flight guards, error, success navigation, and backToForm', async () => {
    component.registeredEmail = 'ana@redeco.test';
    component.resendMessage = 'stale resend';

    await component.onVerifyOtp();
    expect(appFacadeSpy.verifyOtp).not.toHaveBeenCalled();
    expect(component.otpF['token'].touched).toBeTrue();

    component.otpForm.setValue({ token: '12ab56' });
    await component.onVerifyOtp();
    expect(component.otpF['token'].errors?.['pattern']).toBeTruthy();
    expect(appFacadeSpy.verifyOtp).not.toHaveBeenCalled();

    component.otpForm.setValue({ token: '123456' });
    component.isResending = true;
    await component.onVerifyOtp();
    expect(appFacadeSpy.verifyOtp).not.toHaveBeenCalled();
    component.isResending = false;

    appFacadeSpy.verifyOtp.and.resolveTo({
      user: null,
      error: { code: 'auth/bad-request', message: 'Código inválido' },
    });
    await component.onVerifyOtp();
    expect(component.resendMessage).toBeNull();
    expect(component.errorMessage).toBe('Código inválido');
    expect(component.otpF['token'].value).toBe('123456');
    expect(routerSpy.navigate).not.toHaveBeenCalled();

    component.step = 'verification';
    component.resendMessage = 'ok';
    component.backToForm();
    expect(component.step).toBe('form');
    expect(component.errorMessage).toBeNull();
    expect(component.resendMessage).toBeNull();
    expect(component.otpF['token'].value).toBeNull();

    component.otpForm.setValue({ token: '123456' });
    appFacadeSpy.verifyOtp.and.resolveTo({
      user: {
        id: 'u-1',
        email: 'ana@redeco.test',
        first_name: 'Ana',
        last_name: 'Gómez',
        role: 'CLIENTE',
      },
      error: null,
    });
    await component.onVerifyOtp();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/cliente/home']);
  });

  it('should guard, succeed, and show error on onResendOtp', async () => {
    component.registeredEmail = '';
    await component.onResendOtp();
    expect(appFacadeSpy.resendOtp).not.toHaveBeenCalled();

    component.registeredEmail = 'ana@redeco.test';
    component.isResending = true;
    await component.onResendOtp();
    expect(appFacadeSpy.resendOtp).not.toHaveBeenCalled();

    component.isResending = false;
    appFacadeSpy.resendOtp.and.resolveTo({ error: null });
    await component.onResendOtp();
    expect(appFacadeSpy.resendOtp).toHaveBeenCalledWith('ana@redeco.test');
    expect(component.isResending).toBeFalse();
    expect(component.errorMessage).toBeNull();
    expect(component.resendMessage).toBe(
      'Te reenviamos el código. Si no llega en unos minutos, revisá la carpeta de spam o correo no deseado.',
    );

    appFacadeSpy.resendOtp.and.resolveTo({
      error: { code: 'auth/too-many-requests', message: 'Esperá un momento.' },
    });
    await component.onResendOtp();
    expect(component.resendMessage).toBeNull();
    expect(component.errorMessage).toBe('Esperá un momento.');
    expect(component.isResending).toBeFalse();
  });
});
