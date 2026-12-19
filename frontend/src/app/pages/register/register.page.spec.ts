import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { of } from 'rxjs';
import { RegisterPage } from './register.page';
import { AppFacadeService } from '../../app-facade.service';

describe('RegisterPage', () => {
  let component: RegisterPage;
  let fixture: ComponentFixture<RegisterPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        {
          provide: AppFacadeService,
          useValue: {
            register: jasmine.createSpy('register'),
            verifyOtp: jasmine.createSpy('verifyOtp'),
          },
        },
        {
          provide: Router,
          useValue: {
            navigate: jasmine.createSpy('navigate'),
            events: of(),
            createUrlTree: jasmine.createSpy('createUrlTree').and.returnValue({}),
            serializeUrl: jasmine.createSpy('serializeUrl').and.returnValue('/'),
          },
        },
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
});
