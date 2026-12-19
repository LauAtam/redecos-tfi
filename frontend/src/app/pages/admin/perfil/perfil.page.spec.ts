import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { PerfilPage } from './perfil.page';
import { AppFacadeService } from '../../../app-facade.service';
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
  let mockNavCtrl: jasmine.SpyObj<NavController>;

  const setup = async (user: Profile | null) => {
    const mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', ['logout'], {
      currentUserValue: user,
    });
    mockFacade.logout.and.resolveTo();
    mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [PerfilPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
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

  it('should populate admin details from currentUserValue', async () => {
    const { component } = await setup(getMockAdmin());

    expect(component.adminEmail).toBe('admin@redeco.test');
    expect(component.adminName).toBe('Sofía Martínez');
    expect(component.adminRole).toBe('ADMIN');
  });

  it('should fall back to Gestor de Red and ADMIN when name or role are empty', async () => {
    const { component } = await setup(
      getMockAdmin({ first_name: '', last_name: '', role: '' }),
    );

    expect(component.adminName).toBe('Gestor de Red');
    expect(component.adminRole).toBe('ADMIN');
  });

  it('should keep default values when no current user exists', async () => {
    const { component } = await setup(null);

    expect(component.adminEmail).toBe('');
    expect(component.adminName).toBe('Administrador');
    expect(component.adminRole).toBe('ADMIN');
  });

  it('should logout and navigate to /login', async () => {
    const { component, mockFacade } = await setup(getMockAdmin());

    await component.logout();

    expect(mockFacade.logout).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });
});
