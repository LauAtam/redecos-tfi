import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { Chart } from 'chart.js/auto';
import { DashboardPage } from './dashboard.page';
import { AppFacadeService } from '../../../app-facade.service';
import { BuyGroup, Profile } from '../../../core/models/auth.models';

const getMockAdmin = (overrides?: Partial<Profile>): Profile => ({
  id: 'admin-1',
  email: 'admin@redeco.test',
  first_name: 'Ana',
  last_name: 'Admin',
  role: 'ADMIN',
  ...overrides,
});

const getMockBuyGroup = (overrides?: Partial<BuyGroup>): BuyGroup => ({
  id: 'g-1',
  productId: 'p-1',
  nodeId: 'n-1',
  status: 'OPEN',
  targetSize: 10,
  createdAt: '2026-12-19T10:00:00Z',
  unitsBought: 5,
  unitsLeft: 5,
  progress: 50,
  ...overrides,
});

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
    labels: ['Activos', 'Consolidados', 'Cancelados'],
    data: [2, 5, 1],
  },
});

describe('DashboardPage', () => {
  let component: DashboardPage;
  let fixture: ComponentFixture<DashboardPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let currentUserRef: { value: Profile | null };

  beforeEach(async () => {
    currentUserRef = { value: getMockAdmin() };
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getAdminDashboardStats',
      'listBuyGroups',
    ]);
    Object.defineProperty(mockFacade, 'currentUserValue', {
      get: () => currentUserRef.value,
      configurable: true,
    });
    mockFacade.getAdminDashboardStats.and.resolveTo({
      data: {
        totalProductos: 12,
        totalNodos: 4,
        comisionesAcumuladas: 3500,
        totalSales: 35000,
        totalSavings: 7000,
        charts: getMockChartsData(),
      },
      error: null,
    });
    mockFacade.listBuyGroups.and.resolveTo({
      data: [
        getMockBuyGroup({ id: 'g-open', status: 'OPEN' }),
        getMockBuyGroup({ id: 'g-completed', status: 'COMPLETED' }),
        getMockBuyGroup({ id: 'g-proc', status: 'PROCESSING_ORDER' }),
        getMockBuyGroup({ id: 'g-ship', status: 'SHIPPED' }),
        getMockBuyGroup({ id: 'g-ready', status: 'READY_FOR_PICKUP' }),
        getMockBuyGroup({ id: 'g-done', status: 'FINALIZED' }),
      ],
      error: null,
    });

    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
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
    // Destroy any Chart instances created on canvases to avoid leaked ResizeObservers
    Object.values(Chart.instances).forEach((chart) => chart.destroy());
    fixture.destroy();
  });

  it('should load stats, classify buy groups, and initialize charts on init', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    expect(component.adminEmail).toBe('admin@redeco.test');
    expect(component.totalProductos).toBe(12);
    expect(component.totalNodos).toBe(4);
    expect(component.comisionesAcumuladas).toBe(3500);
    expect(component.totalSales).toBe(35000);
    expect(component.totalSavings).toBe(7000);
    expect(component.activeGroups.map((g) => g.id)).toEqual(['g-open', 'g-completed']);
    expect(component.upcomingDeliveries.map((g) => g.id)).toEqual(['g-proc', 'g-ship', 'g-ready']);
    expect(component.isLoadingStats).toBeFalse();

    tick(200);
    expect(Object.keys(Chart.instances).length).toBe(3);

    // Calling createCharts again should safely destroy and recreate all three charts
    component.createCharts(getMockChartsData());
    expect(Object.keys(Chart.instances).length).toBe(3);
  }));

  it('should leave adminEmail empty when no currentUserValue is present and skip charts when null', fakeAsync(() => {
    currentUserRef.value = null;
    mockFacade.getAdminDashboardStats.and.resolveTo({ data: null, error: null });
    mockFacade.listBuyGroups.and.resolveTo({ data: null, error: null });

    fixture.detectChanges();
    tick(200);

    expect(component.adminEmail).toBe('');
    expect(component.isLoadingStats).toBeFalse();
    expect(component.activeGroups).toEqual([]);
    expect(component.upcomingDeliveries).toEqual([]);

    component.createCharts(null);
    expect(Object.keys(Chart.instances).length).toBe(0);
  }));

  it('should catch errors thrown while loading stats', fakeAsync(() => {
    spyOn(console, 'error');
    mockFacade.getAdminDashboardStats.and.rejectWith(new Error('Network down'));

    fixture.detectChanges();
    tick();

    expect(component.isLoadingStats).toBeFalse();
    expect(console.error).toHaveBeenCalled();
  }));

  it('should catch Chart construction errors for each canvas', fakeAsync(() => {
    spyOn(console, 'error');
    fixture.detectChanges();
    tick(200);

    const throwContext = jasmine.createSpy('getContext').and.throwError('canvas error');
    spyOn(component.earningsCanvas.nativeElement, 'getContext').and.callFake(throwContext);
    spyOn(component.nodeRankingCanvas.nativeElement, 'getContext').and.callFake(throwContext);
    spyOn(component.consolidationSuccessCanvas.nativeElement, 'getContext').and.callFake(throwContext);

    component.createCharts(getMockChartsData());

    expect(console.error).toHaveBeenCalledTimes(3);
  }));

  it('should format product names', () => {
    expect(component.formatProductName(undefined)).toBe('');
    expect(component.formatProductName('')).toBe('');
    expect(component.formatProductName('  yerba MATE  ')).toBe('Yerba mate');
  });

  it('should compute remaining time text before and after midnight', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2026, 11, 19, 21, 30, 0, 0));
      expect(component.getRemainingTimeText('2026-12-19T10:00:00Z')).toBe('Cierra en 02:29 Hs');

      jasmine.clock().mockDate(new Date(2026, 11, 19, 23, 59, 59, 999));
      expect(component.getRemainingTimeText('2026-12-19T10:00:00Z')).toBe('Cierra ahora');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should return delivery status text and CSS classes for all statuses', () => {
    expect(component.getDeliveryStatusText('PROCESSING_ORDER')).toBe('En Mayorista');
    expect(component.getDeliveryStatusText('SHIPPED')).toBe('En Camino');
    expect(component.getDeliveryStatusText('READY_FOR_PICKUP')).toBe('En Nodo');
    expect(component.getDeliveryStatusText('CUSTOM')).toBe('CUSTOM');

    expect(component.getDeliveryStatusClass('PROCESSING_ORDER')).toBe('bg-indigo-50 text-indigo-700');
    expect(component.getDeliveryStatusClass('SHIPPED')).toBe('bg-amber-50 text-amber-700');
    expect(component.getDeliveryStatusClass('READY_FOR_PICKUP')).toBe('bg-emerald-50 text-emerald-700');
    expect(component.getDeliveryStatusClass('CUSTOM')).toBe('bg-slate-50 text-slate-700');
  });
});
