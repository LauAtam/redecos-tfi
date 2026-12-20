import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Html5Qrcode } from 'html5-qrcode';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../services/toast.service';
import {
  DeliveryScannerModalComponent,
  ReadyNeighborGroup,
} from './delivery-scanner-modal.component';

const getMockNeighbor = (overrides: Partial<ReadyNeighborGroup> = {}): ReadyNeighborGroup => ({
  profileId: 'prof-1',
  fullName: 'Juan Carlos Pérez',
  email: 'juan@redeco.test',
  orders: [
    {
      id: 'ord-1',
      productName: 'Yerba Mate',
      quantity: 2,
      status: 'READY_FOR_PICKUP',
    },
  ],
  ...overrides,
});

describe('DeliveryScannerModalComponent', () => {
  let component: DeliveryScannerModalComponent;
  let fixture: ComponentFixture<DeliveryScannerModalComponent>;
  let appFacadeSpy: jasmine.SpyObj<AppFacadeService>;
  let toastSpy: jasmine.SpyObj<ToastService>;

  beforeEach(async () => {
    appFacadeSpy = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getReadyOrders',
      'getClientPendingOrders',
      'getUserProfile',
      'confirmDelivery',
    ]);
    appFacadeSpy.getReadyOrders.and.resolveTo({ data: [getMockNeighbor()], error: null });
    appFacadeSpy.getClientPendingOrders.and.resolveTo({
      data: getMockNeighbor().orders,
      error: null,
    });
    appFacadeSpy.getUserProfile.and.resolveTo({
      user: {
        id: 'prof-1',
        email: 'juan@redeco.test',
        first_name: 'Juan',
        last_name: 'Pérez',
        role: 'CLIENTE',
      },
      error: null,
    });
    appFacadeSpy.confirmDelivery.and.resolveTo({ data: { ok: true }, error: null });

    toastSpy = jasmine.createSpyObj<ToastService>('ToastService', ['showError', 'showSuccess']);

    await TestBed.configureTestingModule({
      imports: [DeliveryScannerModalComponent],
      providers: [
        { provide: AppFacadeService, useValue: appFacadeSpy },
        { provide: ToastService, useValue: toastSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DeliveryScannerModalComponent);
    component = fixture.componentInstance;
    component.nodeId = 'node-1';
    fixture.detectChanges();
  });

  it('should fall back to manual neighbors list when camera element is unavailable on present', async () => {
    component.onModalPresented();
    await Promise.resolve();
    await Promise.resolve();

    expect(component.cameraError()).toContain('Escáner no disponible');
    expect(component.showManualList()).toBeTrue();
    expect(appFacadeSpy.getReadyOrders).toHaveBeenCalledWith('node-1');
    expect(component.readyNeighbors().length).toBe(1);
  });

  it('should handle camera start rejection and decoded QR callback', async () => {
    const readerEl = document.createElement('div');
    readerEl.id = 'test-qr-reader';
    document.body.appendChild(readerEl);
    component.readerElementId = 'test-qr-reader';

    try {
      const startSpy = spyOn(Html5Qrcode.prototype, 'start').and.rejectWith(new Error('No cam'));
      component.onModalPresented();
      await Promise.resolve();
      await Promise.resolve();
      expect(startSpy).toHaveBeenCalled();
      expect(component.cameraError()).toContain('No se pudo acceder a la cámara');

      await component.stopScanner();
    } finally {
      readerEl.remove();
    }
  });

  it('should stop and clear active scanner safely including error handling', async () => {
    const stopSpy = jasmine.createSpy('stop').and.resolveTo();
    const clearSpy = jasmine.createSpy('clear');
    (component as any).html5QrcodeScanner = {
      isScanning: true,
      stop: stopSpy,
      clear: clearSpy,
    };

    await component.stopScanner();
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect((component as any).html5QrcodeScanner).toBeNull();

    (component as any).html5QrcodeScanner = {
      isScanning: true,
      stop: jasmine.createSpy('stop').and.rejectWith(new Error('already stopped')),
      clear: jasmine.createSpy('clear'),
    };
    await component.ngOnDestroy();
    expect((component as any).html5QrcodeScanner).toBeNull();
  });

  it('should load manual neighbors error state and select neighbor manually', async () => {
    appFacadeSpy.getReadyOrders.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'Error de red' },
    });
    await component.loadManualNeighbors();
    expect(toastSpy.showError).toHaveBeenCalledWith('Error de red');

    await component.selectNeighborManually(getMockNeighbor());
    expect(component.deliveryStep()).toBe('checklist');
    expect(component.scannedClientProfile()?.first_name).toBe('Juan');
    expect(component.scannedClientProfile()?.last_name).toBe('Carlos Pérez');
    expect(component.selectedOrderIds()).toEqual(['ord-1']);

    await component.selectNeighborManually(getMockNeighbor({ fullName: '', orders: [] }));
    expect(component.scannedClientProfile()?.first_name).toBe('Vecino');
    expect(component.selectedOrderIds()).toEqual([]);
  });

  it('should handle valid and invalid QR payloads', async () => {
    const closedSpy = spyOn(component.closed, 'emit');

    await component.handleScannedQr('not-json');
    expect(toastSpy.showError).toHaveBeenCalledWith('Error al leer el código QR del cliente.');
    expect(closedSpy).toHaveBeenCalledTimes(1);

    await component.handleScannedQr(JSON.stringify({}));
    expect(toastSpy.showError).toHaveBeenCalledWith('Código QR no válido.');

    appFacadeSpy.getClientPendingOrders.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'Fallo pedidos' },
    });
    await component.handleScannedQr(JSON.stringify({ profileId: 'prof-1' }));
    expect(toastSpy.showError).toHaveBeenCalledWith('Fallo pedidos');

    appFacadeSpy.getClientPendingOrders.and.resolveTo({ data: [], error: null });
    await component.handleScannedQr(JSON.stringify({ profileId: 'prof-1' }));
    expect(toastSpy.showError).toHaveBeenCalledWith(
      'El cliente no tiene pedidos listos para retirar en este nodo.',
    );

    appFacadeSpy.getClientPendingOrders.and.resolveTo({
      data: getMockNeighbor().orders,
      error: null,
    });
    appFacadeSpy.getUserProfile.and.resolveTo({ user: null, error: null });
    await component.handleScannedQr(JSON.stringify({ profileId: 'prof-1' }));
    expect(component.scannedClientProfile()).toEqual({ id: 'prof-1', first_name: 'Vecino' });
    expect(component.deliveryStep()).toBe('checklist');

    appFacadeSpy.getUserProfile.and.resolveTo({
      user: {
        id: 'prof-1',
        email: 'juan@redeco.test',
        first_name: 'Juan',
        last_name: 'Pérez',
        role: 'CLIENTE',
      },
      error: null,
    });
    await component.handleScannedQr(JSON.stringify({ profileId: 'prof-1' }));
    expect(component.scannedClientProfile()?.last_name).toBe('Pérez');
  });

  it('should toggle order selection, validate PIN step, and confirm delivery', async () => {
    const deliveredSpy = spyOn(component.delivered, 'emit');
    await component.selectNeighborManually(getMockNeighbor());

    component.toggleOrderSelection('ord-1');
    expect(component.selectedOrderIds()).toEqual([]);
    component.goToPinStep();
    expect(toastSpy.showError).toHaveBeenCalledWith(
      'Seleccioná al menos un producto para entregar.',
    );

    component.toggleOrderSelection('ord-1');
    component.goToPinStep();
    expect(component.deliveryStep()).toBe('pin');

    component.pinControl.setValue('12');
    await component.submitPin();
    expect(toastSpy.showError).toHaveBeenCalledWith('Ingresá el PIN de 6 dígitos del cliente.');

    component.pinControl.setValue('123456');
    appFacadeSpy.confirmDelivery.and.resolveTo({
      data: null,
      error: { code: 'api/400', message: 'PIN inválido' },
    });
    await component.submitPin();
    expect(toastSpy.showError).toHaveBeenCalledWith('PIN inválido');
    expect(component.deliveryStep()).toBe('pin');

    appFacadeSpy.confirmDelivery.and.resolveTo({ data: { ok: true }, error: null });
    await component.submitPin();
    expect(toastSpy.showSuccess).toHaveBeenCalledWith('¡Pedidos entregados con éxito!');
    expect(deliveredSpy).toHaveBeenCalledTimes(1);
    expect(component.deliveryStep()).toBe('scan');

    component.scannedClientProfile.set(null);
    component.pinControl.setValue('123456');
    await component.submitPin();
    expect(appFacadeSpy.confirmDelivery).toHaveBeenCalledTimes(2);

    const dismissSpy = jasmine.createSpy('dismiss');
    component.modal = { dismiss: dismissSpy } as any;
    component.dismissModal();
    expect(dismissSpy).toHaveBeenCalledTimes(1);

    const closedSpy = spyOn(component.closed, 'emit');
    component.modal = undefined;
    component.dismissModal();
    await Promise.resolve();
    expect(closedSpy).toHaveBeenCalledTimes(1);
  });
});
