import { Component, OnInit, ViewChild, signal, computed, inject } from '@angular/core';
import {
  IonContent,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonIcon,
  IonSelect,
  IonSelectOption,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
  IonModal,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  businessOutline,
  clipboardOutline,
  carOutline,
  cubeOutline,
  checkmarkCircleOutline,
  qrCodeOutline,
  closeOutline,
  timeOutline,
} from 'ionicons/icons';
import { AppFacadeService } from '../../../../app-facade.service';
import { ConfirmService } from '../../../../core/services/confirm.service';
import { ToastService } from '../../../../core/services/toast.service';
import { BuyGroup, Nodo } from '../../../../core/models/auth.models';
import { HeaderComponent } from '../../../../core/components/header/header.component';
import {
  BultoCardComponent,
  BultoAction,
} from '../../../../core/components/bulto-card/bulto-card.component';
import { BultoDetailModalComponent } from '../../../../core/components/bulto-detail-modal/bulto-detail-modal.component';
import { DeliveryScannerModalComponent } from '../../../../core/components/delivery-scanner-modal/delivery-scanner-modal.component';
import { EmptyStateComponent } from '../../../../core/components/empty-state/empty-state.component';
import { formatArsCurrency, formatProductName } from '../../../../core/utils/format.util';

@Component({
  selector: 'app-admin-logistica',
  templateUrl: './admin-logistica.page.html',
  styleUrls: ['./admin-logistica.page.scss'],
  standalone: true,
  imports: [
    HeaderComponent,
    BultoCardComponent,
    BultoDetailModalComponent,
    DeliveryScannerModalComponent,
    EmptyStateComponent,
    IonContent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonSelect,
    IonSelectOption,
    IonSegment,
    IonSegmentButton,
    IonSpinner,
    IonModal,
  ],
})
export class AdminLogisticaPage implements OnInit {
  @ViewChild('consolidarModal') consolidarModal?: IonModal;

  private readonly appFacadeService = inject(AppFacadeService);
  private readonly confirmService = inject(ConfirmService);
  private readonly toastService = inject(ToastService);

  readonly formatCurrency = formatArsCurrency;
  readonly formatProductName = formatProductName;

  isLoading = signal<boolean>(false);
  loadError = signal<string | null>(null);
  nodos = signal<Nodo[]>([]);
  selectedNodeId = signal<string>('');
  activeTab = signal<'open' | 'order' | 'shipping' | 'pickup' | 'finalized'>('open');
  buyGroups = signal<BuyGroup[]>([]);

  selectedGroupForModal = signal<BuyGroup | null>(null);
  isConsolidarModalOpen = signal<boolean>(false);
  isDetailModalOpen = signal<boolean>(false);
  scannerModalOpen = signal<boolean>(false);

  constructor() {
    addIcons({
      businessOutline,
      clipboardOutline,
      carOutline,
      cubeOutline,
      checkmarkCircleOutline,
      qrCodeOutline,
      closeOutline,
      timeOutline,
    });
  }

  async ngOnInit() {
    await this.loadInitialData();
  }

  async loadInitialData() {
    this.isLoading.set(true);
    this.loadError.set(null);

    const { data, error } = await this.appFacadeService.getNodos();
    if (error) {
      this.loadError.set(error.message || 'No se pudieron cargar los puntos de retiro.');
      this.toastService.showError(error.message);
      this.isLoading.set(false);
      return;
    }

    const nodeList = data || [];
    this.nodos.set(nodeList);
    if (nodeList.length > 0 && !this.selectedNodeId()) {
      this.selectedNodeId.set(nodeList[0].id || '');
    }

    await this.fetchGroups();
  }

