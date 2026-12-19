import { Component, inject, computed } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonText,
  IonTextarea,
  ToastController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { documentTextOutline, trashOutline } from 'ionicons/icons';
import { AppFacadeService } from '../../../app-facade.service';
import { HeaderComponent } from '../../../core/components/header/header.component';

@Component({
  selector: 'app-terminos-condiciones',
  templateUrl: './terminos-condiciones.page.html',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    HeaderComponent,
    IonHeader,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardContent,
    IonIcon,
    IonTextarea,
    IonText,
    IonButton,
    IonSpinner,
  ],
})
export class TerminosCondicionesPage {
  private fb = inject(FormBuilder);
  private appFacade = inject(AppFacadeService);
  private toastCtrl = inject(ToastController);

  deleteForm = this.fb.nonNullable.group({
    reason: ['', [Validators.required, Validators.maxLength(500)]],
  });

  isSubmitting = false;

  isLoggedIn = computed(() => !!this.appFacade.currentUser());

  constructor() {
    addIcons({ documentTextOutline, trashOutline });
  }

  async requestDeletion() {
    if (this.deleteForm.invalid) {
      this.deleteForm.markAllAsTouched();
      return;
    }

    this.isSubmitting = true;
    try {
      const { error } = await this.appFacade.requestAccountDeletion(
        this.deleteForm.value.reason || '',
      );

      if (error) {
        throw new Error(error.message);
      }

      const toast = await this.toastCtrl.create({
        message:
          'Solicitud enviada. Nos contactaremos en las próximas 48hs para confirmar la supresión definitiva.',
        duration: 5000,
        color: 'success',
        position: 'top',
      });
      await toast.present();

      this.deleteForm.reset();
    } catch (error: any) {
      const toast = await this.toastCtrl.create({
        message: error.message || 'Error al procesar la solicitud.',
        duration: 3000,
        color: 'danger',
        position: 'top',
      });
      await toast.present();
    } finally {
      this.isSubmitting = false;
    }
  }
}
