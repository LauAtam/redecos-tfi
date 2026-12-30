import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../services/toast.service';
import { BuyGroup, Producto, Profile, UserCard } from '../../models/auth.models';
import { ProductModalComponent } from './product-modal.component';

const getMockProducto = (overrides: Partial<Producto> = {}): Producto => ({
  id: 'prod-1',
  name: 'YERBA MATE PREMIUM',
  price: 2500,
  bulk_size: 4,
  ...overrides,
});

const getMockBuyGroup = (overrides: Partial<BuyGroup> = {}): BuyGroup => ({
  id: 'grp-1',
  productId: 'prod-1',
  nodeId: 'node-1',
  status: 'OPEN',
  targetSize: 4,
  createdAt: '2026-01-01T10:00:00.000Z',
  unitsBought: 2,
  unitsLeft: 2,
  progress: 50,
  ...overrides,
});

const getMockUserCard = (overrides: Partial<UserCard> = {}): UserCard => ({
  id: 'card-1',
  profile_id: 'u-1',
  card_id: 'mp-card-1',
  last_four: '4242',
  brand: 'visa',
  expiration_mo: 8,
  expiration_yr: 2032,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const getMockProfile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'u-1',
  email: 'vecino@redeco.test',
  first_name: 'Ana',
  last_name: 'Gómez',
  role: 'CLIENTE',
  ...overrides,
});