  filteredBuyGroups = computed(() => {
    const tab = this.activeTab();
    const groups = this.buyGroups();

    return groups.filter((g) => {
      switch (tab) {
        case 'open':
          return g.status === 'OPEN';
        case 'order':
          return g.status === 'COMPLETED';
        case 'shipping':
          return g.status === 'PROCESSING_ORDER' || g.status === 'SHIPPED';
        case 'pickup':
          return g.status === 'READY_FOR_PICKUP';
        case 'finalized':
          return g.status === 'FINALIZED' || g.status === 'CANCELLED';
        default:
          return false;
      }
    });
  });

  wholesaleTotal(group: BuyGroup | null): number {
    if (!group) return 0;
    if (typeof group.totalWholesaleAmount === 'number') {
      return group.totalWholesaleAmount;
    }
    return Math.round(group.unitsBought * Number(group.product?.price || 0) * 100) / 100;
  }

  async fetchGroups() {
    this.isLoading.set(true);
    this.loadError.set(null);

    const nodeId = this.selectedNodeId();
    const { data, error } = await this.appFacadeService.listBuyGroups(
      nodeId ? { nodeId } : undefined,
    );
    this.isLoading.set(false);

    if (error) {
      this.loadError.set(error.message || 'No se pudieron cargar los bultos.');
      this.toastService.showError(error.message);
    } else if (data) {
      this.buyGroups.set(data);
    }
  }

  async retryLoad() {
    if (this.nodos().length === 0) {
      await this.loadInitialData();
      return;
    }
    await this.fetchGroups();
  }

  async onNodeChange(event: any) {
    const nodeId = event.detail.value ?? '';
    this.selectedNodeId.set(nodeId);
    await this.fetchGroups();
  }

  onTabChange(event: any) {
    this.activeTab.set(event.detail.value);
  }

  getBultoActions(group: BuyGroup): BultoAction[] {
    const actions: BultoAction[] = [];

    if (group.status === 'OPEN') {
      actions.push({
        type: 'cancel',
        label: 'Cancelar',
        colorClass: '[--color:var(--color-danger)]',
        fill: 'clear',
      });
    } else if (group.status === 'COMPLETED') {
      actions.push({
        type: 'cancel',
        label: 'Cancelar',
        colorClass: '[--color:var(--color-danger)]',
        fill: 'clear',
      });
      if (group.unitsBought >= group.targetSize) {
        actions.push({
          type: 'consolidate',
          label: 'Pedir a mayorista',
          colorClass: '[--background:var(--color-brand)] [--background-hover:var(--color-brand-deep)] [--color:var(--color-surface)]',
        });
      }
    } else if (group.status === 'PROCESSING_ORDER') {
      actions.push({
        type: 'cancel',
        label: 'Cancelar',
        colorClass: '[--color:var(--color-danger)]',
        fill: 'clear',
      });
      actions.push({
        type: 'ship',
        label: 'Marcar Enviado',
        icon: 'car-outline',
        colorClass: '[--background:var(--color-navy)] [--background-hover:color-mix(in_srgb,var(--color-navy)_85%,black)] [--color:var(--color-surface)]',
      });
    } else if (group.status === 'SHIPPED') {
      actions.push({
        type: 'receive',
        label: 'Recibir en Nodo',
        icon: 'cube-outline',
        colorClass: '[--background:var(--color-warning)] [--background-hover:color-mix(in_srgb,var(--color-warning)_85%,black)] [--color:var(--color-surface)]',
      });
    }

    return actions;
  }

  canCancelGroup(group: BuyGroup | null): boolean {
    return (
      !!group &&
      (group.status === 'OPEN' ||
        group.status === 'COMPLETED' ||
        group.status === 'PROCESSING_ORDER')
    );
  }

  handleBultoAction(event: { type: string; group: BuyGroup }) {
    const { type, group } = event;
    switch (type) {
      case 'view_detail':
        this.openDetailModal(group);
        break;
      case 'consolidate':
        this.openConsolidarModal(group);
        break;
      case 'cancel':
        void this.cancelGroup(group);
        break;
      case 'ship':
        void this.markAsShipped(group);
        break;
      case 'receive':
        void this.markAsReceived(group);
        break;
    }
  }

