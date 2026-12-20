import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgClass } from '@angular/common';
import { IonButton, IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { alertCircleOutline, refreshOutline } from 'ionicons/icons';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [NgClass, IonButton, IonIcon],
  template: `
    <div
      class="redeco-card p-8 text-center flex flex-col items-center justify-center gap-3"
      [attr.role]="tone === 'error' ? 'alert' : null"
    >
      <div
        class="w-14 h-14 rounded-full flex items-center justify-center"
        [ngClass]="
          tone === 'error' ? 'bg-rose-50 text-[#dc2626]' : 'bg-slate-100 text-slate-600'
        "
      >
        <ion-icon [name]="icon" class="text-2xl"></ion-icon>
      </div>
      <div class="max-w-md">
        <div class="font-bold text-[#002d4b] text-sm m-0">{{ title }}</div>
        @if (description) {
          <p class="text-xs text-slate-600 m-0 mt-1 leading-relaxed">{{ description }}</p>
        }
      </div>
      @if (actionLabel) {
        <ion-button
          fill="outline"
          (click)="action.emit()"
          class="[--color:#006b4d] [--border-color:#cbd5e1] [--border-radius:12px] font-bold text-xs min-h-[40px] m-0"
        >
          <ion-icon name="refresh-outline" slot="start" class="mr-1.5"></ion-icon>
          {{ actionLabel }}
        </ion-button>
      }
    </div>
  `,
})
export class EmptyStateComponent {
  @Input() icon = 'alert-circle-outline';
  @Input({ required: true }) title = '';
  @Input() description = '';
  @Input() actionLabel = '';
  @Input() tone: 'neutral' | 'error' = 'neutral';
  @Output() action = new EventEmitter<void>();

  constructor() {
    addIcons({ alertCircleOutline, refreshOutline });
  }
}
