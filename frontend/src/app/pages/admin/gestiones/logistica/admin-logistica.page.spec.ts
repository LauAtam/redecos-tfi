import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { AdminLogisticaPage } from './admin-logistica.page';
import { AppFacadeService } from '../../../../app-facade.service';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { ToastService } from '../../../../core/services/toast.service';
import { BuyGroup, Nodo } from '../../../../core/models/auth.models';

const getMockNodo = (overrides?: Partial<Nodo>): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Carlos',
  ...overrides,
});

const getMockGroup = (overrides?: Partial<BuyGroup>): BuyGroup => ({
  id: 'group-1',
  productId: 'prod-1',
  nodeId: 'node-1',
  status: 'OPEN',
  targetSize: 10,
  createdAt: '2026-12-19T10:00:00Z',
  unitsBought: 10,
  unitsLeft: 0,
  progress: 100,
  ...overrides,
});

describe('AdminLogisticaPage', () => {
  let component: AdminLogisticaPage;
  let fixture: ComponentFixture<AdminLogisticaPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let mockConfirm: jasmine.SpyObj<ConfirmService>;
  let mockToast: jasmine.SpyObj<ToastService>;

  beforeEach(async () => {
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getNodos',
      'listBuyGroups',
      'consolidateBuyGroups',
      'updateBuyGroupStatus',
    ]);
    mockConfirm = jasmine.createSpyObj<ConfirmService>('ConfirmService', ['confirm']);
    mockToast = jasmine.createSpyObj<ToastService>('ToastService', ['showSuccess', 'showError']);
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    mockFacade.getNodos.and.resolveTo({ data: [getMockNodo()], error: null });
    mockFacade.listBuyGroups.and.resolveTo({ data: [], error: null });
    mockFacade.consolidateBuyGroups.and.resolveTo({ data: null, error: null });
    mockFacade.updateBuyGroupStatus.and.resolveTo({ data: null, error: null });
    mockConfirm.confirm.and.resolveTo(true);

    await TestBed.configureTestingModule({
      imports: [AdminLogisticaPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: ConfirmService, useValue: mockConfirm },
        { provide: ToastService, useValue: mockToast },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminLogisticaPage);
    component = fixture.componentInstance;
  });

  it('should load nodes, select first node, and fetch its buy groups on init', fakeAsync(() => {
    const groups = [getMockGroup({ id: 'g-1', status: 'OPEN' })];
    mockFacade.listBuyGroups.and.resolveTo({ data: groups, error: null });

    fixture.detectChanges();
    tick();

    expect(component.nodos().length).toBe(1);
    expect(component.selectedNodeId()).toBe('node-1');
    expect(component.buyGroups()).toEqual(groups);
    expect(mockFacade.listBuyGroups).toHaveBeenCalledWith({ nodeId: 'node-1' });
    expect(component.isLoading()).toBeFalse();
  }));

  it('should surface getNodos error and allow retryLoad to reload nodes', fakeAsync(() => {
    mockFacade.getNodos.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error de nodos' },
    });

    fixture.detectChanges();
    tick();

    expect(component.loadError()).toBe('Error de nodos');
    expect(mockToast.showError).toHaveBeenCalledWith('Error de nodos');

    mockFacade.getNodos.and.resolveTo({ data: [getMockNodo()], error: null });
    component.retryLoad();
    tick();

    expect(component.nodos().length).toBe(1);
    expect(component.loadError()).toBeNull();
  }));

  it('should fetch all groups when "Todos los puntos de retiro" is selected', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    mockFacade.listBuyGroups.calls.reset();

    component.onNodeChange({ detail: { value: '' } });
    tick();

    expect(component.selectedNodeId()).toBe('');
    expect(mockFacade.listBuyGroups).toHaveBeenCalledWith(undefined);
  }));

  it('should handle listBuyGroups error and retryLoad when nodes already exist', fakeAsync(() => {
    mockFacade.listBuyGroups.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error al listar bultos' },
    });

    fixture.detectChanges();
    tick();

    expect(mockToast.showError).toHaveBeenCalledWith('Error al listar bultos');
    expect(component.loadError()).toBe('Error al listar bultos');
    expect(component.isLoading()).toBeFalse();

    mockFacade.listBuyGroups.and.resolveTo({ data: [], error: null });
    component.retryLoad();
    tick();
    expect(component.loadError()).toBeNull();
  }));

  it('should filter buy groups across all tabs', () => {
    component.buyGroups.set([
      getMockGroup({ id: 'open', status: 'OPEN' }),
      getMockGroup({ id: 'completed', status: 'COMPLETED' }),
      getMockGroup({ id: 'proc', status: 'PROCESSING_ORDER' }),
      getMockGroup({ id: 'ship', status: 'SHIPPED' }),
      getMockGroup({ id: 'pickup', status: 'READY_FOR_PICKUP' }),
      getMockGroup({ id: 'fin', status: 'FINALIZED' }),
      getMockGroup({ id: 'canc', status: 'CANCELLED' }),
    ]);

    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['open']);
    component.onTabChange({ detail: { value: 'order' } });
    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['completed']);
    component.onTabChange({ detail: { value: 'shipping' } });
    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['proc', 'ship']);
    component.onTabChange({ detail: { value: 'pickup' } });
    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['pickup']);
    component.onTabChange({ detail: { value: 'finalized' } });
    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['fin', 'canc']);
    component.activeTab.set('unknown' as 'open');
    expect(component.filteredBuyGroups()).toEqual([]);
  });

  it('should compute wholesale total preferring frozen totalWholesaleAmount', () => {
    expect(component.wholesaleTotal(null)).toBe(0);
    expect(component.wholesaleTotal(getMockGroup({ totalWholesaleAmount: 4200.5 }))).toBe(4200.5);
    expect(
      component.wholesaleTotal(
        getMockGroup({
          unitsBought: 3,
          product: { id: 'p', name: 'Aceite', price: 150.25, bulk_size: 6 },
        }),
      ),
    ).toBe(450.75);
  });

  it('should build contextual actions for each buy group status', () => {
    expect(component.getBultoActions(getMockGroup({ status: 'OPEN' })).map((a) => a.type)).toEqual([
      'cancel',
    ]);
    expect(
      component
        .getBultoActions(getMockGroup({ status: 'COMPLETED', unitsBought: 10, targetSize: 10 }))
        .map((a) => a.type),
    ).toEqual(['cancel', 'consolidate']);
    expect(
      component
        .getBultoActions(getMockGroup({ status: 'COMPLETED', unitsBought: 5, targetSize: 10 }))
        .map((a) => a.type),
    ).toEqual(['cancel']);
    expect(
      component.getBultoActions(getMockGroup({ status: 'PROCESSING_ORDER' })).map((a) => a.type),
    ).toEqual(['cancel', 'ship']);
    expect(
      component.getBultoActions(getMockGroup({ status: 'SHIPPED' })).map((a) => a.type),
    ).toEqual(['receive']);
    expect(component.getBultoActions(getMockGroup({ status: 'FINALIZED' }))).toEqual([]);
    expect(component.getBultoActions(getMockGroup({ status: 'CANCELLED' }))).toEqual([]);
  });

  it('should expose canCancelGroup only for cancellable statuses and close detail modal on confirm', fakeAsync(() => {
    expect(component.canCancelGroup(getMockGroup({ status: 'OPEN' }))).toBeTrue();
    expect(component.canCancelGroup(getMockGroup({ status: 'COMPLETED' }))).toBeTrue();
    expect(component.canCancelGroup(getMockGroup({ status: 'PROCESSING_ORDER' }))).toBeTrue();
    expect(component.canCancelGroup(getMockGroup({ status: 'SHIPPED' }))).toBeFalse();
    expect(component.canCancelGroup(getMockGroup({ status: 'READY_FOR_PICKUP' }))).toBeFalse();
    expect(component.canCancelGroup(getMockGroup({ status: 'FINALIZED' }))).toBeFalse();
    expect(component.canCancelGroup(getMockGroup({ status: 'CANCELLED' }))).toBeFalse();
    expect(component.canCancelGroup(null)).toBeFalse();

    const openGroup = getMockGroup({ id: 'g-open', status: 'OPEN' });
    component.openDetailModal(openGroup);
    expect(component.isDetailModalOpen()).toBeTrue();

    component.cancelGroup(openGroup);
    tick();

    expect(mockConfirm.confirm).toHaveBeenCalled();
    expect(component.isDetailModalOpen()).toBeFalse();
    expect(component.selectedGroupForModal()).toBeNull();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-open', 'CANCELLED');
  }));

  it('should route actions via handleBultoAction and confirm irreversible transitions', fakeAsync(() => {
    const group = getMockGroup({ id: 'g-act', status: 'COMPLETED' });

    component.handleBultoAction({ type: 'view_detail', group });
    expect(component.isDetailModalOpen()).toBeTrue();
    component.closeDetailModal();
    expect(component.isDetailModalOpen()).toBeFalse();

    component.handleBultoAction({ type: 'consolidate', group });
    expect(component.isConsolidarModalOpen()).toBeTrue();
    component.dismissConsolidarModal();
    expect(component.isConsolidarModalOpen()).toBeFalse();

    component.handleBultoAction({ type: 'ship', group });
    tick();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-act', 'SHIPPED');

    component.handleBultoAction({ type: 'receive', group });
    tick();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-act', 'READY_FOR_PICKUP');

    component.handleBultoAction({ type: 'cancel', group });
    tick();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-act', 'CANCELLED');
  }));

  it('should skip ship, receive, and cancel when user cancels ConfirmService alert', fakeAsync(() => {
    const group = getMockGroup({ id: 'g-c' });
    mockConfirm.confirm.and.resolveTo(false);

    component.cancelGroup(group);
    component.markAsShipped(group);
    component.markAsReceived(group);
    tick();

    expect(mockFacade.updateBuyGroupStatus).not.toHaveBeenCalled();
  }));

  it('should consolidate wholesale order and handle errors', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    component.confirmWholesaleOrder();
    tick();
    expect(mockFacade.consolidateBuyGroups).not.toHaveBeenCalled();

    const group = getMockGroup({ id: 'g-cons', nodeId: 'node-2' });
    component.openConsolidarModal(group);
    component.confirmWholesaleOrder();
    tick();

    expect(mockFacade.consolidateBuyGroups).toHaveBeenCalledWith({
      nodeId: 'node-2',
      groupIds: ['g-cons'],
    });
    expect(mockToast.showSuccess).toHaveBeenCalled();

    mockFacade.consolidateBuyGroups.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'No se pudo consolidar' },
    });
    component.openConsolidarModal(group);
    component.confirmWholesaleOrder();
    tick();
    expect(mockToast.showError).toHaveBeenCalledWith('No se pudo consolidar');

    mockFacade.updateBuyGroupStatus.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Fallo de estado' },
    });
    component.markAsShipped(group);
    tick();
    expect(mockToast.showError).toHaveBeenCalledWith('Fallo de estado');
  }));

  it('should close scanner and refresh groups when delivery is confirmed', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    mockFacade.listBuyGroups.calls.reset();

    component.startScanner();
    expect(component.scannerModalOpen()).toBeTrue();
    component.closeScannerModal();
    expect(component.scannerModalOpen()).toBeFalse();

    component.startScanner();
    component.onDeliveryConfirmed();
    tick();

    expect(component.scannerModalOpen()).toBeFalse();
    expect(mockFacade.listBuyGroups).toHaveBeenCalledWith({ nodeId: 'node-1' });
  }));
});
