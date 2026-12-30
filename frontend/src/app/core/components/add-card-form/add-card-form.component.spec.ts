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
      fields = {
        create: () => ({ on: () => undefined, mount: () => undefined, unmount: () => undefined }),
        createCardToken: createCardTokenSpy,
      };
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

  it('should keep only digits in the document input', () => {
    component.onDocNumberInput({ target: { value: '35.123.456' } });
    expect(component.cardForm.get('docNumber')?.value).toBe('35123456');
  });

  it('should never hold card data in the application form', () => {
    expect(Object.keys(component.cardForm.controls)).toEqual([
      'cardholderName',
      'docType',
      'docNumber',
      'cardholderEmail',
    ]);
  });

  it('should reject missing or invalid values before tokenizing', async () => {
    fillValidCardForm(component, { docNumber: '' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe('Todos los campos son obligatorios.');

    fillValidCardForm(component, { docNumber: '1234' });
    await component.saveNewCard();
    expect(component.saveCardError).toBe(
      'El número de documento debe tener entre 6 y 10 dígitos numéricos.',
    );

    expect(createCardTokenSpy).not.toHaveBeenCalled();
  });

  it('should tell the user which secure field the SDK rejected', async () => {
    spyOn(console, 'error');
    fillValidCardForm(component);

    for (const [field, message] of [
      ['cardNumber', 'Revisá el número de tarjeta.'],
      ['expirationMonth', 'Revisá la fecha de vencimiento (MM/AA).'],
      ['securityCode', 'Revisá el código de seguridad (CVV).'],
    ]) {
      createCardTokenSpy.and.rejectWith([{ field, message: 'invalid' }]);
      await component.saveNewCard();
      expect(component.saveCardError).toBe(message);
      expect(component.isSavingCard()).toBeFalse();
    }
    expect(appFacadeSpy.addSavedCard).not.toHaveBeenCalled();
  });

  it('should show an error when the SDK is missing or tokenization fails', async () => {
    spyOn(console, 'error');
    const message = 'No se pudo registrar la tarjeta. Verificá los datos ingresados.';

    fillValidCardForm(component);
    createCardTokenSpy.and.resolveTo({});
    await component.saveNewCard();
    expect(component.saveCardError).toBe(message);

    (window as any).MercadoPago = undefined;
    const withoutSdk = TestBed.createComponent(AddCardFormComponent);
    withoutSdk.detectChanges();
    fillValidCardForm(withoutSdk.componentInstance);
    await withoutSdk.componentInstance.saveNewCard();
    expect(withoutSdk.componentInstance.saveCardError).toBe(message);
    expect(withoutSdk.componentInstance.isSavingCard()).toBeFalse();
    expect(appFacadeSpy.addSavedCard).not.toHaveBeenCalled();
  });

  it('should save card token and emit cardSaved on success, or show error on backend failure', async () => {
    const savedEmitSpy = spyOn(component.cardSaved, 'emit');
    const mockCard = getMockCard();
    fillValidCardForm(component);

    await component.saveNewCard();
    expect(createCardTokenSpy).toHaveBeenCalledWith(
      {
        cardholderName: 'Ana Gómez',
        identificationType: 'DNI',
        identificationNumber: '35123456',
      },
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
