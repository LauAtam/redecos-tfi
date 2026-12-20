import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { PerfilPage } from './perfil.page';
import { AppFacadeService } from '../../../app-facade.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { Profile } from '../../../core/models/auth.models';

const getMockAdmin = (overrides?: Partial<Profile>): Profile => ({
  id: 'admin-1',
  email: 'admin@redeco.test',
  first_name: 'Sofía',
  last_name: 'Martínez',
  role: 'ADMIN',
  ...overrides,
});

describe('PerfilPage', () => {
  let router: Router;
  let mockConfirm: jasmine.SpyObj<ConfirmService>;
  let mockToast: jasmine.SpyObj<ToastService>;

  const setup = async (user: Profile | null) => {
    const mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', ['logout'], {
      currentUser: signal(user),
    });
    mockFacade.logout.and.resolveTo();
    mockConfirm = jasmine.createSpyObj<ConfirmService>('ConfirmService', ['confirm']);
    mockConfirm.confirm.and.resolveTo(true);
    mockToast = jasmine.createSpyObj<ToastService>('ToastService', ['showError', 'showSuccess']);
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [PerfilPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: ConfirmService, useValue: mockConfirm },
        { provide: ToastService, useValue: mockToast },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    const fixture = TestBed.createComponent(PerfilPage);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    return { fixture, component, mockFacade };
  };

  it('should populate admin details reactively with friendly role label', async () => {
    const { component } = await setup(getMockAdmin());

    expect(component.adminEmail()).toBe('admin@redeco.test');
    expect(component.adminName()).toBe('Sofía Martínez');
    expect(component.adminRoleLabel()).toBe('Administrador');
  });

  it('should fall back to Administrador when name, role, or user are empty', async () => {
    const { component } = await setup(getMockAdmin({ first_name: '', last_name: '', role: '' }));
    expect(component.adminName()).toBe('Administrador');
    expect(component.adminRoleLabel()).toBe('Administrador');

    TestBed.resetTestingModule();
    const resNull = await setup(null);
    expect(resNull.component.adminEmail()).toBe('');
    expect(resNull.component.adminName()).toBe('Administrador');
    expect(resNull.component.adminRoleLabel()).toBe('Administrador');
  });

  it('should render Ir a vista de cliente button and navigate to /cliente/home', async () => {
    const { fixture, component } = await setup(getMockAdmin());

    expect(fixture.nativeElement.textContent).toContain('Ir a vista de cliente');
    await component.goToClientView();
    expect(router.navigate).toHaveBeenCalledWith(['/cliente/home']);
  });

  it('should confirm logout, navigate to /login, cancel gracefully, and toast on error', async () => {
    const { component, mockFacade } = await setup(getMockAdmin());

    mockConfirm.confirm.and.resolveTo(false);
    await component.logout();
    expect(mockFacade.logout).not.toHaveBeenCalled();

    mockConfirm.confirm.and.resolveTo(true);
    await component.logout();
    expect(mockFacade.logout).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
    expect(component.isLoggingOut()).toBeFalse();

    mockFacade.logout.and.rejectWith(new Error('fail'));
    await component.logout();
    expect(mockToast.showError).toHaveBeenCalledWith(
      'No se pudo cerrar la sesión. Intentá nuevamente.',
    );
    expect(component.isLoggingOut()).toBeFalse();
  });
});
