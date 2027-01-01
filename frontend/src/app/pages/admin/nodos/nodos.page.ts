import { Component, OnInit, OnDestroy, ViewChild, ElementRef, inject } from '@angular/core';
import {
  IonContent,
  IonButton,
  IonIcon,
  IonSpinner,
  IonFab,
  IonFabButton,
  IonSearchbar,
  IonHeader,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { businessOutline, addOutline, locateOutline, searchOutline, peopleOutline } from 'ionicons/icons';
import * as L from 'leaflet';
import { AppFacadeService } from '../../../app-facade.service';
import { Nodo } from '../../../core/models/auth.models';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { REDECO_MARKER_ICON, toCoord } from '../../../core/utils/leaflet-marker.util';
import { EmptyStateComponent } from '../../../core/components/empty-state/empty-state.component';
import { NodoDetailModalComponent } from './components/nodo-detail-modal/nodo-detail-modal.component';
import { NodoFormComponent } from './components/nodo-form/nodo-form.component';
import { HeaderComponent } from '../../../core/components/header/header.component';

@Component({
  selector: 'app-nodos',
  templateUrl: './nodos.page.html',
  styleUrls: ['./nodos.page.scss'],
  standalone: true,
  imports: [
    IonHeader,
    IonContent,
    IonButton,
    IonIcon,
    IonSpinner,
    IonFab,
    IonFabButton,
    IonSearchbar,
    EmptyStateComponent,
    NodoDetailModalComponent,
    NodoFormComponent,
    HeaderComponent,
  ],
})
export class NodosPage implements OnInit, OnDestroy {
  @ViewChild('nodoFormRef') nodoFormRef?: NodoFormComponent;

  isLoading = false;
  isSaving = false;
  isEditing = false;
  editingNodoId: string | null = null;
  showForm = false;
  errorMessage: string | null = null;
  loadError: string | null = null;
  nodos: Nodo[] = [];
  searchQuery = '';

  listMap?: L.Map;
  listMarkers: L.Marker[] = [];
  userLocationMarker?: L.Marker;
  userLatitude: number | null = null;
  userLongitude: number | null = null;
  selectedNodo: Nodo | null = null;

  @ViewChild('listMapContainerRef') set listMapContainerRef(content: ElementRef) {
    if (content) {
      if (!this.listMap) {
        this.initListMap(content.nativeElement);
      }
    } else {
      this.cleanupListMap();
    }
  }

  private readonly appFacadeService = inject(AppFacadeService);
  private readonly toastService = inject(ToastService);
  private readonly confirmService = inject(ConfirmService);

  constructor() {
    addIcons({
      businessOutline,
      addOutline,
      locateOutline,
      searchOutline,
      peopleOutline,
    });
  }

  readonly toCoord = toCoord;

  get filteredNodos(): Nodo[] {
    if (!this.searchQuery || !this.searchQuery.trim()) {
      return this.nodos;
    }
    const term = this.normalizeStr(this.searchQuery);
    return this.nodos.filter((n) => {
      const name = n.name ? this.normalizeStr(n.name) : '';
      const address = n.address ? this.normalizeStr(n.address) : '';
      const manager = n.manager_name ? this.normalizeStr(n.manager_name) : '';
      return name.includes(term) || address.includes(term) || manager.includes(term);
    });
  }

  private normalizeStr(str: string): string {
    return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  onSearchChange(event: any) {
    this.searchQuery = event.detail.value || '';
    this.refreshListMapMarkers();
  }

  ngOnInit() {
    this.loadNodos();
  }

  ngOnDestroy() {
    try {
      this.cleanupListMap();
    } catch (e) {
      console.error('Error during cleanupListMap on destroy:', e);
    }
  }

  toggleForm(show: boolean) {
    this.showForm = show;
    if (!show) {
      this.errorMessage = null;
      this.isEditing = false;
      this.editingNodoId = null;
    }
  }

  onEditNodo(nodo: Nodo) {
    this.closeDetailModal();
    this.isEditing = true;
    this.editingNodoId = nodo.id || null;
    this.toggleForm(true);

    setTimeout(() => {
      const lat = toCoord(nodo.latitude) ?? -31.4201;
      const lng = toCoord(nodo.longitude) ?? -64.1888;
      if (this.nodoFormRef) {
        this.nodoFormRef.setCoordinatesAndNode(lat, lng, nodo);
      }
    }, 150);
  }

  onSubmitForm(nodoData: Nodo) {
    if (this.isEditing && this.editingNodoId) {
      void this.onUpdateNodo(this.editingNodoId, nodoData);
    } else {
      void this.onCreateNodo(nodoData);
    }
  }

  openDetailModal(nodo: Nodo) {
    this.selectedNodo = nodo;
  }

  closeDetailModal() {
    this.selectedNodo = null;
  }

  hasValidCoords(nodo: Nodo): boolean {
    return toCoord(nodo.latitude) !== null && toCoord(nodo.longitude) !== null;
  }

  initListMap(element: HTMLElement) {
    if (element && (element as any)._leaflet_id) {
      delete (element as any)._leaflet_id;
    }
    this.listMap = L.map(element, {
      zoomControl: false,
      attributionControl: false,
    }).setView([-31.4201, -64.1888], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(this.listMap);

    this.refreshListMapMarkers();
    this.requestUserLocation();

    setTimeout(() => {
      if (this.listMap) {
        this.listMap.invalidateSize();
      }
    }, 200);
  }

  cleanupListMap() {
    this.listMarkers.forEach((m) => {
      try {
        m.remove();
      } catch (e) {
        console.warn('Error removing list marker:', e);
      }
    });
    this.listMarkers = [];
    if (this.userLocationMarker) {
      try {
        this.userLocationMarker.remove();
      } catch (e) {
        console.warn('Error removing user marker:', e);
      }
      this.userLocationMarker = undefined;
    }
    if (this.listMap) {
      try {
        this.listMap.remove();
      } catch (e) {
        console.warn('Error removing list map:', e);
      }
      this.listMap = undefined;
    }
  }

  private buildNodePopupElement(nodo: Nodo): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.style.fontFamily = 'inherit';
    wrapper.style.fontSize = '0.875rem';
    wrapper.style.padding = '4px';

    const title = document.createElement('div');
    title.style.margin = '0 0 4px';
    title.style.color = "var(--color-navy)";
    title.style.fontWeight = '700';
    title.textContent = nodo.name || '';

    const addr = document.createElement('div');
    addr.style.margin = '0 0 4px';
    addr.style.color = "var(--color-ink-soft)";
    addr.textContent = nodo.address || '';

    const mgr = document.createElement('small');
    mgr.style.color = "var(--color-ink-soft)";
    mgr.textContent = `Responsable: ${nodo.manager_name || ''}`;

    wrapper.appendChild(title);
    wrapper.appendChild(addr);
    wrapper.appendChild(mgr);
    return wrapper;
  }

  refreshListMapMarkers() {
    if (!this.listMap) return;

    this.listMarkers.forEach((m) => m.remove());
    this.listMarkers = [];

    this.filteredNodos.forEach((nodo) => {
      const lat = toCoord(nodo.latitude);
      const lng = toCoord(nodo.longitude);
      if (lat !== null && lng !== null) {
        const marker = L.marker([lat, lng], { icon: REDECO_MARKER_ICON, title: nodo.name })
          .addTo(this.listMap!)
          .bindPopup(this.buildNodePopupElement(nodo));
        this.listMarkers.push(marker);
      }
    });

    this.updateListMapBounds();
  }

  updateListMapBounds() {
    if (!this.listMap) return;

    this.listMap.invalidateSize();

    const coords: L.LatLng[] = [];
    this.filteredNodos.forEach((n) => {
      const lat = toCoord(n.latitude);
      const lng = toCoord(n.longitude);
      if (lat !== null && lng !== null) {
        coords.push(L.latLng(lat, lng));
      }
    });

    if (this.userLatitude !== null && this.userLongitude !== null) {
      coords.push(L.latLng(this.userLatitude, this.userLongitude));
    }

    if (coords.length > 0) {
      const bounds = L.latLngBounds(coords);
      this.listMap.fitBounds(bounds, { padding: [40, 40] });
    }
  }

  requestUserLocation() {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          this.userLatitude = position.coords.latitude;
          this.userLongitude = position.coords.longitude;

          this.sortNodosByProximity();

          if (this.listMap && this.userLatitude !== null && this.userLongitude !== null) {
            if (this.userLocationMarker) {
              this.userLocationMarker.remove();
              this.userLocationMarker = undefined;
            }
            const userIcon = L.divIcon({
              html: `
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <circle cx="12" cy="12" r="8" style="fill:var(--color-navy)" stroke="#ffffff" stroke-width="2"/>
                  <circle cx="12" cy="12" r="10" style="fill:var(--color-navy)" fill-opacity="0.2"/>
                </svg>
              `,
              className: 'user-location-marker',
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            });

            this.userLocationMarker = L.marker([this.userLatitude, this.userLongitude], {
              title: 'Tu ubicación',
              icon: userIcon,
            })
              .addTo(this.listMap)
              .bindPopup('Tu ubicación');

            this.updateListMapBounds();
          }
        },
        (error) => {
          console.warn('Error getting location:', error);
        },
      );
    }
  }

  sortNodosByProximity() {
    if (this.userLatitude !== null && this.userLongitude !== null && this.nodos.length > 0) {
      this.nodos.sort((a, b) => {
        const distA = this.getDistance(
          this.userLatitude!,
          this.userLongitude!,
          toCoord(a.latitude) ?? 0,
          toCoord(a.longitude) ?? 0,
        );
        const distB = this.getDistance(
          this.userLatitude!,
          this.userLongitude!,
          toCoord(b.latitude) ?? 0,
          toCoord(b.longitude) ?? 0,
        );
        return distA - distB;
      });
    }
  }

  getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  getDistanceFormatted(lat: unknown, lng: unknown): string {
    const numLat = toCoord(lat);
    const numLng = toCoord(lng);
    if (this.userLatitude === null || this.userLongitude === null || numLat === null || numLng === null) {
      return '';
    }
    const dist = this.getDistance(this.userLatitude, this.userLongitude, numLat, numLng);
    if (dist < 1) {
      return `${Math.round(dist * 1000)} m`;
    }
    return `${dist.toFixed(1)} km`;
  }

  async loadNodos() {
    this.isLoading = true;
    this.loadError = null;
    const { data, error } = await this.appFacadeService.getNodos();
    this.isLoading = false;

    if (error) {
      this.loadError = error.message || 'No se pudieron cargar los puntos de retiro.';
      this.errorMessage = error.message;
    } else {
      this.nodos = data || [];
      this.sortNodosByProximity();
      this.refreshListMapMarkers();
    }
  }

  async onCreateNodo(newNodo: Nodo) {
    this.isSaving = true;
    this.errorMessage = null;

    const { data, error } = await this.appFacadeService.createNodo(newNodo);
    this.isSaving = false;

    if (error) {
      this.errorMessage = error.message;
      this.toastService.showError(error.message);
    } else if (data) {
      this.nodos.unshift(data);
      this.sortNodosByProximity();
      this.refreshListMapMarkers();
      this.toastService.showSuccess(`Nodo "${data.name}" creado correctamente.`);
      this.toggleForm(false);
    }
  }

  async onUpdateNodo(id: string, nodoData: Nodo) {
    this.isSaving = true;
    this.errorMessage = null;

    const { data, error } = await this.appFacadeService.updateNodo(id, nodoData);
    this.isSaving = false;

    if (error) {
      this.errorMessage = error.message;
      this.toastService.showError(error.message);
    } else if (data) {
      const index = this.nodos.findIndex((n) => n.id === id);
      if (index !== -1) {
        this.nodos[index] = data;
        this.sortNodosByProximity();
        this.refreshListMapMarkers();
      }
      this.toastService.showSuccess(`Nodo "${data.name}" actualizado correctamente.`);
      this.toggleForm(false);
    }
  }

  focusOnNode(nodo: Nodo, event: Event) {
    event.stopPropagation();
    const lat = toCoord(nodo.latitude);
    const lng = toCoord(nodo.longitude);
    if (this.listMap && lat !== null && lng !== null) {
      this.listMap.setView([lat, lng], 16);

      const marker = this.listMarkers.find((m) => {
        const latLng = m.getLatLng();
        return Math.abs(latLng.lat - lat) < 1e-6 && Math.abs(latLng.lng - lng) < 1e-6;
      });

      if (marker) {
        marker.openPopup();
      }
    }
  }

  async onDeleteNodo(nodo: Nodo) {
    if (!nodo.id) return;

    const confirmed = await this.confirmService.confirm({
      header: 'Confirmar eliminación',
      message: `¿Estás seguro de que querés eliminar el nodo "${nodo.name}"? Esta acción no se puede deshacer.`,
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!confirmed) return;

    const { success, error } = await this.appFacadeService.deleteNodo(nodo.id);
    if (error) {
      this.toastService.showError(error.message);
    } else if (success) {
      this.nodos = this.nodos.filter((n) => n.id !== nodo.id);
      this.refreshListMapMarkers();
      this.toastService.showSuccess(`Nodo "${nodo.name}" eliminado correctamente.`);
      this.closeDetailModal();
    }
  }
}
