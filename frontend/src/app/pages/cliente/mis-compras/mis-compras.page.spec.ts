import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavController } from '@ionic/angular/standalone';
import { MisComprasPage } from './mis-compras.page';
import { AppFacadeService } from '../../../app-facade.service';
import { GroupOrder, Profile } from '../../../core/models/auth.models';

const getMockUser = (overrides?: Partial<Profile>): Profile => ({
  id: 'profile-1',
  email: 'cliente@redeco.test',
  first_name: 'Juan',
  last_name: 'López',
  role: 'CLIENTE',
  ...overrides,
});

const getMockOrder = (overrides?: Partial<GroupOrder>): GroupOrder => ({
  id: 'order-1',
  group_id: 'group-1',
  profile_id: 'profile-1',
  quantity: 2,
  unit_price: 1500,
  status: 'PAYMENT_HELD',
  created_at: '2026-12-10T10:00:00.000Z',
  group: {
    id: 'group-1',
    status: 'OPEN',
    target_size: 12,
    product: { id: 'prod-1', name: 'LECHE ENTERA', price: 1500, bulk_size: 12 },
    node: { id: 'node-1', name: 'Nodo Centro', address: 'Av. Colón 100', manager_name: 'Ana' },
  },
  ...overrides,
});

describe('MisComprasPage', () => {
  let component: MisComprasPage;
  let fixture: ComponentFixture<MisComprasPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let currentUserRef: { value: Profile | null };

  beforeEach(async () => {
    currentUserRef = { value: getMockUser() };
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getMyOrders',
      'generateWithdrawalOtp',
    ]);
    Object.defineProperty(mockFacade, 'currentUserValue', {
      get: () => currentUserRef.value,
      configurable: true,
    });
    mockFacade.getMyOrders.and.resolveTo({ data: [], error: null });
    mockFacade.generateWithdrawalOtp.and.resolveTo({ data: null, error: null });

    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [MisComprasPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MisComprasPage);
    component = fixture.componentInstance;
  });

  it('should render an accessible skeleton while orders load', () => {
    mockFacade.getMyOrders.and.returnValue(new Promise(() => {}));
    fixture.detectChanges();

    const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
    expect(component.isLoading).toBeTrue();
    expect(status?.getAttribute('aria-label')).toBe('Cargando tus compras');
    expect(status?.children.length).toBe(4);
  });

  it('should load orders on init and map uiState for each order', fakeAsync(() => {
    mockFacade.getMyOrders.and.resolveTo({
      data: [
        getMockOrder({ id: 'o-1', status: 'PAYMENT_HELD' }),
        getMockOrder({
          id: 'o-2',
          status: 'CONFIRMED',
          group: { id: 'g-2', status: 'READY_FOR_PICKUP', target_size: 6 },
        }),
      ],
      error: null,
    });

    fixture.detectChanges();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBeNull();
    expect(component.orders().length).toBe(2);
    expect(component.orders()[0].uiState.label).toBe('Pago Retenido');
    expect(component.orders()[1].uiState.label).toBe('Listo para retirar');
    expect(component.hasOrdersReadyForPickup()).toBeTrue();
    expect(component.readyForPickupCount()).toBe(1);
  }));

  it('should handle getMyOrders error with message and fallback message', fakeAsync(() => {
    mockFacade.getMyOrders.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Fallo al traer pedidos' },
    });

    fixture.detectChanges();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBe('Fallo al traer pedidos');

    mockFacade.getMyOrders.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: '' },
    });
    component.loadOrders();
    tick();

    expect(component.errorMessage).toBe('Error al cargar tus compras.');
  }));

  it('should treat null data on getMyOrders success as empty list', fakeAsync(() => {
    mockFacade.getMyOrders.and.resolveTo({ data: null, error: null });

    component.loadOrders();
    tick();

    expect(component.orders()).toEqual([]);
  }));

  it('should filter active vs history orders correctly when switching segments', fakeAsync(() => {
    mockFacade.getMyOrders.and.resolveTo({
      data: [
        getMockOrder({ id: 'held', status: 'PAYMENT_HELD', group: { id: 'g1', status: 'OPEN', target_size: 6 } }),
        getMockOrder({ id: 'confirmed-open', status: 'CONFIRMED', group: { id: 'g2', status: 'SHIPPED', target_size: 6 } }),
        getMockOrder({ id: 'confirmed-done', status: 'CONFIRMED', group: { id: 'g3', status: 'FINALIZED', target_size: 6 } }),
        getMockOrder({ id: 'confirmed-cancelled', status: 'CONFIRMED', group: { id: 'g4', status: 'CANCELLED', target_size: 6 } }),
        getMockOrder({ id: 'finalized', status: 'FINALIZED', group: { id: 'g5', status: 'FINALIZED', target_size: 6 } }),
        getMockOrder({ id: 'cancelled', status: 'CANCELLED', group: { id: 'g6', status: 'OPEN', target_size: 6 } }),
        getMockOrder({ id: 'pending', status: 'PENDING', group: undefined }),
      ],
      error: null,
    });

    fixture.detectChanges();
    tick();

    expect(component.hasOrdersReadyForPickup()).toBeFalse();
    expect(component.readyForPickupCount()).toBe(0);
    expect(component.filteredOrders().map((o) => o.id)).toEqual(['held', 'confirmed-open']);

    component.onSegmentChanged({ detail: { value: 'history' } });
    expect(component.selectedSegment()).toBe('history');
    expect(component.filteredOrders().map((o) => o.id)).toEqual([
      'confirmed-done',
      'confirmed-cancelled',
      'finalized',
      'cancelled',
    ]);
  }));

  it('should format product names safely', () => {
    expect(component.formatProductName(undefined)).toBe('');
    expect(component.formatProductName('')).toBe('');
    expect(component.formatProductName('  aRROZ integral  ')).toBe('Arroz integral');
  });

  it('should calculate uiState badges and popover copy for every order and group status', () => {
    expect(
      component.calculateOrderUiState(
        getMockOrder({ status: 'CONFIRMED', group: { id: 'g1', status: 'FINALIZED', target_size: 6 } }),
      ),
    ).toEqual(jasmine.objectContaining({ label: 'Entregada', popoverTitle: 'Compra entregada' }));

    expect(
      component.calculateOrderUiState(getMockOrder({ status: 'FINALIZED', group: undefined })),
    ).toEqual(jasmine.objectContaining({ label: 'Entregada', icon: 'checkmark-circle-outline' }));

    const readyState = component.calculateOrderUiState(
      getMockOrder({ status: 'CONFIRMED', group: { id: 'g2', status: 'READY_FOR_PICKUP', target_size: 6 } }),
    );
    expect(readyState.label).toBe('Listo para retirar');
    expect(readyState.popoverText).toContain('tu Nodo');

    const cancelledState = component.calculateOrderUiState(
      getMockOrder({ status: 'CANCELLED', group: { id: 'g3', status: 'OPEN', target_size: 6 } }),
    );
    expect(cancelledState.label).toBe('Cancelada');
    expect(cancelledState.popoverTitle).toBe('Compra anulada');

    const confirmedState = component.calculateOrderUiState(
      getMockOrder({
        status: 'CONFIRMED',
        group: {
          id: 'g4',
          status: 'PROCESSING_ORDER',
          target_size: 6,
          node: { id: 'n1', name: 'Nodo Norte', address: 'Dir', manager_name: 'Luis' },
        },
      }),
    );
    expect(confirmedState.label).toBe('Confirmada');
    expect(confirmedState.popoverText).toContain('Nodo Norte');

    const heldState = component.calculateOrderUiState(getMockOrder({ status: 'PAYMENT_HELD' }));
    expect(heldState.label).toBe('Pago Retenido');
    expect(heldState.popoverTitle).toBe('Pre-autorización activa');

    const pendingState = component.calculateOrderUiState(getMockOrder({ status: 'PENDING' }));
    expect(pendingState.label).toBe('Pendiente');
    expect(pendingState.popoverTitle).toBe('Pago pendiente');
  });

  it('should open withdrawal modal and compute QR payload without exposing PIN', fakeAsync(() => {
    const otpSession = { expiresAt: '2026-12-19T12:00:00Z' };
    mockFacade.generateWithdrawalOtp.and.resolveTo({ data: otpSession, error: null });

    expect(component.qrPayload()).toBe('');

    component.openWithdrawalModal();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.qrModalOpen).toBeTrue();
    expect(component.withdrawalSession()).toEqual(otpSession);
    expect(component.qrPayload()).toBe(JSON.stringify({ profileId: 'profile-1' }));

    component.closeQrModal();
    expect(component.withdrawalSession()).toBeNull();
    expect(component.qrModalOpen).toBeFalse();
    expect(component.qrPayload()).toBe('');

    // Re-open with no current user -> qrPayload must remain empty
    currentUserRef.value = null;
    component.withdrawalSession.set(otpSession);
    expect(component.qrPayload()).toBe('');
  }));

  it('should set errorMessage and keep modal closed when generateWithdrawalOtp fails', fakeAsync(() => {
    mockFacade.generateWithdrawalOtp.and.resolveTo({
      data: null,
      error: { code: 'OTP_ERR', message: 'No tenés pedidos listos' },
    });

    component.openWithdrawalModal();
    tick();

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBe('No tenés pedidos listos');
    expect(component.qrModalOpen).toBeFalse();
    expect(component.withdrawalSession()).toBeNull();
  }));
});
