import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { Chart } from 'chart.js/auto';
import { NodoEstadisticasPage } from './nodo-estadisticas.page';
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

const getMockCharts = () => ({
  earnings: {
    labels: ['Oct', 'Nov'],
    commissionData: [250, 350],
    salesData: [2500, 3500],
  },
  logistics: {
    labels: ['En Camino', 'En Nodo'],
    data: [2, 4],
  },
  topProducts: {
    labels: ['Leche', 'Arroz'],
    data: [12, 8],
  },
});

describe('NodoEstadisticasPage', () => {
  let component: NodoEstadisticasPage;
  let fixture: ComponentFixture<NodoEstadisticasPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let currentUserRef: { value: Profile | null };

  beforeEach(async () => {
    currentUserRef = { value: getMockNodoUser() };
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getNodeDashboardStats',
    ]);
    Object.defineProperty(mockFacade, 'currentUserValue', {
      get: () => currentUserRef.value,
      configurable: true,
    });
    mockFacade.getNodeDashboardStats.and.resolveTo({
      data: {
        node: { name: 'Nodo Centro', address: 'Av. Colón 100', manager_name: 'Carlos' },
        stats: { totalSales: 6000, totalEarnings: 600 },
        charts: getMockCharts(),
      },
      error: null,
    });

    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [NodoEstadisticasPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NodoEstadisticasPage);
    component = fixture.componentInstance;
    Object.values(Chart.instances).forEach((chart) => chart.destroy());
  });

  afterEach(() => {
    Object.values(Chart.instances).forEach((chart) => chart.destroy());
    fixture.destroy();
  });

  it('should load stats and initialize all three charts', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    tick(200);

    expect(component.nodeName).toBe('Nodo Centro');
    expect(component.nodeAddress).toBe('Av. Colón 100');
    expect(component.totalSales).toBe(6000);
    expect(component.totalEarnings).toBe(600);
    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBeNull();
    expect(Object.keys(Chart.instances).length).toBe(3);

    // Calling createCharts again should destroy previous instances cleanly
    component.createCharts(getMockCharts());
    expect(Object.keys(Chart.instances).length).toBe(3);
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
      error: { code: 'ERR', message: 'Fallo al cargar estadísticas' },
    });

    fixture.detectChanges();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBe('Fallo al cargar estadísticas');
  }));

  it('should return early when chartsData is null and catch chart initialization errors', fakeAsync(() => {
    spyOn(console, 'error');
    component.createCharts(null);
    expect(Object.keys(Chart.instances).length).toBe(0);

    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    tick(200);

    spyOn(component.earningsCanvas.nativeElement, 'getContext').and.throwError('earnings error');
    spyOn(component.logisticsCanvas.nativeElement, 'getContext').and.throwError('logistics error');
    spyOn(component.topProductsCanvas.nativeElement, 'getContext').and.throwError('top error');

    component.createCharts(getMockCharts());
    expect(console.error).toHaveBeenCalledTimes(3);
  }));
});
