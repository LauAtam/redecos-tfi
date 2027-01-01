import { Component, OnInit, signal, computed, inject } from '@angular/core';
import {
  IonContent,
  IonHeader,
  IonButton,
  IonIcon,
  IonSegment,
  IonSegmentButton,
  IonSpinner,
} from '@ionic/angular/standalone';
import { ActivatedRoute } from '@angular/router';
import { addIcons } from 'ionicons';
import {
  businessOutline,
  carOutline,
  cubeOutline,
  checkmarkCircleOutline,
  qrCodeOutline,
} from 'ionicons/icons';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../../core/services/toast.service';
import { BuyGroup } from '../../../core/models/auth.models';
import { HeaderComponent } from '../../../core/components/header/header.component';
import {
  BultoCardComponent,
  BultoAction,
} from '../../../core/components/bulto-card/bulto-card.component';
import { BultoDetailModalComponent } from '../../../core/components/bulto-detail-modal/bulto-detail-modal.component';
import { DeliveryScannerModalComponent } from '../../../core/components/delivery-scanner-modal/delivery-scanner-modal.component';
import { EmptyStateComponent } from '../../../core/components/empty-state/empty-state.component';

@Component({
  selector: 'app-nodo-logistica',
  templateUrl: './nodo-logistica.page.html',
  styleUrls: ['./nodo-logistica.page.scss'],
  standalone: true,
  imports: [
    HeaderComponent,
    BultoCardComponent,
    BultoDetailModalComponent,
    DeliveryScannerModalComponent,
    EmptyStateComponent,
    IonContent,
    IonHeader,
    IonButton,
    IonIcon,
    IonSegment,
    IonSegmentButton,
    IonSpinner,
  ],
})
export class NodoLogisticaPage implements OnInit {
  private readonly appFacadeService = inject(AppFacadeService);
  private readonly toastService = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  isLoading = signal<boolean>(false);
  selectedNodeId = signal<string>('');
  nodeName = signal<string>('');
  activeTab = signal<'shipping' | 'pickup' | 'finalized'>('shipping');
  buyGroups = signal<BuyGroup[]>([]);

  currentUser = this.appFacadeService.currentUser;

  selectedGroupForModal = signal<BuyGroup | null>(null);
  isDetailModalOpen = signal<boolean>(false);
  scannerModalOpen = signal<boolean>(false);

  constructor() {
    addIcons({
      businessOutline,
      carOutline,
      cubeOutline,
      checkmarkCircleOutline,
      qrCodeOutline,
    });
  }

  async ngOnInit() {
    const requestedTab = this.route.snapshot.queryParamMap.get('tab');
    if (requestedTab === 'shipping' || requestedTab === 'pickup' || requestedTab === 'finalized') {
      this.activeTab.set(requestedTab);
    }

    this.isLoading.set(true);

    const defaultNodeId = this.currentUser()?.default_node_id || '';
    this.selectedNodeId.set(defaultNodeId);

    const { data: statsData } = await this.appFacadeService.getNodeDashboardStats(defaultNodeId);
    if (statsData?.node) {
      this.nodeName.set(statsData.node.name);
    }

    await this.fetchGroups();
    this.isLoading.set(false);
  }

  filteredBuyGroups = computed(() => {
    const tab = this.activeTab();
    const groups = this.buyGroups();

    return groups.filter((g) => {
      switch (tab) {
        case 'shipping':
          return g.status === 'SHIPPED';
        case 'pickup':
          return g.status === 'READY_FOR_PICKUP';
        case 'finalized':
          return g.status === 'FINALIZED' || g.status === 'CANCELLED';
        default:
          return false;
      }
    });
  });

  async fetchGroups() {
    const nodeId = this.selectedNodeId();
    if (!nodeId) return;

    this.isLoading.set(true);
    const { data, error } = await this.appFacadeService.listBuyGroups({ nodeId });
    this.isLoading.set(false);

    if (error) {
      this.toastService.showError(error.message);
    } else if (data) {
      this.buyGroups.set(data);
    }
  }

  onTabChange(event: any) {
    this.activeTab.set(event.detail.value);
  }

  getBultoActions(group: BuyGroup): BultoAction[] {
    const actions: BultoAction[] = [];

    if (group.status === 'SHIPPED') {
      actions.push({
        type: 'receive',
        label: 'Recibir en Nodo',
        icon: 'cube-outline',
        colorClass: '[--background:var(--color-navy)] [--background-hover:color-mix(in_srgb,var(--color-navy)_85%,black)] [--color:var(--color-surface)]',
      });
    }

    return actions;
  }

  handleBultoAction(event: { type: string; group: BuyGroup }) {
    const { type, group } = event;
    switch (type) {
      case 'view_detail':
        this.openDetailModal(group);
        break;
      case 'receive':
        void this.markAsReceived(group);
        break;
      case 'deliver':
        this.startScanner();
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

  async markAsReceived(group: BuyGroup) {
    await this.updateStatus(
      group.id,
      'READY_FOR_PICKUP',
      'Bulto recibido en nodo. Clientes notificados para retiro.',
    );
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
}
