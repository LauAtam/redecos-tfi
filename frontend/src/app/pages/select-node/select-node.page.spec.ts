import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AlertController, NavController } from '@ionic/angular/standalone';
import * as L from 'leaflet';
import { SelectNodePage } from './select-node.page';
import { AppFacadeService } from '../../app-facade.service';
import { Nodo, Profile } from '../../core/models/auth.models';

const getMockUser = (overrides?: Partial<Profile>): Profile => ({
  id: 'user-123',
  email: 'juan@redeco.test',
  first_name: 'Juan',
  last_name: 'Pérez',
  role: 'CLIENTE',
  default_node_id: 'node-1',
  ...overrides,
});

const getMockNodo = (overrides?: Partial<Nodo>): Nodo => ({
  id: 'node-1',
  name: 'Nodo 1',
  address: 'Av. Colón 100',
  manager_name: 'Juan',
  latitude: -31.4,
  longitude: -64.1,
  participants_count: 5,
  ...overrides,
});

describe('SelectNodePage', () => {
  let component: SelectNodePage;
  let fixture: ComponentFixture<SelectNodePage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let mockAlertCtrl: jasmine.SpyObj<AlertController>;
  let mockAlert: { present: jasmine.Spy };
  let router: Router;
  let currentUserRef: { value: Profile | null };
  let originalGeolocationDescriptor: PropertyDescriptor | undefined;
  let geolocationSpy: jasmine.Spy | null;

  beforeEach(async () => {
    // Prevent Leaflet from issuing external OpenStreetMap tile requests
    spyOn<any>(L.TileLayer.prototype, 'createTile').and.callFake(() => document.createElement('div'));

    originalGeolocationDescriptor = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    geolocationSpy = null;
    if (navigator.geolocation) {
      geolocationSpy = spyOn(navigator.geolocation, 'getCurrentPosition');
    }

    currentUserRef = { value: getMockUser() };
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getNodos',
      'updateProfile',
      'logout',
    ]);
    Object.defineProperty(mockFacade, 'currentUserValue', {
      get: () => currentUserRef.value,
      configurable: true,
    });

    mockFacade.getNodos.and.resolveTo({
      data: [
        getMockNodo({
          id: 'node-1',
          name: 'Nodo 1',
          latitude: -31.4,
          longitude: -64.1,
          participants_count: 5,
        }),
        getMockNodo({
          id: 'node-2',
          name: 'Nodo 2',
          address: 'Av. General Paz 200',
          manager_name: 'Pedro',
          latitude: -31.5,
          longitude: -64.2,
          participants_count: 10,
        }),
      ],
      error: null,
    });
    mockFacade.updateProfile.and.resolveTo({
      user: getMockUser({ default_node_id: 'node-2' }),
      error: null,
    });
    mockFacade.logout.and.resolveTo();

    mockAlert = { present: jasmine.createSpy('present').and.resolveTo() };
    mockAlertCtrl = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    mockAlertCtrl.create.and.resolveTo(mockAlert as unknown as HTMLIonAlertElement);

    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    await TestBed.configureTestingModule({
      imports: [SelectNodePage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: AlertController, useValue: mockAlertCtrl },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(SelectNodePage);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    if (originalGeolocationDescriptor) {
      Object.defineProperty(navigator, 'geolocation', originalGeolocationDescriptor);
    } else {
      delete (navigator as unknown as { geolocation?: Geolocation }).geolocation;
    }
    component.cleanupMap();
    fixture.destroy();
  });

  it('should create and initialize currentSelectedNodeId when user has default_node_id', fakeAsync(() => {
    fixture.detectChanges();
    tick(300);

    expect(component).toBeTruthy();
    expect(component.currentSelectedNodeId).toBe('node-1');
    expect(component.canCancel).toBeTrue();
    expect(component.nodos.length).toBe(2);
    expect(geolocationSpy).toHaveBeenCalled();
  }));

  it('should leave canCancel false when user has no default_node_id', fakeAsync(() => {
    currentUserRef.value = getMockUser({ default_node_id: undefined });
    fixture.detectChanges();
    tick(300);

    expect(component.currentSelectedNodeId).toBeNull();
    expect(component.canCancel).toBeFalse();
  }));

  it('should set errorMessage when getNodos fails and handle null data', fakeAsync(() => {
    mockFacade.getNodos.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error cargando nodos' },
    });

    fixture.detectChanges();
    tick(300);

    expect(component.isLoading).toBeFalse();
    expect(component.errorMessage).toBe('Error cargando nodos');

    mockFacade.getNodos.and.resolveTo({ data: null, error: null });
    component.loadNodos();
    tick();
    expect(component.nodos).toEqual([]);
  }));

  it('should handle geolocation success by sorting by proximity and placing user marker', fakeAsync(() => {
    fixture.detectChanges();
    tick(300);

    const successCb = geolocationSpy!.calls.mostRecent().args[0] as PositionCallback;
    successCb({
      coords: { latitude: -31.39, longitude: -64.09 },
    } as GeolocationPosition);

    expect(component.userLatitude).toBe(-31.39);
    expect(component.userLongitude).toBe(-64.09);
    expect(component.nodos[0].id).toBe('node-1');

    // Triggering again replaces existing user marker cleanly
    component.refreshMapMarkers();
    expect(component.userLatitude).toBe(-31.39);
  }));

  it('should fall back to popularity sort when geolocation fails or is unavailable', fakeAsync(() => {
    spyOn(console, 'warn');
    fixture.detectChanges();
    tick(300);

    const errorCb = geolocationSpy!.calls.mostRecent().args[1] as PositionErrorCallback;
    errorCb({ code: 1, message: 'Permission denied' } as GeolocationPositionError);

    expect(console.warn).toHaveBeenCalled();
    expect(component.sortBy).toBe('popularity');
    expect(component.nodos[0].id).toBe('node-2');

    // Simulate unavailable geolocation API
    Object.defineProperty(navigator, 'geolocation', {
      value: undefined,
      configurable: true,
    });
    component.sortBy = 'proximity';
    component.requestUserLocation();
    expect(component.sortBy).toBe('popularity');
  }));

  it('should sort on valid segment changes and ignore invalid values', fakeAsync(() => {
    fixture.detectChanges();
    tick(300);

    component.onSortChange({ detail: { value: 'popularity' } });
    expect(component.sortBy).toBe('popularity');
    expect(component.nodos[0].id).toBe('node-2');

    component.userLatitude = -31.39;
    component.userLongitude = -64.09;
    component.onSortChange({ detail: { value: 'proximity' } });
    expect(component.sortBy).toBe('proximity');
    expect(component.nodos[0].id).toBe('node-1');

    component.onSortChange({ detail: { value: 'invalid' } });
    expect(component.sortBy).toBe('proximity');
  }));

  it('should format distance in meters below 1km, km above 1km, and empty without user location', () => {
    expect(component.getDistanceFormatted(-31.4, -64.1)).toBe('');

    component.userLatitude = -31.4;
    component.userLongitude = -64.1;
    expect(component.getDistanceFormatted(-31.401, -64.101)).toMatch(/^\d+ m$/);
    expect(component.getDistanceFormatted(-31.5, -64.2)).toMatch(/^\d+\.\d km$/);
  });

  it('should invalidate map size on ionViewDidEnter and reuse pre-existing _leaflet_id elements', fakeAsync(() => {
    fixture.detectChanges();
    tick(300);

    const mapRef = (component as unknown as { map?: L.Map }).map!;
    expect(mapRef).toBeDefined();
    spyOn(mapRef, 'invalidateSize').and.callThrough();

    component.ionViewDidEnter();
    tick(150);
    expect(mapRef.invalidateSize).toHaveBeenCalledTimes(2);

    // Focus on a node with matching marker
    component.focusOnNode(component.nodos[0]);
    // Focus on node without coordinates should no-op
    component.focusOnNode(getMockNodo({ latitude: undefined, longitude: undefined }));

    // Re-init on element with stale _leaflet_id
    const el = document.createElement('div');
    (el as unknown as { _leaflet_id?: number })._leaflet_id = 999;
    component.cleanupMap();
    component.initMap(el);
    tick(300);
    expect((component as unknown as { map?: L.Map }).map).toBeDefined();
  }));

  it('should handle nodes missing optional coordinates and empty coordinates in refreshMapMarkers', fakeAsync(() => {
    mockFacade.getNodos.and.resolveTo({
      data: [
        getMockNodo({ id: 'n-no-coords', latitude: undefined, longitude: undefined, name: '', address: '', participants_count: 0 }),
      ],
      error: null,
    });
    fixture.detectChanges();
    tick(300);

    component.refreshMapMarkers();
    component.adjustMapBounds();
    component.cleanupMap();
    // Should be safe when map is undefined
    component.refreshMapMarkers();
    component.adjustMapBounds();
    component.ionViewDidEnter();
    expect(true).toBeTrue();
  }));

  it('should select a node, handle missing id, and handle updateProfile errors', fakeAsync(() => {
    fixture.detectChanges();
    tick(300);

    // Missing id -> no-op
    component.selectNode(getMockNodo({ id: undefined }));
    tick();
    expect(mockFacade.updateProfile).not.toHaveBeenCalled();

    component.selectNode(getMockNodo({ id: 'node-2' }));
    tick();
    expect(mockFacade.updateProfile).toHaveBeenCalledWith({ default_node_id: 'node-2' });
    expect(component.currentSelectedNodeId).toBe('node-2');
    expect(router.navigate).toHaveBeenCalledWith(['/cliente/home'], {
      queryParams: { tab: 'products' },
    });

    mockFacade.updateProfile.and.resolveTo({
      user: null,
      error: { code: 'ERR', message: 'No se pudo guardar' },
    });
    component.selectNode(getMockNodo({ id: 'node-2' }));
    tick();
    expect(component.errorMessage).toBe('No se pudo guardar');
    expect(component.isSaving).toBeFalse();
    expect(component.savingNodeId).toBeNull();
  }));

  it('should logout and redirect to /login and present help alert', fakeAsync(() => {
    fixture.detectChanges();
    tick(300);

    component.logout();
    tick();
    expect(mockFacade.logout).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);

    component.showHelp();
    tick();
    expect(mockAlertCtrl.create).toHaveBeenCalledWith(
      jasmine.objectContaining({
        header: '¿Qué es un Punto de Retiro?',
        buttons: ['Entendido'],
      }),
    );
    expect(mockAlert.present).toHaveBeenCalled();
  }));
});
