import { Component, OnInit, OnChanges, SimpleChanges, Input, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { swapHorizontalOutline, chevronForwardOutline } from 'ionicons/icons';
import { groupDeadline, GroupDeadline } from '../../../core/utils/group-deadline.util';
import { AppFacadeService } from '../../../app-facade.service';
import { Nodo, Producto, BuyGroup } from '../../../core/models/auth.models';
import { EmptyStateComponent } from '../../../core/components/empty-state/empty-state.component';
import { ProductModalComponent } from '../../../core/components/product-modal/product-modal.component';

@Component({
  selector: 'app-groups-tab',
  templateUrl: './groups-tab.component.html',
  styleUrls: ['./groups-tab.component.scss'],
  standalone: true,
  imports: [
    CurrencyPipe,
    RouterModule,
    IonIcon,
    ProductModalComponent,
    EmptyStateComponent
  ],
  providers: [CurrencyPipe]
})
export class GroupsTabComponent implements OnInit, OnChanges {
  isProductModalOpen = signal<boolean>(false);
  selectedProduct = signal<Producto | null>(null);

  openProductModal(product: Producto) {
    this.selectedProduct.set(product);
    this.isProductModalOpen.set(true);
  }

  closeProductModal() {
    this.isProductModalOpen.set(false);
    this.selectedProduct.set(null);
  }

  getGroupForProduct(productId: string | undefined): BuyGroup | null {
    if (!productId) return null;
    return this.activeGroups.find(g => g.productId === productId) || null;
  }

  blurActiveElement() {
    (document.activeElement as HTMLElement)?.blur();
  }
  @Input() activeNode: Nodo | null = null;
  @Input() products: Producto[] = [];
  @Input() isLoadingProducts = false;
  @Input() isLoadingNode = false;

  private appFacadeService = inject(AppFacadeService);
  private router = inject(Router);

  activeGroups: BuyGroup[] = [];
  isLoadingGroups = false;

  constructor() {
    addIcons({
      swapHorizontalOutline,
      chevronForwardOutline
    });
  }

  ngOnInit() {
    this.loadActiveGroups();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['activeNode']) {
      this.loadActiveGroups();
    }
  }

  async loadActiveGroups() {
    if (!this.activeNode || !this.activeNode.id) {
      this.activeGroups = [];
      return;
    }
    this.isLoadingGroups = true;
    const { data, error } = await this.appFacadeService.getActiveBuyGroups(this.activeNode.id);
    this.isLoadingGroups = false;
    if (!error) {
      this.activeGroups = data || [];
    }
  }

  goToCatalog(): void {
    this.router.navigate(['/cliente/home'], { queryParams: { tab: 'products' } });
  }

  getRemainingTimeText(_createdAt?: string): string {
    return groupDeadline().label;
  }

  deadline(): GroupDeadline {
    return groupDeadline();
  }

  formatProductName(name: string | undefined): string {
    if (!name) return '';
    const trimmed = name.trim();
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  }
}