  openDetailModal(group: BuyGroup) {
    this.selectedGroupForModal.set(group);
    this.isDetailModalOpen.set(true);
  }

  closeDetailModal() {
    this.isDetailModalOpen.set(false);
    this.selectedGroupForModal.set(null);
  }

  openConsolidarModal(group: BuyGroup) {
    this.selectedGroupForModal.set(group);
    this.isConsolidarModalOpen.set(true);
  }

  dismissConsolidarModal() {
    if (this.consolidarModal) {
      this.consolidarModal.dismiss();
    } else {
      this.closeConsolidarModal();
    }
  }

  closeConsolidarModal() {
    this.isConsolidarModalOpen.set(false);
    this.selectedGroupForModal.set(null);
  }

  async confirmWholesaleOrder() {
    const group = this.selectedGroupForModal();
    if (!group) return;

    this.closeConsolidarModal();
    this.isLoading.set(true);

    const { error } = await this.appFacadeService.consolidateBuyGroups({
      nodeId: group.nodeId || this.selectedNodeId(),
      groupIds: [group.id],
    });

    if (error) {
      this.toastService.showError(error.message);
      this.isLoading.set(false);
    } else {
      this.toastService.showSuccess('Pedido consolidado y ordenado al mayorista.');
      await this.fetchGroups();
    }
  }

  async markAsShipped(group: BuyGroup) {
    const confirmed = await this.confirmService.confirm({
      header: 'Marcar como enviado',
      message: `¿Confirmás que el bulto de "${this.formatProductName(group.product?.name)}" salió hacia el nodo? Se notificará a los compradores por correo.`,
      confirmText: 'Sí, marcar enviado',
      cancelText: 'Volver',
    });
    if (!confirmed) return;

    await this.updateStatus(
      group.id,
      'SHIPPED',
      'El bulto ha sido marcado como enviado por el mayorista.',
    );
  }

  async markAsReceived(group: BuyGroup) {
    const confirmed = await this.confirmService.confirm({
      header: 'Recibir en nodo',
      message: `¿Confirmás que el bulto de "${this.formatProductName(group.product?.name)}" ya llegó al nodo? Se notificará a los compradores para retirar.`,
      confirmText: 'Sí, recibir en nodo',
      cancelText: 'Volver',
    });
    if (!confirmed) return;

    await this.updateStatus(
      group.id,
      'READY_FOR_PICKUP',
      'Bulto recibido en nodo. Clientes notificados para retiro.',
    );
  }

  async cancelGroup(group: BuyGroup) {
    const confirmed = await this.confirmService.confirm({
      header: 'Cancelar grupo de compra',
      message:
        '¿Estás seguro de cancelar este grupo? Se liberarán o reembolsarán los fondos en Mercado Pago y se notificará a los compradores.',
      confirmText: 'Sí, cancelar grupo',
      cancelText: 'Volver',
      destructive: true,
    });
    if (!confirmed) return;

    if (this.isDetailModalOpen() && this.selectedGroupForModal()?.id === group.id) {
      this.closeDetailModal();
    }
    await this.updateStatus(
      group.id,
      'CANCELLED',
      'Grupo cancelado y fondos liberados en Mercado Pago.',
    );
  }

  private async updateStatus(id: string, status: string, successMessage: string) {
    this.isLoading.set(true);
    const { error } = await this.appFacadeService.updateBuyGroupStatus(id, status);

    if (error) {
      this.toastService.showError(error.message);
      this.isLoading.set(false);
    } else {
      this.toastService.showSuccess(successMessage);
      await this.fetchGroups();
    }
  }

  startScanner() {
    this.scannerModalOpen.set(true);
  }

  closeScannerModal() {
    this.scannerModalOpen.set(false);
  }

  async onDeliveryConfirmed() {
    this.scannerModalOpen.set(false);
    await this.fetchGroups();
  }
}
