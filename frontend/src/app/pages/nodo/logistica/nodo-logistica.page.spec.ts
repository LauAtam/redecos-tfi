import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { signal, WritableSignal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { NodoLogisticaPage } from './nodo-logistica.page';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../../core/services/toast.service';
import { BuyGroup, Profile } from '../../../core/models/auth.models';

const getMockNodoUser = (overrides?: Partial<Profile>): Profile => ({
  id: 'nodo-1',
  email: 'nodo@redeco.test',
  first_name: 'Carlos',
  last_name: 'Ruiz',
  role: 'NODO',
  default_node_id: 'node-1',
  ...overrides,
});

const getMockGroup = (overrides?: Partial<BuyGroup>): BuyGroup => ({
  id: 'group-1',
  productId: 'prod-1',
  nodeId: 'node-1',
  status: 'SHIPPED',
  targetSize: 10,
  createdAt: '2026-12-19T10:00:00Z',
  unitsBought: 10,
  unitsLeft: 0,
  progress: 100,
  ...overrides,
});

describe('NodoLogisticaPage', () => {
  let component: NodoLogisticaPage;
  let fixture: ComponentFixture<NodoLogisticaPage>;
  let currentUserSignal: WritableSignal<Profile | null>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let mockToast: jasmine.SpyObj<ToastService>;

  beforeEach(async () => {
    currentUserSignal = signal<Profile | null>(getMockNodoUser());
    mockFacade = jasmine.createSpyObj<AppFacadeService>(
      'AppFacadeService',
      ['getNodeDashboardStats', 'listBuyGroups', 'updateBuyGroupStatus'],
      { currentUser: currentUserSignal },
    );
    mockToast = jasmine.createSpyObj<ToastService>('ToastService', ['showSuccess', 'showError']);
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    mockFacade.getNodeDashboardStats.and.resolveTo({
      data: { node: { name: 'Nodo Centro', address: 'Av. Colón 100', manager_name: 'Carlos' } },
      error: null,
    });
    mockFacade.listBuyGroups.and.resolveTo({ data: [], error: null });
    mockFacade.updateBuyGroupStatus.and.resolveTo({ data: null, error: null });

    await TestBed.configureTestingModule({
      imports: [NodoLogisticaPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: ToastService, useValue: mockToast },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NodoLogisticaPage);
    component = fixture.componentInstance;
  });

  it('should load node metadata and buy groups on init', fakeAsync(() => {
    const groups = [getMockGroup({ id: 'g-1', status: 'SHIPPED' })];
    mockFacade.listBuyGroups.and.resolveTo({ data: groups, error: null });

    fixture.detectChanges();
    tick();

    expect(component.selectedNodeId()).toBe('node-1');
    expect(component.nodeName()).toBe('Nodo Centro');
    expect(component.buyGroups()).toEqual(groups);
    expect(component.isLoading()).toBeFalse();
  }));

  it('should open the tab requested through the ?tab query param', async () => {
    await TestBed.inject(Router).navigate([], { queryParams: { tab: 'pickup' } });

    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.activeTab()).toBe('pickup');
  });

  it('should fall back to shipping when the ?tab query param is unknown', async () => {
    await TestBed.inject(Router).navigate([], { queryParams: { tab: 'hacked' } });

    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.activeTab()).toBe('shipping');
  });

  it('should skip fetchGroups when user has no default_node_id', fakeAsync(() => {
    currentUserSignal.set(null);
    mockFacade.getNodeDashboardStats.and.resolveTo({ data: null, error: null });

    fixture.detectChanges();
    tick();

    expect(component.selectedNodeId()).toBe('');
    expect(component.nodeName()).toBe('');
    expect(mockFacade.listBuyGroups).not.toHaveBeenCalled();
  }));

  it('should show toast error when listBuyGroups fails', fakeAsync(() => {
    mockFacade.listBuyGroups.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error al cargar bultos del nodo' },
    });

    fixture.detectChanges();
    tick();

    expect(mockToast.showError).toHaveBeenCalledWith('Error al cargar bultos del nodo');
    expect(component.isLoading()).toBeFalse();
  }));

  it('should filter buy groups across shipping, pickup, finalized, and unknown tabs', () => {
    component.buyGroups.set([
      getMockGroup({ id: 'ship', status: 'SHIPPED' }),
      getMockGroup({ id: 'pickup', status: 'READY_FOR_PICKUP' }),
      getMockGroup({ id: 'fin', status: 'FINALIZED' }),
      getMockGroup({ id: 'canc', status: 'CANCELLED' }),
    ]);

    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['ship']);

    component.onTabChange({ detail: { value: 'pickup' } });
    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['pickup']);

    component.onTabChange({ detail: { value: 'finalized' } });
    expect(component.filteredBuyGroups().map((g) => g.id)).toEqual(['fin', 'canc']);

    component.activeTab.set('invalid' as 'shipping');
    expect(component.filteredBuyGroups()).toEqual([]);
  });

  it('should return receive action only for SHIPPED groups', () => {
    const actions = component.getBultoActions(getMockGroup({ status: 'SHIPPED' }));
    expect(actions.map((a) => a.type)).toEqual(['receive']);

    expect(component.getBultoActions(getMockGroup({ status: 'READY_FOR_PICKUP' }))).toEqual([]);
  });

  it('should handle view_detail, receive, and deliver actions and update status errors', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    const group = getMockGroup({ id: 'g-ship' });

    component.handleBultoAction({ type: 'view_detail', group });
    expect(component.isDetailModalOpen()).toBeTrue();
    expect(component.selectedGroupForModal()).toBe(group);
    component.closeDetailModal();
    expect(component.isDetailModalOpen()).toBeFalse();
    expect(component.selectedGroupForModal()).toBeNull();

    component.handleBultoAction({ type: 'deliver', group });
    expect(component.scannerModalOpen()).toBeTrue();
    component.closeScannerModal();
    expect(component.scannerModalOpen()).toBeFalse();

    mockFacade.listBuyGroups.calls.reset();
    component.handleBultoAction({ type: 'receive', group });
    tick();
    expect(mockFacade.updateBuyGroupStatus).toHaveBeenCalledWith('g-ship', 'READY_FOR_PICKUP');
    expect(mockToast.showSuccess).toHaveBeenCalled();
    expect(mockFacade.listBuyGroups).toHaveBeenCalledWith({ nodeId: 'node-1' });

    mockFacade.updateBuyGroupStatus.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error al recibir' },
    });
    component.markAsReceived(group);
    tick();
    expect(mockToast.showError).toHaveBeenCalledWith('Error al recibir');
    expect(component.isLoading()).toBeFalse();
  }));

  it('should close scanner modal and reload groups on delivery confirmed', fakeAsync(() => {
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
