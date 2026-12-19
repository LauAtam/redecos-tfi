import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { signal, WritableSignal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { NavController, ToastController } from '@ionic/angular/standalone';
import { TerminosCondicionesPage } from './terminos-condiciones.page';
import { AppFacadeService } from '../../../app-facade.service';
import { Profile } from '../../../core/models/auth.models';

const getMockUser = (overrides?: Partial<Profile>): Profile => ({
  id: 'user-1',
  email: 'vecino@redeco.test',
  first_name: 'Lucía',
  last_name: 'Pérez',
  role: 'CLIENTE',
  ...overrides,
});

describe('TerminosCondicionesPage', () => {
  let component: TerminosCondicionesPage;
  let fixture: ComponentFixture<TerminosCondicionesPage>;
  let currentUserSignal: WritableSignal<Profile | null>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let mockToastCtrl: jasmine.SpyObj<ToastController>;
  let mockToast: { present: jasmine.Spy };

  beforeEach(async () => {
    currentUserSignal = signal<Profile | null>(null);
    mockFacade = jasmine.createSpyObj<AppFacadeService>(
      'AppFacadeService',
      ['requestAccountDeletion'],
      { currentUser: currentUserSignal },
    );

    mockToast = { present: jasmine.createSpy('present').and.resolveTo() };
    mockToastCtrl = jasmine.createSpyObj<ToastController>('ToastController', ['create']);
    mockToastCtrl.create.and.resolveTo(mockToast as unknown as HTMLIonToastElement);

    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [TerminosCondicionesPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: ToastController, useValue: mockToastCtrl },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TerminosCondicionesPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and compute isLoggedIn reactively from currentUser signal', () => {
    expect(component).toBeTruthy();
    expect(component.isLoggedIn()).toBeFalse();

    currentUserSignal.set(getMockUser());
    expect(component.isLoggedIn()).toBeTrue();
  });

  it('should validate required and maxLength constraints on reason control', () => {
    const reasonControl = component.deleteForm.controls.reason;
    expect(reasonControl.hasError('required')).toBeTrue();

    reasonControl.setValue('a'.repeat(501));
    expect(reasonControl.hasError('maxlength')).toBeTrue();

    reasonControl.setValue('Ya no uso la cuenta');
    expect(component.deleteForm.valid).toBeTrue();
  });

  it('should mark form as touched and not submit when invalid', fakeAsync(() => {
    component.requestDeletion();
    tick();

    expect(component.deleteForm.controls.reason.touched).toBeTrue();
    expect(mockFacade.requestAccountDeletion).not.toHaveBeenCalled();
    expect(mockToastCtrl.create).not.toHaveBeenCalled();
  }));

  it('should show success toast and reset form when deletion request succeeds', fakeAsync(() => {
    mockFacade.requestAccountDeletion.and.resolveTo({ success: true, error: null });
    component.deleteForm.controls.reason.setValue('Deseo eliminar mis datos');

    component.requestDeletion();
    tick();

    expect(mockFacade.requestAccountDeletion).toHaveBeenCalledWith('Deseo eliminar mis datos');
    expect(mockToastCtrl.create).toHaveBeenCalledWith(
      jasmine.objectContaining({
        color: 'success',
        position: 'top',
        duration: 5000,
      }),
    );
    expect(mockToast.present).toHaveBeenCalled();
    expect(component.deleteForm.controls.reason.value).toBe('');
    expect(component.isSubmitting).toBeFalse();
  }));

  it('should show danger toast with error message when facade returns an error', fakeAsync(() => {
    mockFacade.requestAccountDeletion.and.resolveTo({
      success: false,
      error: { code: 'ERR_DEL', message: 'No se pudo enviar la solicitud' },
    });
    component.deleteForm.controls.reason.setValue('Motivo válido');

    component.requestDeletion();
    tick();

    expect(mockToastCtrl.create).toHaveBeenCalledWith(
      jasmine.objectContaining({
        message: 'No se pudo enviar la solicitud',
        color: 'danger',
        duration: 3000,
      }),
    );
    expect(mockToast.present).toHaveBeenCalled();
    expect(component.isSubmitting).toBeFalse();
  }));

  it('should show fallback danger toast when facade throws an error without message', fakeAsync(() => {
    mockFacade.requestAccountDeletion.and.rejectWith({});
    component.deleteForm.controls.reason.setValue('Motivo válido');

    component.requestDeletion();
    tick();

    expect(mockToastCtrl.create).toHaveBeenCalledWith(
      jasmine.objectContaining({
        message: 'Error al procesar la solicitud.',
        color: 'danger',
      }),
    );
    expect(component.isSubmitting).toBeFalse();
  }));
});
