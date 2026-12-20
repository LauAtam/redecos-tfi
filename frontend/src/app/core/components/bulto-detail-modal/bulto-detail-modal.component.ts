import { Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { NgClass } from '@angular/common';
import {
  IonModal,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonIcon,
  IonContent,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline, cubeOutline } from 'ionicons/icons';
import { BuyGroup } from '../../models/auth.models';
import { formatArsCurrency, formatProductName } from '../../utils/format.util';
import {
  BuyGroupStatusClassPipe,
  BuyGroupStatusLabelPipe,
  OrderStatusClassPipe,
  OrderStatusLabelPipe,
} from '../../pipes/buy-group-status.pipe';

@Component({
  selector: 'app-bulto-detail-modal',
  standalone: true,
  templateUrl: './bulto-detail-modal.component.html',
  imports: [
    NgClass,
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    BuyGroupStatusLabelPipe,
    BuyGroupStatusClassPipe,
    OrderStatusLabelPipe,
    OrderStatusClassPipe,
  ],
})
export class BultoDetailModalComponent {
  @ViewChild(IonModal) modal?: IonModal;

  @Input() isOpen = false;
  @Input() group: BuyGroup | null = null;
  @Input() canCancel = false;
  @Output() closed = new EventEmitter<void>();
  @Output() cancelRequested = new EventEmitter<BuyGroup>();

  readonly formatCurrency = formatArsCurrency;
  readonly formatProductName = formatProductName;

  constructor() {
    addIcons({ closeOutline, cubeOutline });
  }

  dismiss() {
    if (this.modal) {
      this.modal.dismiss();
    } else {
      this.closed.emit();
    }
  }

  onDidDismiss() {
    this.closed.emit();
  }

  onCancelClick() {
    if (this.group) {
      this.cancelRequested.emit(this.group);
    }
  }
}
