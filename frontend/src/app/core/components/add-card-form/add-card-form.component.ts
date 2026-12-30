import { Component, OnInit, OnDestroy, Output, EventEmitter, inject, signal } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonButton, IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { cardOutline, closeOutline } from 'ionicons/icons';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../../core/services/toast.service';
import { createMercadoPagoInstance, getCardTokenErrorMessage } from '../../utils/mercado-pago-sdk.util';
import { MpSecureFieldComponent } from '../mp-secure-field/mp-secure-field.component';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-add-card-form',
  templateUrl: './add-card-form.component.html',
  standalone: true,
  imports: [ReactiveFormsModule, IonButton, IonIcon, IonSpinner, MpSecureFieldComponent],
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
    docType: ['DNI', [Validators.required]],
    docNumber: ['', [Validators.required]],
    cardholderEmail: ['', [Validators.required, Validators.email]],
  });

  readonly mp = createMercadoPagoInstance();
  private userSub?: Subscription;

  constructor() {
    addIcons({ cardOutline, closeOutline });
  }

  get cardholderName(): string {
    return this.cardForm.get('cardholderName')?.value || '';
  }

  ngOnInit() {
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

  onDocNumberInput(event: any) {
    const val = String(event.target.value || '').replace(/\D/g, '');
    event.target.value = val;
    this.cardForm.get('docNumber')?.setValue(val, { emitEvent: false });
  }

  async saveNewCard() {
    const { cardholderName, docType, docNumber, cardholderEmail } = this.cardForm.getRawValue();

    if (
      !String(cardholderName).trim() ||
      !String(docNumber).trim() ||
      !String(cardholderEmail).trim()
    ) {
      this.saveCardError = 'Todos los campos son obligatorios.';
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
      if (!this.mp) {
        throw new Error('El SDK de Mercado Pago no está disponible.');
      }

      const tokenResponse = await this.mp.fields.createCardToken({
        cardholderName: String(cardholderName).trim(),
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
      this.saveCardError = getCardTokenErrorMessage(
        err,
        'No se pudo registrar la tarjeta. Verificá los datos ingresados.',
      );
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
