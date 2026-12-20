import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonContent,
  IonIcon,
  IonItem,
  IonLabel,
  IonButton,
  IonHeader,
  IonSpinner,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  personOutline,
  mailOutline,
  shieldCheckmarkOutline,
  logOutOutline,
  storefrontOutline,
} from 'ionicons/icons';
import { AppFacadeService } from '../../../app-facade.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { HeaderComponent } from '../../../core/components/header/header.component';
import { formatRoleLabel } from '../../../core/utils/format.util';

@Component({
  selector: 'app-perfil',
  templateUrl: './perfil.page.html',
  styleUrls: ['./perfil.page.scss'],
  standalone: true,
  imports: [
    IonHeader,
    IonContent,
    IonIcon,
    IonItem,
    IonLabel,
    IonButton,
    IonSpinner,
    HeaderComponent,
  ],
})
export class PerfilPage {
  private readonly appFacadeService = inject(AppFacadeService);
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);
  private readonly router = inject(Router);

  isLoggingOut = signal(false);

  readonly adminEmail = computed(() => this.appFacadeService.currentUser()?.email ?? '');
  readonly adminName = computed(() => {
    const user = this.appFacadeService.currentUser();
    if (!user) return 'Administrador';
    return `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Administrador';
  });
  readonly adminRoleLabel = computed(() =>
    formatRoleLabel(this.appFacadeService.currentUser()?.role || 'ADMIN'),
  );

  constructor() {
    addIcons({
      personOutline,
      mailOutline,
      shieldCheckmarkOutline,
      logOutOutline,
      storefrontOutline,
    });
  }

  async goToClientView() {
    await this.router.navigate(['/cliente/home']);
  }

  async logout() {
    if (this.isLoggingOut()) return;

    const confirmed = await this.confirmService.confirm({
      header: 'Cerrar sesión',
      message: '¿Querés cerrar tu sesión de administrador en este dispositivo?',
      confirmText: 'Cerrar sesión',
      cancelText: 'Volver',
      destructive: true,
    });
    if (!confirmed) return;

    this.isLoggingOut.set(true);
    try {
      await this.appFacadeService.logout();
      await this.router.navigate(['/login']);
    } catch {
      this.toastService.showError('No se pudo cerrar la sesión. Intentá nuevamente.');
    } finally {
      this.isLoggingOut.set(false);
    }
  }
}
