import { Component, Input, Output, EventEmitter, OnDestroy, ViewChild, ElementRef } from '@angular/core';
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
import {
  closeOutline,
  pencilOutline,
  trashOutline,
  locationOutline,
  businessOutline,
  personOutline,
  peopleOutline,
} from 'ionicons/icons';
import * as L from 'leaflet';
import { Nodo } from '../../../../../core/models/auth.models';
import { REDECO_MARKER_ICON, toCoord } from '../../../../../core/utils/leaflet-marker.util';

@Component({
  selector: 'app-nodo-detail-modal',
  standalone: true,
  imports: [
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
  ],
  templateUrl: './nodo-detail-modal.component.html',
  styleUrls: ['./nodo-detail-modal.component.scss'],
})
export class NodoDetailModalComponent implements OnDestroy {
  @ViewChild(IonModal) modal?: IonModal;
  @ViewChild('modalMapRef') modalMapRef?: ElementRef<HTMLDivElement>;

  @Input() isOpen = false;
  @Input() nodo: Nodo | null = null;
  @Output() closeDetail = new EventEmitter<void>();
  @Output() edit = new EventEmitter<Nodo>();
  @Output() delete = new EventEmitter<Nodo>();

  modalMap?: L.Map;
  modalMarker?: L.Marker;

  constructor() {
    addIcons({
      closeOutline,
      pencilOutline,
      trashOutline,
      locationOutline,
      businessOutline,
      personOutline,
      peopleOutline,
    });
  }

  onEdit() {
    if (this.nodo) {
      this.edit.emit(this.nodo);
    }
  }

  onDelete() {
    if (this.nodo) {
      this.delete.emit(this.nodo);
    }
  }

  ngOnDestroy() {
    this.cleanupModalMap();
  }

  onDidPresent() {
    this.initModalMap();
  }

  onDidDismiss() {
    this.cleanupModalMap();
    this.closeDetail.emit();
  }

  initModalMap() {
    if (!this.nodo) return;

    const element = this.modalMapRef?.nativeElement;
    if (!element) return;

    const lat = toCoord(this.nodo.latitude) ?? -31.4201;
    const lng = toCoord(this.nodo.longitude) ?? -64.1888;

    this.cleanupModalMap();

    if ((element as any)._leaflet_id) {
      delete (element as any)._leaflet_id;
    }

    this.modalMap = L.map(element, {
      zoomControl: false,
      attributionControl: false,
    }).setView([lat, lng], 15);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(this.modalMap);

    this.modalMarker = L.marker([lat, lng], {
      icon: REDECO_MARKER_ICON,
      title: 'Ubicación del nodo',
      draggable: false,
    }).addTo(this.modalMap);

    setTimeout(() => {
      if (this.modalMap) {
        this.modalMap.invalidateSize();
      }
    }, 200);
  }

  cleanupModalMap() {
    if (this.modalMarker) {
      try {
        this.modalMarker.remove();
      } catch (e) {
        console.warn('Error removing modal map marker:', e);
      }
      this.modalMarker = undefined;
    }
    if (this.modalMap) {
      try {
        this.modalMap.remove();
      } catch (e) {
        console.warn('Error removing modal map:', e);
      }
      this.modalMap = undefined;
    }
  }

  closeModal() {
    if (this.modal) {
      this.modal.dismiss();
    } else {
      this.closeDetail.emit();
    }
  }
}