describe('ProductModalComponent', () => {
  let component: ProductModalComponent;
  let fixture: ComponentFixture<ProductModalComponent>;
  let appFacadeSpy: {
    currentUser$: BehaviorSubject<Profile | null>;
    currentUserValue: Profile | null;
    listSavedCards: jasmine.Spy;
    joinOrCreateBuyGroup: jasmine.Spy;
  };
  let toastSpy: jasmine.SpyObj<ToastService>;
  let createCardTokenSpy: jasmine.Spy;
  let originalMercadoPago: unknown;

  beforeEach(async () => {
    appFacadeSpy = {
      currentUser$: new BehaviorSubject<Profile | null>(getMockProfile()),
      currentUserValue: getMockProfile(),
      listSavedCards: jasmine.createSpy('listSavedCards').and.resolveTo({
        data: [getMockUserCard()],
        error: null,
      }),
      joinOrCreateBuyGroup: jasmine.createSpy('joinOrCreateBuyGroup').and.resolveTo({
        data: { id: 'ord-1' },
        error: null,
      }),
    };
    toastSpy = jasmine.createSpyObj<ToastService>('ToastService', ['showError', 'showSuccess']);
    originalMercadoPago = (window as any).MercadoPago;
    createCardTokenSpy = jasmine.createSpy('createCardToken').and.resolveTo({ id: 'tok-mp-1' });
    (window as any).MercadoPago = class {
      fields = {
        create: () => ({ on: () => undefined, mount: () => undefined, unmount: () => undefined }),
        createCardToken: createCardTokenSpy,
      };
    };

    await TestBed.configureTestingModule({
      imports: [ProductModalComponent],
      providers: [
        { provide: AppFacadeService, useValue: appFacadeSpy },
        { provide: ToastService, useValue: toastSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProductModalComponent);
    component = fixture.componentInstance;
    component.product = getMockProducto();
    component.nodeId = 'node-1';
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as any).MP_DEVICE_SESSION_ID;
    (window as any).MercadoPago = originalMercadoPago;
  });

  it('should initialize modal and load saved cards on input change, including empty and error paths', async () => {
    component.isOpen = true;
    await component.ngOnChanges({
      isOpen: new SimpleChange(false, true, false),
    });

    expect(component.buyQuantity()).toBe(1);
    expect(component.savedCards().length).toBe(1);
    expect(component.useSavedCard()).toBeTrue();

    appFacadeSpy.listSavedCards.and.resolveTo({ data: [], error: null });
    await component.loadSavedCards();
    expect(component.selectedCard()).toBeNull();
    expect(component.useSavedCard()).toBeFalse();

    spyOn(console, 'warn');
    appFacadeSpy.listSavedCards.and.rejectWith(new Error('offline'));
    await component.loadSavedCards();
    expect(component.savedCards()).toEqual([]);
    expect(console.warn).toHaveBeenCalled();
  });

  it('should manage quantity bounds based on active group or product bulk size', () => {
    expect(component.maxQuantity()).toBe(4);
    component.incrementQuantity();
    component.incrementQuantity();
    component.incrementQuantity();
    component.incrementQuantity();
    expect(component.buyQuantity()).toBe(4);

    component.decrementQuantity();
    expect(component.buyQuantity()).toBe(3);

    component.buyQuantity.set(1);
    component.decrementQuantity();
    expect(component.buyQuantity()).toBe(1);

    component.activeGroupInput = getMockBuyGroup({ unitsLeft: 2 });
    expect(component.maxQuantity()).toBe(2);

    component.activeGroupInput = null;
    expect(component.activeGroup()).toBeNull();
  });

  it('should validate nodeId, selected card, and CVV before confirming payment', async () => {
    component.product = null;
    await component.confirmAndPay();
    expect(appFacadeSpy.joinOrCreateBuyGroup).not.toHaveBeenCalled();

    component.product = getMockProducto();
    component.nodeId = null;
    await component.confirmAndPay();
    expect(toastSpy.showError).toHaveBeenCalledWith(
      'Debes seleccionar un punto de retiro para unirte a un grupo de compra.',
    );

    component.nodeId = 'node-1';
    component.useSavedCard.set(true);
    component.selectedCard.set(null);
    await component.confirmAndPay();
    expect(component.paymentError).toBe('Seleccioná una tarjeta guardada para continuar.');

    component.selectedCard.set(getMockUserCard());
    createCardTokenSpy.and.rejectWith([{ field: 'securityCode', message: 'required' }]);
    spyOn(console, 'error');
    await component.confirmAndPay();
    expect(component.paymentError).toBe('Revisá el código de seguridad (CVV).');
    expect(appFacadeSpy.joinOrCreateBuyGroup).not.toHaveBeenCalled();
  });

  it('should tokenize saved debit and credit cards, handle token failure, and process cash payment', async () => {
    const purchaseSpy = spyOn(component.purchaseSuccess, 'emit');
    const closedSpy = spyOn(component.closed, 'emit');
    spyOn(console, 'log');
    spyOn(console, 'error');

    (window as any).MP_DEVICE_SESSION_ID = 'device-session-123';
    component.useSavedCard.set(true);
    component.selectedCard.set(getMockUserCard({ brand: 'maestro' }));
    await component.confirmAndPay();

    expect(createCardTokenSpy).toHaveBeenCalledOnceWith({ cardId: 'mp-card-1' });
    expect(appFacadeSpy.joinOrCreateBuyGroup).toHaveBeenCalledWith(
      jasmine.objectContaining({
        paymentToken: 'tok-mp-1',
        paymentMethodId: 'maestro',
        paymentTypeId: 'debit_card',
        savedCardId: 'card-1',
        deviceId: 'device-session-123',
      }),
    );
    expect(toastSpy.showSuccess).toHaveBeenCalledWith('¡Reserva confirmada exitosamente!');
    expect(purchaseSpy).toHaveBeenCalledTimes(1);
    expect(closedSpy).toHaveBeenCalledTimes(1);

    createCardTokenSpy.and.rejectWith({ message: 'network error' });
    await component.confirmAndPay();
    expect(component.paymentError).toBe(
      'No se pudo validar el código de seguridad con Mercado Pago.',
    );

    component.useSavedCard.set(false);
    appFacadeSpy.joinOrCreateBuyGroup.and.resolveTo({
      data: null,
      error: { code: 'api/409', message: 'Sin cupo' },
    });
    await component.confirmAndPay();
    expect(component.paymentError).toBe('Sin cupo');
    expect(toastSpy.showError).toHaveBeenCalledWith('Sin cupo');
  });

  it('should cover formatting helpers, card selection, and add-card modal lifecycle', async () => {
    component.useSavedCard.set(true);

    expect(component.formatProductName(undefined)).toBe('');
    expect(component.formatProductName('  YERBA MATE  ')).toBe('Yerba mate');
    expect(component.getRemainingTimeText('2026-01-01T10:00:00.000Z')).toMatch(
      /^(Cierra en \d{2}:\d{2} Hs|Cierra ahora)$/,
    );
    expect(component.formatCardOptionText(getMockUserCard())).toBe(
      'VISA terminado en 4242 (vence 8/2032)',
    );

    const card1 = getMockUserCard({ id: 'card-1', last_four: '4242' });
    const card2 = getMockUserCard({ id: 'card-2', last_four: '1111' });
    component.savedCards.set([card1, card2]);
    component.onSelectedCardIdChange('card-2');
    expect(component.selectedCard()?.id).toBe('card-2');
    component.onSelectedCardIdChange('unknown');
    expect(component.selectedCard()).toBeNull();
    expect(component.useSavedCard()).toBeFalse();

    component.openAddCardModal();
    expect(component.isAddCardModalOpen()).toBeTrue();
    appFacadeSpy.listSavedCards.and.resolveTo({ data: [card1, card2], error: null });
    await component.onCardSaved({ last_four: '1111' });
    expect(component.isAddCardModalOpen()).toBeFalse();
    expect(component.selectedCard()?.id).toBe('card-2');
  });
});
