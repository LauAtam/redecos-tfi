import {
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline, peopleOutline, refreshOutline } from 'ionicons/icons';
import { Html5Qrcode } from 'html5-qrcode';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../services/toast.service';

export interface ReadyNeighborGroup {
  profileId: string;
  fullName: string;
  email: string;
  orders: Array<{
    id: string;
    productName: string;
    quantity: number;
    unitPrice?: number;
    status: string;
    nodeId?: string;
    nodeName?: string;
  }>;
}

@Component({
  selector: 'app-delivery-scanner-modal',
  templateUrl: './delivery-scanner-modal.component.html',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSpinner,
    IonCheckbox,
  ],
})
export class DeliveryScannerModalComponent implements OnDestroy {
  private appFacadeService = inject(AppFacadeService);
  private toastService = inject(ToastService);

  @ViewChild(IonModal) modal?: IonModal;
  @Input() isOpen = false;
  @Input() nodeId = '';
  @Input() readerElementId = 'redeco-qr-reader';

  @Output() closed = new EventEmitter<void>();
  @Output() delivered = new EventEmitter<void>();

  deliveryStep = signal<'scan' | 'checklist' | 'pin' | 'loading'>('scan');
  scannedClientProfile = signal<{
    id: string;
    first_name?: string;
    last_name?: string;
    email?: string;
  } | null>(null);
  scannedOrders = signal<any[]>([]);
  selectedOrderIds = signal<string[]>([]);
  readyNeighbors = signal<ReadyNeighborGroup[]>([]);
  isLoadingNeighbors = signal<boolean>(false);
  showManualList = signal<boolean>(false);
  cameraError = signal<string | null>(null);

  pinControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/^\d{6}$/)],
  });

  private html5QrcodeScanner: Html5Qrcode | null = null;

  constructor() {
    addIcons({
      closeOutline,
      peopleOutline,
      refreshOutline,
    });
  }

  async ngOnDestroy(): Promise<void> {
    await this.stopScanner();
  }

  onModalPresented(): void {
    this.deliveryStep.set('scan');
    this.cameraError.set(null);
    this.showManualList.set(false);
    this.startCameraScanner();
  }

  private startCameraScanner(): void {
    try {
      this.html5QrcodeScanner = new Html5Qrcode(this.readerElementId);
      const qrboxFunction = (viewfinderWidth: number, viewfinderHeight: number) => {
        const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
        const qrboxSize = Math.max(160, Math.floor(minEdge * 0.7));
        return { width: qrboxSize, height: qrboxSize };
      };

      this.html5QrcodeScanner
        .start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: qrboxFunction },
          async (decodedText: string) => {
            await this.stopScanner();
            await this.handleScannedQr(decodedText);
          },
          () => {
            // Ignorar errores transitorios de frame sin QR
          },
        )
        .catch(() => {
          this.cameraError.set(
            'No se pudo acceder a la cámara. Podés usar el listado manual de vecinos con pedidos listos.',
          );
          this.loadManualNeighbors();
        });
    } catch {
      this.cameraError.set(
        'Escáner no disponible en este dispositivo. Usá la selección manual.',
      );
      this.loadManualNeighbors();
    }
  }

  async stopScanner(): Promise<void> {
    if (!this.html5QrcodeScanner) {
      return;
    }
    try {
      if (this.html5QrcodeScanner.isScanning) {
        await this.html5QrcodeScanner.stop();
      }
      this.html5QrcodeScanner.clear();
    } catch {
      // Ignorar limpieza segura si el DOM ya se desmontó
    } finally {
      this.html5QrcodeScanner = null;
    }
  }

  dismissModal(): void {
    if (this.modal) {
      this.modal.dismiss();
    } else {
      void this.handleClose();
    }
  }

  async handleClose(): Promise<void> {
    await this.stopScanner();
    this.resetState();
    this.closed.emit();
  }

  private resetState(): void {
    this.deliveryStep.set('scan');
    this.scannedClientProfile.set(null);
    this.scannedOrders.set([]);
    this.selectedOrderIds.set([]);
    this.readyNeighbors.set([]);
    this.showManualList.set(false);
    this.cameraError.set(null);
    this.pinControl.reset('');
  }

  async loadManualNeighbors(): Promise<void> {
    this.showManualList.set(true);
    this.isLoadingNeighbors.set(true);
    const { data, error } = await this.appFacadeService.getReadyOrders(
      this.nodeId || undefined,
    );
    this.isLoadingNeighbors.set(false);

    if (error) {
      this.toastService.showError(error.message);
      return;
    }

    this.readyNeighbors.set((data || []) as ReadyNeighborGroup[]);
  }

  async selectNeighborManually(entry: ReadyNeighborGroup): Promise<void> {
    await this.stopScanner();
    const parts = (entry.fullName || '').trim().split(/\s+/);
    const firstName = parts[0] || entry.fullName || 'Vecino';
    const lastName = parts.slice(1).join(' ');

    this.scannedClientProfile.set({
      id: entry.profileId,
      first_name: firstName,
      last_name: lastName,
      email: entry.email,
    });
    this.scannedOrders.set(entry.orders || []);
    this.selectedOrderIds.set((entry.orders || []).map((o) => o.id));
    this.deliveryStep.set('checklist');
  }

  async handleScannedQr(decodedText: string): Promise<void> {
    try {
      const payload = JSON.parse(decodedText);
      const profileId =
        typeof payload?.profileId === 'string' ? payload.profileId.trim() : '';

      if (!profileId) {
        this.toastService.showError('Código QR no válido.');
        await this.handleClose();
        return;
      }

      this.deliveryStep.set('loading');

      const { data, error } = await this.appFacadeService.getClientPendingOrders(
        profileId,
        this.nodeId || undefined,
      );
      if (error) {
        this.toastService.showError(error.message);
        await this.handleClose();
        return;
      }

      if (!data || data.length === 0) {
        this.toastService.showError(
          'El cliente no tiene pedidos listos para retirar en este nodo.',
        );
        await this.handleClose();
        return;
      }

      const profileRes = await this.appFacadeService.getUserProfile(profileId);
      if (profileRes.user) {
        this.scannedClientProfile.set(profileRes.user);
      } else {
        this.scannedClientProfile.set({ id: profileId, first_name: 'Vecino' });
      }

      this.scannedOrders.set(data);
      this.selectedOrderIds.set(data.map((o: any) => o.id));
      this.deliveryStep.set('checklist');
    } catch {
      this.toastService.showError('Error al leer el código QR del cliente.');
      await this.handleClose();
    }
  }

  toggleOrderSelection(orderId: string): void {
    const current = this.selectedOrderIds();
    if (current.includes(orderId)) {
      this.selectedOrderIds.set(current.filter((id) => id !== orderId));
    } else {
      this.selectedOrderIds.set([...current, orderId]);
    }
  }

  setOrderSelected(orderId: string, checked: boolean): void {
    const current = this.selectedOrderIds();
    const exists = current.includes(orderId);
    if (checked && !exists) {
      this.selectedOrderIds.set([...current, orderId]);
    } else if (!checked && exists) {
      this.selectedOrderIds.set(current.filter((id) => id !== orderId));
    }
  }

  goToPinStep(): void {
    if (this.selectedOrderIds().length === 0) {
      this.toastService.showError('Seleccioná al menos un producto para entregar.');
      return;
    }
    this.pinControl.reset('');
    this.deliveryStep.set('pin');
  }

  async submitPin(): Promise<void> {
    if (this.pinControl.invalid) {
      this.pinControl.markAsTouched();
      this.toastService.showError('Ingresá el PIN de 6 dígitos del cliente.');
      return;
    }

    const profile = this.scannedClientProfile();
    if (!profile) return;

    const pin = this.pinControl.value.trim();
    this.deliveryStep.set('loading');

    const { error } = await this.appFacadeService.confirmDelivery({
      profileId: profile.id,
      otp: pin,
      orderIds: this.selectedOrderIds(),
    });

    if (error) {
      this.toastService.showError(error.message);
      this.deliveryStep.set('pin');
    } else {
      this.toastService.showSuccess('¡Pedidos entregados con éxito!');
      await this.stopScanner();
      this.resetState();
      this.delivered.emit();
    }
  }
}
