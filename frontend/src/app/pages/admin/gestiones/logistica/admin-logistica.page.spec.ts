import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { AdminLogisticaPage } from './admin-logistica.page';
import { AppFacadeService } from '../../../../app-facade.service';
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
  let mockToast: jasmine.SpyObj<ToastService>;
  let mockNavCtrl: jasmine.SpyObj<NavController>;

  beforeEach(async () => {
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getNodos',
      'listBuyGroups',
      'consolidateBuyGroups',
      'updateBuyGroupStatus',
    ]);
    mockToast = jasmine.createSpyObj<ToastService>('ToastService', [
      'showSuccess',
      'showError',
    ]);
    mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    mockFacade.getNodos.and.resolveTo({ data: [getMockNodo()], error: null });
    mockFacade.listBuyGroups.and.resolveTo({ data: [], error: null });
    mockFacade.consolidateBuyGroups.and.resolveTo({ data: null, error: null });
    mockFacade.updateBuyGroupStatus.and.resolveTo({ data: null, error: null });

    await TestBed.configureTestingModule({
      imports: [AdminLogisticaPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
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

  it('should skip fetchGroups when no node is returned or selected', fakeAsync(() => {
    mockFacade.getNodos.and.resolveTo({ data: [], error: null });

    fixture.detectChanges();
    tick();

    expect(component.selectedNodeId()).toBe('');
    expect(mockFacade.listBuyGroups).not.toHaveBeenCalled();
    expect(component.isLoading()).toBeFalse();
  }));

  it('should handle nodo without id gracefully', fakeAsync(() => {
    mockFacade.getNodos.and.resolveTo({
      data: [getMockNodo({ id: undefined })],
      error: null,
    });

    fixture.detectChanges();
    tick();

    expect(component.selectedNodeId()).toBe('');
  }));

  it('should show toast error when listBuyGroups fails', fakeAsync(() => {
    mockFacade.listBuyGroups.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error al listar bultos' },
    });

    fixture.detectChanges();
    tick();

    expect(mockToast.showError).toHaveBeenCalledWith('Error al listar bultos');
    expect(component.isLoading()).toBeFalse();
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

  it('should change selected node, refetch groups, and navigate back', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    mockFacade.listBuyGroups.calls.reset();

    component.onNodeChange({ detail: { value: 'node-2' } });
    tick();

    expect(component.selectedNodeId()).toBe('node-2');
    expect(mockFacade.listBuyGroups).toHaveBeenCalledWith({ nodeId: 'node-2' });

    component.goBack();
    expect(mockNavCtrl.navigateBack).toHaveBeenCalledWith('/admin/gestiones');
  }));

  it('should build contextual actions for each buy group status', () => {
    const completedFull = component.getBultoActions(
      getMockGroup({ status: 'COMPLETED', unitsBought: 10, targetSize: 10 }),
    );
    expect(completedFull.map((a) => a.type)).toEqual(['cancel', 'consolidate']);

    const completedPartial = component.getBultoActions(
      getMockGroup({ status: 'COMPLETED', unitsBought: 5, targetSize: 10 }),
    );
    expect(completedPartial.map((a) => a.type)).toEqual(['cancel']);

    const processing = component.getBultoActions(getMockGroup({ status: 'PROCESSING_ORDER' }));
    expect(processing.map((a) => a.type)).toEqual(['cancel', 'ship']);

    const shipped = component.getBultoActions(getMockGroup({ status: 'SHIPPED' }));
    expect(shipped.map((a) => a.type)).toEqual(['receive']);

    expect(component.getBultoActions(getMockGroup({ status: 'OPEN' })).map((a) => a.type)).toEqual([
      'cancel',
    ]);
    expect(component.getBultoActions(getMockGroup({ status: 'FINALIZED' }))).toEqual([]);
    expect(component.getBultoActions(getMockGroup({ status: 'CANCELLED' }))).toEqual([]);
  });

  it('should expose canCancelGroup only for cancellable statuses and close detail modal when cancelling that group', fakeAsync(() => {
    expect(component.canCancelGroup(getMockGroup({ status: 'OPEN' }))).toBeTrue();
    expect(component.canCancelGroup(getMockGroup({ status: 'COMPLETED' }))).toBeTrue();
    expect(component.canCancelGroup(getMockGroup({ status: 'PROCESSING_ORDER' }))).toBeTrue();
    expect(component.canCancelGroup(getMockGroup({ status: 'SHIPPED' }))).toBeFalse();
    expect(component.canCancelGroup(getMockGroup({ status: 'READY_FOR_PICKUP' }))).toBeFalse();
    expect(component.canCancelGroup(getMockGroup({ status: 'FINALIZED' }))).toBeFalse();
    expect(component.canCancelGroup(getMockGroup({ status: 'CANCELLED' }))).toBeFalse();
    expect(component.canCancelGroup(null)).toBeFalse();

    const openGroup = getMockGroup({ id: 'g-open', status: 'OPEN' });
    spyOn(window, 'confirm').and.returnValue(true);
    component.openDetailModal(openGroup);
    expect(component.isDetailModalOpen()).toBeTrue();

    component.cancelGroup(openGroup);
    tick();

    expect(component.isDetailModalOpen()).toBeFalse();
    expect(component.selectedGroupForModal()).toBeNull();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-open', 'CANCELLED');
  }));

  it('should route every bulto action through handleBultoAction', fakeAsync(() => {
    const group = getMockGroup({ id: 'g-act', status: 'COMPLETED' });
    spyOn(window, 'confirm').and.returnValue(true);

    component.handleBultoAction({ type: 'view_detail', group });
    expect(component.isDetailModalOpen()).toBeTrue();
    expect(component.selectedGroupForModal()).toBe(group);
    component.closeDetailModal();
    expect(component.isDetailModalOpen()).toBeFalse();
    expect(component.selectedGroupForModal()).toBeNull();

    component.handleBultoAction({ type: 'consolidate', group });
    expect(component.isConsolidarModalOpen()).toBeTrue();
    expect(component.selectedGroupForModal()).toBe(group);
    component.closeConsolidarModal();
    expect(component.isConsolidarModalOpen()).toBeFalse();
    expect(component.selectedGroupForModal()).toBeNull();

    component.handleBultoAction({ type: 'ship', group });
    tick();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-act', 'SHIPPED');

    component.handleBultoAction({ type: 'receive', group });
    tick();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-act', 'READY_FOR_PICKUP');

    component.handleBultoAction({ type: 'cancel', group });
    tick();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-act', 'CANCELLED');

    component.handleBultoAction({ type: 'deliver', group });
    expect(component.scannerModalOpen()).toBeTrue();
    component.closeScannerModal();
    expect(component.scannerModalOpen()).toBeFalse();
  }));

  it('should consolidate wholesale order and handle both success and error', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    // No selected group -> no-op
    component.confirmWholesaleOrder();
    tick();
    expect(mockFacade.consolidateBuyGroups).not.toHaveBeenCalled();

    const group = getMockGroup({ id: 'g-cons' });
    component.openConsolidarModal(group);
    component.confirmWholesaleOrder();
    tick();

    expect(mockFacade.consolidateBuyGroups).toHaveBeenCalledWith({
      nodeId: 'node-1',
      groupIds: ['g-cons'],
    });
    expect(mockToast.showSuccess).toHaveBeenCalledWith('Pedido consolidado y ordenado al mayorista.');
    expect(component.isConsolidarModalOpen()).toBeFalse();

    mockFacade.consolidateBuyGroups.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'No se pudo consolidar' },
    });
    component.openConsolidarModal(group);
    component.confirmWholesaleOrder();
    tick();

    expect(mockToast.showError).toHaveBeenCalledWith('No se pudo consolidar');
    expect(component.isLoading()).toBeFalse();
  }));

  it('should skip cancellation when user dismisses confirm and handle status update error', fakeAsync(() => {
    const group = getMockGroup({ id: 'g-c' });
    spyOn(window, 'confirm').and.returnValue(false);
    component.cancelGroup(group);
    tick();
    expect(mockFacade.updateBuyGroupStatus).not.toHaveBeenCalled();

    mockFacade.updateBuyGroupStatus.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Fallo de estado' },
    });
    component.markAsShipped(group);
    tick();
    expect(mockToast.showError).toHaveBeenCalledWith('Fallo de estado');
    expect(component.isLoading()).toBeFalse();
  }));

  it('should close scanner and refresh groups when delivery is confirmed', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    mockFacade.listBuyGroups.calls.reset();

    component.startScanner();
    expect(component.scannerModalOpen()).toBeTrue();

    component.onDeliveryConfirmed();
    tick();

    expect(component.scannerModalOpen()).toBeFalse();
    expect(mockFacade.listBuyGroups).toHaveBeenCalledWith({ nodeId: 'node-1' });
  }));
});
