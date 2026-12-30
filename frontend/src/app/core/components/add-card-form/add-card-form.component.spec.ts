import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../services/toast.service';
import { Profile, UserCard } from '../../models/auth.models';
import { AddCardFormComponent } from './add-card-form.component';

const getMockProfile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'u-1',
  email: 'ana@redeco.test',
  first_name: 'Ana',
  last_name: 'Gómez',
  role: 'CLIENTE',
  ...overrides,
});

const getMockCard = (overrides: Partial<UserCard> = {}): UserCard => ({
  id: 'card-1',
  profile_id: 'u-1',
  card_id: 'mp-1',
  last_four: '4242',
  brand: 'visa',
  expiration_mo: 8,
  expiration_yr: 2032,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const fillValidCardForm = (component: AddCardFormComponent, overrides: Record<string, string> = {}) => {
  component.cardForm.setValue({
    cardholderName: 'Ana Gómez',
    cardNumber: '4517 6000 0000 4242',
    cardExpiration: '08/35',
    securityCode: '123',
    docType: 'DNI',
    docNumber: '35123456',
    cardholderEmail: 'ana@redeco.test',
    ...overrides,
  });
};

describe('AddCardFormComponent', () => {
  let component: AddCardFormComponent;
  let fixture: ComponentFixture<AddCardFormComponent>;
  let currentUserSubject: BehaviorSubject<Profile | null>;
  let appFacadeSpy: {
    currentUser$: ReturnType<BehaviorSubject<Profile | null>['asObservable']>;
    addSavedCard: jasmine.Spy;
  };
  let toastSpy: jasmine.SpyObj<ToastService>;
  let createCardTokenSpy: jasmine.Spy;
  let originalMercadoPago: unknown;

  beforeEach(async () => {
    originalMercadoPago = (window as any).MercadoPago;
    createCardTokenSpy = jasmine.createSpy('createCardToken').and.resolveTo({ id: 'tok-card-1' });
    (window as any).MercadoPago = class MockMercadoPago {
      createCardToken = createCardTokenSpy;
    };

    currentUserSubject = new BehaviorSubject<Profile | null>(getMockProfile());
    appFacadeSpy = {
      currentUser$: currentUserSubject.asObservable(),
      addSavedCard: jasmine.createSpy('addSavedCard').and.resolveTo({ data: getMockCard(), error: null }),
    };
    toastSpy = jasmine.createSpyObj<ToastService>('ToastService', ['showError', 'showSuccess']);

    await TestBed.configureTestingModule({
      imports: [AddCardFormComponent],
      providers: [
        { provide: AppFacadeService, useValue: appFacadeSpy },
        { provide: ToastService, useValue: toastSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AddCardFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    (window as any).MercadoPago = originalMercadoPago;
  });

  it('should patch cardholder fields from currentUser$ and default name to Titular when blank', () => {
    expect(component.cardholderName).toBe('Ana Gómez');
    expect(component.cardForm.get('cardholderEmail')?.value).toBe('ana@redeco.test');

    currentUserSubject.next(getMockProfile({ first_name: '', last_name: '', email: '' }));
    expect(component.cardholderName).toBe('Titular');

    currentUserSubject.next(null);
    expect(component.cardholderName).toBe('Titular');
  });

  it('should format card number, expiration, CVV, and document inputs', () => {
    const cardEvent = { target: { value: '45176000a00004242' } };
    component.onCardNumberInput(cardEvent);
    expect(component.cardNumber).toBe('4517 6000 0000 4242');

    const expShortEvent = { target: { value: '08' } };
    component.onCardExpirationInput(expShortEvent);
    expect(component.cardExpiration).toBe('08');

    const expFullEvent = { target: { value: '083599' } };
    component.onCardExpirationInput(expFullEvent);
    expect(component.cardExpiration).toBe('08/35');

    const cvvEvent = { target: { value: '12ab3' } };
    component.onCvvInput(cvvEvent);
    expect(component.cardForm.get('securityCode')?.value).toBe('123');

    const docEvent = { target: { value: '35.123.456' } };
    component.onDocNumberInput(docEvent);
    expect(component.cardForm.get('docNumber')?.value).toBe('35123456');
  });

  it('should reject missing or invalid card form values before tokenizing', async () => {
    component.cardForm.patchValue({ cardNumber: '' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe('Todos los campos son obligatorios.');

    fillValidCardForm(component, { cardNumber: '1234' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe('El número de tarjeta debe tener 15 o 16 dígitos.');

    fillValidCardForm(component, { cardExpiration: '8/35' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe(
      'La fecha de vencimiento debe estar en formato MM/AA (ej: 08/30).',
    );

    fillValidCardForm(component, { cardExpiration: '13/35' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe('El mes de vencimiento debe estar entre 01 y 12.');

    fillValidCardForm(component, { cardExpiration: '01/20' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe('La tarjeta ingresada está vencida.');

    fillValidCardForm(component, { securityCode: '12' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe(
      'El código de seguridad (CVV) debe tener 3 o 4 dígitos.',
    );

    fillValidCardForm(component, { docNumber: '1234' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe(
      'El número de documento debe tener entre 6 y 10 dígitos numéricos.',
    );

    expect(createCardTokenSpy).not.toHaveBeenCalled();
  });

  it('should handle missing SDK, SDK constructor error, and token generation failure', async () => {
    spyOn(console, 'error');
    (component as any).mpInstance = undefined;
    (window as any).MercadoPago = undefined;

    fillValidCardForm(component);
    await component.saveNewCard();
    expect(component.isSavingCard()).toBeFalse();
    expect(toastSpy.showError).toHaveBeenCalled();

    (window as any).MercadoPago = class FailingMercadoPago {
      constructor() {
        throw new Error('SDK init failed');
      }
    };
    expect(component.getMercadoPagoInstance()).toBeUndefined();
    expect(console.error).toHaveBeenCalled();

    (window as any).MercadoPago = class NullTokenMercadoPago {
      createCardToken = jasmine.createSpy('createCardToken').and.resolveTo({});
    };
    await component.saveNewCard();
    expect(component.saveCardError).toBe(
      'No se pudo registrar la tarjeta. Verificá los datos ingresados.',
    );
  });

  it('should save card token and emit cardSaved on success, or show error on backend failure', async () => {
    const savedEmitSpy = spyOn(component.cardSaved, 'emit');
    const mockCard = getMockCard();
    fillValidCardForm(component);

    await component.saveNewCard();
    expect(createCardTokenSpy).toHaveBeenCalledWith(
      jasmine.objectContaining({
        cardNumber: '4517600000004242',
        cardExpirationMonth: '08',
        cardExpirationYear: '2035',
        securityCode: '123',
        identificationType: 'DNI',
        identificationNumber: '35123456',
      }),
    );
    expect(appFacadeSpy.addSavedCard).toHaveBeenCalledWith('tok-card-1');
    expect(toastSpy.showSuccess).toHaveBeenCalledWith('Tarjeta guardada exitosamente.');
    expect(savedEmitSpy).toHaveBeenCalledWith(mockCard);

    appFacadeSpy.addSavedCard.and.resolveTo({
      data: null,
      error: { code: 'api/400', message: 'Tarjeta rechazada' },
    });
    await component.saveNewCard();
    expect(component.saveCardError).toBe('Tarjeta rechazada');
    expect(toastSpy.showError).toHaveBeenCalledWith('Tarjeta rechazada');
  });
});
