import { Component, OnInit, OnDestroy, Output, EventEmitter, inject, signal } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonButton, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { cardOutline, closeOutline } from 'ionicons/icons';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../../core/services/toast.service';
import { environment } from '../../../../environments/environment';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-add-card-form',
  templateUrl: './add-card-form.component.html',
  standalone: true,
  imports: [ReactiveFormsModule, IonButton, IonIcon, IonSpinner],
})
export class AddCardFormComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private appFacadeService = inject(AppFacadeService);
  private toastService = inject(ToastService);

  @Output() cardSaved = new EventEmitter<any>();

  isSavingCard = signal<boolean>(false);
  saveCardError = '';

  cardForm: FormGroup = this.fb.nonNullable.group({
    cardholderName: ['', [Validators.required]],
    cardNumber: ['', [Validators.required]],
    cardExpiration: ['', [Validators.required]],
    securityCode: ['', [Validators.required]],
    docType: ['DNI', [Validators.required]],
    docNumber: ['', [Validators.required]],
    cardholderEmail: ['', [Validators.required, Validators.email]],
  });

  private mpInstance: any;
  private userSub?: Subscription;

  constructor() {
    addIcons({ cardOutline, closeOutline });
  }

  get cardNumber(): string {
    return this.cardForm.get('cardNumber')?.value || '';
  }

  get cardholderName(): string {
    return this.cardForm.get('cardholderName')?.value || '';
  }

  get cardExpiration(): string {
    return this.cardForm.get('cardExpiration')?.value || '';
  }

  ngOnInit() {
    this.getMercadoPagoInstance();

    this.userSub = this.appFacadeService.currentUser$.subscribe((profile) => {
      if (profile) {
        this.cardForm.patchValue({
          cardholderEmail: profile.email || '',
          cardholderName:
            `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || 'Titular',
        });
      }
    });
  }

  ngOnDestroy() {
    this.userSub?.unsubscribe();
  }

  getMercadoPagoInstance() {
    if (!this.mpInstance && (window as any).MercadoPago) {
      try {
        this.mpInstance = new (window as any).MercadoPago(environment.mercadoPagoPublicKey);
      } catch (err) {
        console.error('Error al inicializar SDK de Mercado Pago:', err);
      }
    }
    return this.mpInstance;
  }

  onCardNumberInput(event: any) {
    const input = String(event.target.value || '').replace(/\D/g, '');
    const formatted = input.match(/.{1,4}/g)?.join(' ') || '';
    event.target.value = formatted;
    this.cardForm.get('cardNumber')?.setValue(formatted, { emitEvent: false });
  }

  onCardExpirationInput(event: any) {
    let input = String(event.target.value || '').replace(/\D/g, '');
    if (input.length > 2) {
      input = input.substring(0, 2) + '/' + input.substring(2, 4);
    }
    event.target.value = input;
    this.cardForm.get('cardExpiration')?.setValue(input, { emitEvent: false });
  }

  onCvvInput(event: any) {
    const val = String(event.target.value || '').replace(/\D/g, '');
    event.target.value = val;
    this.cardForm.get('securityCode')?.setValue(val, { emitEvent: false });
  }

  onDocNumberInput(event: any) {
    const val = String(event.target.value || '').replace(/\D/g, '');
    event.target.value = val;
    this.cardForm.get('docNumber')?.setValue(val, { emitEvent: false });
  }

  async saveNewCard() {
    const {
      cardholderName,
      cardNumber,
      cardExpiration,
      securityCode,
      docType,
      docNumber,
      cardholderEmail,
    } = this.cardForm.getRawValue();

    if (
      !String(cardholderName).trim() ||
      !String(cardNumber).replace(/\s/g, '').trim() ||
      !String(cardExpiration).trim() ||
      !String(securityCode).trim() ||
      !String(docNumber).trim() ||
      !String(cardholderEmail).trim()
    ) {
      this.saveCardError = 'Todos los campos son obligatorios.';
      return;
    }

    const rawCardNumber = String(cardNumber).replace(/\s/g, '');
    const expParts = String(cardExpiration).split('/');

    if (!/^\d{15,16}$/.test(rawCardNumber)) {
      this.saveCardError = 'El número de tarjeta debe tener 15 o 16 dígitos.';
      return;
    }

    if (expParts.length !== 2 || !/^\d{2}$/.test(expParts[0]) || !/^\d{2}$/.test(expParts[1])) {
      this.saveCardError = 'La fecha de vencimiento debe estar en formato MM/AA (ej: 08/30).';
      return;
    }

    const expMonth = parseInt(expParts[0], 10);
    const expYear = parseInt('20' + expParts[1], 10);

    if (expMonth < 1 || expMonth > 12) {
      this.saveCardError = 'El mes de vencimiento debe estar entre 01 y 12.';
      return;
    }

    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();

    if (expYear < currentYear || (expYear === currentYear && expMonth < currentMonth)) {
      this.saveCardError = 'La tarjeta ingresada está vencida.';
      return;
    }

    if (!/^\d{3,4}$/.test(String(securityCode).trim())) {
      this.saveCardError = 'El código de seguridad (CVV) debe tener 3 o 4 dígitos.';
      return;
    }

    if (!/^\d{6,10}$/.test(String(docNumber).trim())) {
      this.saveCardError = 'El número de documento debe tener entre 6 y 10 dígitos numéricos.';
      return;
    }

    this.isSavingCard.set(true);
    this.saveCardError = '';

    let cardToken = '';

    try {
      const mpInstance = this.getMercadoPagoInstance();
      if (!mpInstance) {
        throw new Error(
          'El SDK de Mercado Pago no está disponible. Volvé a intentar en unos segundos.',
        );
      }

      const tokenResponse = await mpInstance.createCardToken({
        cardNumber: rawCardNumber,
        cardholderName,
        cardExpirationMonth: expParts[0],
        cardExpirationYear: String(expYear),
        securityCode,
        identificationType: docType,
        identificationNumber: docNumber,
      });

      if (!tokenResponse || !tokenResponse.id) {
        throw new Error('No se pudo generar el token de tarjeta.');
      }

      cardToken = tokenResponse.id;
    } catch (err) {
      console.error('Error al tokenizar tarjeta en Mercado Pago:', err);
      this.isSavingCard.set(false);
      this.saveCardError = 'No se pudo registrar la tarjeta. Verificá los datos ingresados.';
      this.toastService.showError(this.saveCardError);
      return;
    }

    const { data: newCard, error } = await this.appFacadeService.addSavedCard(cardToken);
    this.isSavingCard.set(false);

    if (error) {
      this.saveCardError = error.message;
      this.toastService.showError(error.message);
    } else {
      this.toastService.showSuccess('Tarjeta guardada exitosamente.');
      this.cardSaved.emit(newCard);
    }
  }
}
