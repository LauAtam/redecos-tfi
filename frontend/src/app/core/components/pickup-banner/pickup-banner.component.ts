import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { chevronForwardOutline, gift } from 'ionicons/icons';
import { AppFacadeService } from '../../../app-facade.service';
import { countReadyForPickup } from '../../utils/order-pickup.util';

/**
 * Surfaces orders that are ready to withdraw on the main Home tabs, so the
 * customer does not have to dig into Account > Purchase history to find them.
 * It is purely informative: any load error leaves it hidden.
 */
@Component({
  selector: 'app-pickup-banner',
  standalone: true,
  imports: [RouterLink, IonIcon],
  template: `
    @if (readyCount() > 0) {
    <a routerLink="/cliente/mis-compras"
      class="flex items-center gap-3 bg-brand-soft border border-brand/20 rounded-xl px-3.5 py-3 mb-4 min-h-[44px] no-underline active:opacity-80 transition-opacity">
      <span class="w-9 h-9 rounded-lg bg-brand text-surface flex items-center justify-center shrink-0">
        <ion-icon name="gift" class="text-lg"></ion-icon>
      </span>
      <span class="flex-1 min-w-0">
        <span class="block text-sm font-bold text-brand-deep leading-tight">
          {{ readyCount() === 1 ? 'Tenés 1 compra lista para retirar' : 'Tenés ' + readyCount() + ' compras listas para retirar' }}
        </span>
        <span class="block text-xs text-ink-soft mt-0.5">Generá tu PIN y pasá por tu punto de retiro.</span>
      </span>
      <ion-icon name="chevron-forward-outline" class="text-base text-brand shrink-0"></ion-icon>
    </a>
    }
  `,
})
export class PickupBannerComponent implements OnInit {
  private readonly appFacadeService = inject(AppFacadeService);

  readonly readyCount = signal(0);

  constructor() {
    addIcons({ gift, chevronForwardOutline });
  }

  async ngOnInit(): Promise<void> {
    try {
      const { data, error } = await this.appFacadeService.getMyOrders();
      if (!error && data) {
        this.readyCount.set(countReadyForPickup(data));
      }
    } catch {
      // Informative banner only: stay hidden on any load failure.
    }
  }
}
