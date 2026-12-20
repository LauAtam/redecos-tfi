import { Component, Input, Output, EventEmitter } from '@angular/core';
import { NgClass } from '@angular/common';
import { IonIcon, IonButton } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { carOutline, cubeOutline, qrCodeOutline, peopleOutline } from 'ionicons/icons';
import { BuyGroup } from '../../models/auth.models';
import { formatProductName } from '../../utils/format.util';
import {
  BuyGroupStatusClassPipe,
  BuyGroupStatusLabelPipe,
} from '../../pipes/buy-group-status.pipe';

export interface BultoAction {
  type: string;
  label: string;
  icon?: string;
  colorClass: string;
  fill?: 'clear' | 'solid' | 'outline';
}

@Component({
  selector: 'app-bulto-card',
  templateUrl: './bulto-card.component.html',
  standalone: true,
  imports: [NgClass, IonIcon, IonButton, BuyGroupStatusLabelPipe, BuyGroupStatusClassPipe],
})
export class BultoCardComponent {
  @Input({ required: true }) group!: BuyGroup;
  @Input() actions: BultoAction[] = [];
  @Output() actionClicked = new EventEmitter<{ type: string; group: BuyGroup }>();

  readonly formatProductName = formatProductName;

  constructor() {
    addIcons({
      carOutline,
      cubeOutline,
      qrCodeOutline,
      peopleOutline,
    });
  }

  get progressPercent(): number {
    return this.group.targetSize > 0
      ? Math.min(100, (this.group.unitsBought / this.group.targetSize) * 100)
      : 0;
  }

  onActionClick(type: string, event: Event) {
    event.stopPropagation();
    this.actionClicked.emit({ type, group: this.group });
  }

  onCardClick() {
    this.actionClicked.emit({ type: 'view_detail', group: this.group });
  }
}
