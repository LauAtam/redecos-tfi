import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { NodoDashboardPage } from './nodo-dashboard.page';
import { AppFacadeService } from '../../../app-facade.service';
import { Profile } from '../../../core/models/auth.models';

const getMockNodoUser = (overrides?: Partial<Profile>): Profile => ({
  id: 'nodo-1',
  email: 'nodo@redeco.test',
  first_name: 'Carlos',
  last_name: 'Ruiz',
  role: 'NODO',
  default_node_id: 'node-1',
  ...overrides,
});

describe('NodoDashboardPage', () => {
  let component: NodoDashboardPage;
  let fixture: ComponentFixture<NodoDashboardPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let router: Router;
  let currentUserRef: { value: Profile | null };

  beforeEach(async () => {
    currentUserRef = { value: getMockNodoUser() };
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getNodeDashboardStats',
      'logout',
    ]);
    Object.defineProperty(mockFacade, 'currentUserValue', {
      get: () => currentUserRef.value,
      configurable: true,
    });
    mockFacade.getNodeDashboardStats.and.resolveTo({
      data: {
        node: { name: 'Nodo Centro', address: 'Av. Colón 10', manager_name: 'Carlos' },
        stats: {
          processingOrderCount: 1,
          shippedCount: 2,
          readyForPickupCount: 3,
          totalSales: 5000,
          totalEarnings: 500,
        },
      },
      error: null,
    });
    mockFacade.logout.and.resolveTo();

    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [NodoDashboardPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(NodoDashboardPage);
    component = fixture.componentInstance;
  });

  it('should load node stats on init', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    expect(component.nodeName).toBe('Nodo Centro');
    expect(component.nodeAddress).toBe('Av. Colón 10');
    expect(component.managerName).toBe('Carlos');
    expect(component.processingOrderCount).toBe(1);
    expect(component.shippedCount).toBe(2);
    expect(component.readyForPickupCount).toBe(3);
    expect(component.totalSales).toBe(5000);
    expect(component.totalEarnings).toBe(500);
    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBeNull();
  }));

  it('should show error when user has no assigned default_node_id', fakeAsync(() => {
    currentUserRef.value = getMockNodoUser({ default_node_id: undefined });

    fixture.detectChanges();
    tick();

    expect(component.errorMessage).toBe('No tenés un nodo asignado en tu perfil.');
    expect(mockFacade.getNodeDashboardStats).not.toHaveBeenCalled();
  }));

  it('should set errorMessage when getNodeDashboardStats returns an error', fakeAsync(() => {
    mockFacade.getNodeDashboardStats.and.resolveTo({
      data: null,
      error: { code: 'STATS_ERR', message: 'Error al consultar nodo' },
    });

    fixture.detectChanges();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBe('Error al consultar nodo');
  }));

  it('should open the matching logistics tab from the order counters', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    component.verLogistica('shipping');
    expect(router.navigate).toHaveBeenCalledWith(['/nodo/logistica'], { queryParams: { tab: 'shipping' } });

    component.verLogistica('pickup');
    expect(router.navigate).toHaveBeenCalledWith(['/nodo/logistica'], { queryParams: { tab: 'pickup' } });
  }));

  it('should navigate to requested route and logout to /login', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    component.navegarA('/nodo/logistica');
    expect(router.navigate).toHaveBeenCalledWith(['/nodo/logistica']);

    component.logout();
    tick();
    expect(mockFacade.logout).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  }));
});
