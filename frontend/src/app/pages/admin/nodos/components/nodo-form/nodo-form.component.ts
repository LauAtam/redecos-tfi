import { Component, OnInit, OnDestroy, ViewChild, ElementRef, Input, Output, EventEmitter, inject } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  IonInput,
  IonButton,
  IonIcon,
  IonText,
  IonSpinner,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { addOutline, checkmarkOutline } from 'ionicons/icons';
import { Subscription, Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import * as L from 'leaflet';
import { Nodo } from '../../../../../core/models/auth.models';
import { REDECO_MARKER_ICON, toCoord } from '../../../../../core/utils/leaflet-marker.util';

@Component({
  selector: 'app-nodo-form',
  standalone: true,
  imports: [ReactiveFormsModule, IonInput, IonButton, IonIcon, IonText, IonSpinner],
  templateUrl: './nodo-form.component.html',
  styleUrls: ['./nodo-form.component.scss'],
})
export class NodoFormComponent implements OnInit, OnDestroy {
  @Input() isSaving = false;
  @Input() isEditing = false;
  @Input() errorMessage: string | null = null;
  @Output() submitForm = new EventEmitter<Nodo>();
  @Output() cancelForm = new EventEmitter<void>();

  nodoForm: FormGroup;
  map?: L.Map;
  marker?: L.Marker;
  isGeocoding = false;

  private readonly fb = inject(FormBuilder);
  private addressSubscription?: Subscription;
  private reverseGeocodeSubject = new Subject<{ lat: number; lng: number }>();
  private reverseGeocodeSubscription?: Subscription;

  @ViewChild('mapContainerRef') set mapContainerRef(content: ElementRef) {
    if (content) {
      if (!this.map) {
        this.initMap(content.nativeElement);
      }
    } else {
      this.cleanupMap();
    }
  }

  constructor() {
    addIcons({
      addOutline,
      checkmarkOutline,
    });

    this.nodoForm = this.fb.group({
      name: ['', [Validators.required, Validators.minLength(3)]],
      address: ['', [Validators.required, Validators.minLength(5)]],
      manager_name: ['', [Validators.required, Validators.minLength(3)]],
      latitude: [null, [Validators.min(-90), Validators.max(90)]],
      longitude: [null, [Validators.min(-180), Validators.max(180)]],
    });
  }

  ngOnInit() {
    this.setupFormSubscriptions();
  }

  ngOnDestroy() {
    this.addressSubscription?.unsubscribe();
    this.reverseGeocodeSubscription?.unsubscribe();
    this.cleanupMap();
  }

  initMap(element: HTMLElement) {
    if (element && (element as any)._leaflet_id) {
      delete (element as any)._leaflet_id;
    }

    const defaultLat = toCoord(this.nodoForm.get('latitude')?.value) ?? -31.4201;
    const defaultLng = toCoord(this.nodoForm.get('longitude')?.value) ?? -64.1888;

    this.map = L.map(element, {
      zoomControl: false,
      attributionControl: false,
    }).setView([defaultLat, defaultLng], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(this.map);

    this.marker = L.marker([defaultLat, defaultLng], {
      icon: REDECO_MARKER_ICON,
      title: 'Ubicación del nodo',
      draggable: true,
    }).addTo(this.map);

    this.map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      this.updateMarkerPosition(lat, lng, true);
    });

    this.marker.on('dragend', () => {
      if (this.marker) {
        const position = this.marker.getLatLng();
        this.updateMarkerPosition(position.lat, position.lng, true);
      }
    });

    setTimeout(() => {
      if (this.map) {
        this.map.invalidateSize();
      }
    }, 100);
  }

  cleanupMap() {
    if (this.marker) {
      try {
        this.marker.remove();
      } catch (e) {
        console.warn('Error removing main map marker:', e);
      }
      this.marker = undefined;
    }
    if (this.map) {
      try {
        this.map.remove();
      } catch (e) {
        console.warn('Error removing main map:', e);
      }
      this.map = undefined;
    }
  }

  setupFormSubscriptions() {
    this.addressSubscription = this.nodoForm
      .get('address')
      ?.valueChanges.pipe(debounceTime(1000), distinctUntilChanged())
      .subscribe((address) => {
        if (address) {
          void this.geocodeAddress(address);
        }
      });

    this.reverseGeocodeSubscription = this.reverseGeocodeSubject
      .pipe(debounceTime(1000))
      .subscribe(({ lat, lng }) => {
        void this.executeReverseGeocode(lat, lng);
      });
  }

  updateMarkerPosition(lat: any, lng: any, triggerReverseGeocoding: boolean, panToLocation = false) {
    const numLat = toCoord(lat);
    const numLng = toCoord(lng);

    if (numLat === null || numLng === null) {
      console.warn('Coordenadas inválidas en updateMarkerPosition:', lat, lng);
      return;
    }

    const roundedLat = parseFloat(numLat.toFixed(6));
    const roundedLng = parseFloat(numLng.toFixed(6));

    if (this.marker) {
      this.marker.setLatLng([roundedLat, roundedLng]);
    }
    if (panToLocation && this.map) {
      this.map.setView([roundedLat, roundedLng], 16);
    }

    this.nodoForm.patchValue(
      {
        latitude: roundedLat,
        longitude: roundedLng,
      },
      { emitEvent: false },
    );

    if (triggerReverseGeocoding) {
      this.reverseGeocodeSubject.next({ lat: roundedLat, lng: roundedLng });
    }
  }

  async geocodeAddress(address: string) {
    if (!address || address.length < 5) return;
    this.isGeocoding = true;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`;
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        const lat = parseFloat(data[0].lat);
        const lon = parseFloat(data[0].lon);
        this.updateMarkerPosition(lat, lon, false, true);
      }
    } catch (error) {
      console.error('Error in geocoding:', error);
    } finally {
      this.isGeocoding = false;
    }
  }

  async executeReverseGeocode(lat: number, lng: number) {
    this.isGeocoding = true;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const data = await response.json();
      if (data?.display_name) {
        this.nodoForm.patchValue({ address: data.display_name }, { emitEvent: false });
      }
    } catch (error) {
      console.error('Error in reverse geocoding:', error);
    } finally {
      this.isGeocoding = false;
    }
  }

  onCancel() {
    this.cancelForm.emit();
  }

  onSubmit() {
    if (this.nodoForm.invalid) {
      this.nodoForm.markAllAsTouched();
      return;
    }
    this.submitForm.emit(this.nodoForm.value);
  }

  setCoordinatesAndNode(lat: number, lng: number, nodo: Partial<Nodo>) {
    this.nodoForm.patchValue(
      {
        name: nodo.name,
        address: nodo.address,
        manager_name: nodo.manager_name,
        latitude: lat,
        longitude: lng,
      },
      { emitEvent: false },
    );

    this.updateMarkerPosition(lat, lng, false, true);
    if (this.map) {
      this.map.setView([lat, lng], 15);
    }
  }

  get f() {
    return this.nodoForm.controls;
  }
}
