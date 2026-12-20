import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { Chart } from 'chart.js/auto';
import { DashboardPage } from './dashboard.page';
import { AppFacadeService } from '../../../app-facade.service';

const getMockChartsData = () => ({
  earnings: {
    labels: ['Oct', 'Nov'],
    commissionData: [100, 200],
    salesData: [1000, 2000],
  },
  nodeRanking: {
    labels: ['Nodo Centro', 'Nodo Norte'],
    data: [5000, 3000],
  },
  consolidationSuccess: {
    labels: ['Abiertos', 'Consolidados', 'Cancelados'],
    data: [2, 5, 1],
  },
});

describe('DashboardPage', () => {
  let component: DashboardPage;
  let fixture: ComponentFixture<DashboardPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let mockNavCtrl: jasmine.SpyObj<NavController>;

  beforeEach(async () => {
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getAdminDashboardStats',
    ]);
    mockFacade.getAdminDashboardStats.and.resolveTo({
      data: {
        totalProductos: 12,
        activeProductos: 9,
        totalNodos: 4,
        comisionesAcumuladas: 3500,
        totalSales: 35000,
        totalSavings: 7000,
        charts: getMockChartsData(),
      },
      error: null,
    });

    mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardPage);
    component = fixture.componentInstance;
    Object.values(Chart.instances).forEach((chart) => chart.destroy());
  });

  afterEach(() => {
    Object.values(Chart.instances).forEach((chart) => chart.destroy());
    fixture.destroy();
  });

  it('should load stats including activeProductos and initialize charts on init', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(component.totalProductos).toBe(12);
    expect(component.activeProductos).toBe(9);
    expect(component.totalNodos).toBe(4);
    expect(component.comisionesAcumuladas).toBe(3500);
    expect(component.totalSales).toBe(35000);
    expect(component.totalSavings).toBe(7000);
    expect(component.loadError).toBeNull();
    expect(component.isLoadingStats).toBeFalse();

    tick(200);
    expect(Object.keys(Chart.instances).length).toBe(3);

    // Calling createCharts again should safely destroy and recreate all three charts
    component.createCharts(getMockChartsData());
    expect(Object.keys(Chart.instances).length).toBe(3);

    // ionViewWillEnter skips first enter and refreshes on subsequent enters
    component.ionViewWillEnter();
    expect(mockFacade.getAdminDashboardStats).toHaveBeenCalledTimes(1);
    component.ionViewWillEnter();
    tick(200);
    expect(mockFacade.getAdminDashboardStats).toHaveBeenCalledTimes(2);
  }));

  it('should fall back activeProductos to totalProductos and handle empty chart data', fakeAsync(() => {
    mockFacade.getAdminDashboardStats.and.resolveTo({
      data: {
        totalProductos: 5,
        totalNodos: 2,
        comisionesAcumuladas: 0,
        totalSales: 0,
        totalSavings: 0,
        charts: {
          earnings: { labels: ['Nov'], commissionData: [0], salesData: [0] },
          nodeRanking: { labels: [], data: [] },
          consolidationSuccess: { labels: ['Abiertos'], data: [0] },
        },
      },
      error: null,
    });

    fixture.detectChanges();
    tick(200);
    fixture.detectChanges();

    expect(component.activeProductos).toBe(5);
    expect(component.hasEarningsData).toBeFalse();
    expect(component.hasNodeRankingData).toBeFalse();
    expect(component.hasConsolidationData).toBeFalse();
    expect(Object.keys(Chart.instances).length).toBe(0);

    component.createCharts(null);
    expect(Object.keys(Chart.instances).length).toBe(0);
  }));

  it('should surface API error state and handle thrown exceptions', fakeAsync(() => {
    mockFacade.getAdminDashboardStats.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'Fallo al cargar métricas' },
    });

    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(component.loadError).toBe('Fallo al cargar métricas');
    expect(fixture.nativeElement.textContent).toContain('No pudimos cargar el resumen');

    spyOn(console, 'error');
    mockFacade.getAdminDashboardStats.and.rejectWith(new Error('Network down'));
    component.loadStats();
    tick();
    expect(component.loadError).toBe('No se pudieron cargar las métricas de la red.');
    expect(component.isLoadingStats).toBeFalse();
  }));

  it('should navigate to catalog/nodes and catch Chart construction errors', fakeAsync(() => {
    component.goToSection('/admin/productos');
    expect(mockNavCtrl.navigateForward).toHaveBeenCalledWith('/admin/productos');

    spyOn(console, 'error');
    fixture.detectChanges();
    tick(200);
    fixture.detectChanges();

    const throwContext = jasmine.createSpy('getContext').and.throwError('canvas error');
    spyOn(component.earningsCanvas.nativeElement, 'getContext').and.callFake(throwContext);
    spyOn(component.nodeRankingCanvas.nativeElement, 'getContext').and.callFake(throwContext);
    spyOn(component.consolidationSuccessCanvas.nativeElement, 'getContext').and.callFake(throwContext);

    component.createCharts(getMockChartsData());

    expect(console.error).toHaveBeenCalledTimes(3);
  }));
});
