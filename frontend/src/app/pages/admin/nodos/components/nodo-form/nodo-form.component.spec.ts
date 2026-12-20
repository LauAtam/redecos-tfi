import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import * as L from 'leaflet';
import { NodoFormComponent } from './nodo-form.component';
import { Nodo } from '../../../../../core/models/auth.models';

const getMockNodo = (overrides?: Partial<Nodo>): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Carlos',
  latitude: -31.4201,
  longitude: -64.1888,
  ...overrides,
});

const mockJsonResponse = (body: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  }) as unknown as Response;

describe('NodoFormComponent', () => {
  let component: NodoFormComponent;
  let fixture: ComponentFixture<NodoFormComponent>;
  let fetchSpy: jasmine.Spy;

  beforeEach(async () => {
    spyOn<any>(L.TileLayer.prototype, 'createTile').and.callFake(() => document.createElement('div'));
    fetchSpy = spyOn(window, 'fetch').and.callFake(() =>
      Promise.resolve(new Response(JSON.stringify([]), { status: 200 })),
    );

    await TestBed.configureTestingModule({
      imports: [NodoFormComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(NodoFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    component.cleanupMap();
    fixture.destroy();
  });

  it('should create and initialize map with draggable marker', fakeAsync(() => {
    tick(150);
    expect(component).toBeTruthy();
    expect(component.map).toBeDefined();
    expect(component.marker).toBeDefined();
    expect(component.f['name']).toBeDefined();
  }));

  it('should validate form coordinates ranges and required fields', () => {
    const latControl = component.f['latitude'];
    const lngControl = component.f['longitude'];

    latControl.setValue(100);
    expect(latControl.valid).toBeFalse();

    latControl.setValue(-31.4201);
    expect(latControl.valid).toBeTrue();

    lngControl.setValue(-200);
    expect(lngControl.valid).toBeFalse();

    lngControl.setValue(-64.1888);
    expect(lngControl.valid).toBeTrue();

    expect(component.nodoForm.invalid).toBeTrue();
  });

  it('should emit submitForm only when valid and emit cancelForm on cancel', () => {
    const submitSpy = spyOn(component.submitForm, 'emit');
    const cancelSpy = spyOn(component.cancelForm, 'emit');

    component.onSubmit();
    expect(component.f['name'].touched).toBeTrue();
    expect(submitSpy).not.toHaveBeenCalled();

    component.nodoForm.setValue({
      name: 'Nodo Sur',
      address: 'Av. Vélez Sarsfield 500',
      manager_name: 'Elena',
      latitude: -31.45,
      longitude: -64.19,
    });
    component.onSubmit();
    expect(submitSpy).toHaveBeenCalledWith(
      jasmine.objectContaining({ name: 'Nodo Sur', manager_name: 'Elena' }),
    );

    component.onCancel();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('should update marker and form when clicking map or dragging marker', fakeAsync(() => {
    tick(150);
    fetchSpy.and.callFake(() =>
      Promise.resolve(mockJsonResponse({ display_name: 'Av. General Paz 123, Córdoba' })),
    );

    component.map!.fire('click', { latlng: L.latLng(-31.41, -64.18) });
    expect(component.f['latitude'].value).toBe(-31.41);
    expect(component.f['longitude'].value).toBe(-64.18);

    tick(1100);
    flushMicrotasks();
    expect(fetchSpy).toHaveBeenCalled();
    expect(component.f['address'].value).toBe('Av. General Paz 123, Córdoba');

    // Dragend triggers updateMarkerPosition
    component.marker!.setLatLng([-31.43, -64.2]);
    component.marker!.fire('dragend');
    expect(component.f['latitude'].value).toBe(-31.43);
    expect(component.f['longitude'].value).toBe(-64.2);
    tick(1100);
    flushMicrotasks();
  }));

  it('should ignore invalid coordinates in updateMarkerPosition and parse string numbers', () => {
    spyOn(console, 'warn');

    component.updateMarkerPosition('not-a-number', -64.18, false);
    expect(console.warn).toHaveBeenCalled();

    component.updateMarkerPosition('-31.4255555', '-64.1755555', false);
    expect(component.f['latitude'].value).toBe(-31.425556);
    expect(component.f['longitude'].value).toBe(-64.175556);
  });

  it('should geocode valid addresses, pan map to zoom 16, toggle isGeocoding, skip short ones, and handle fetch failures', fakeAsync(() => {
    tick(150);
    spyOn(console, 'error');
    const setViewSpy = spyOn(component.map!, 'setView').and.callThrough();

    // Short address -> skip fetch
    component.geocodeAddress('abc');
    tick();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(component.isGeocoding).toBeFalse();

    let resolveFetch!: (res: Response) => void;
    fetchSpy.and.callFake(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
    );
    const pending = component.geocodeAddress('Av. Colón 1000, Córdoba');
    expect(component.isGeocoding).toBeTrue();
    resolveFetch(mockJsonResponse([{ lat: '-31.4012', lon: '-64.1923' }]));
    flushMicrotasks();
    void pending;
    expect(component.isGeocoding).toBeFalse();
    expect(component.f['latitude'].value).toBe(-31.4012);
    expect(component.f['longitude'].value).toBe(-64.1923);
    expect(setViewSpy).toHaveBeenCalledWith([-31.4012, -64.1923], 16);

    fetchSpy.and.rejectWith(new Error('network error'));
    component.geocodeAddress('Av. Colón 2000, Córdoba');
    flushMicrotasks();
    expect(component.isGeocoding).toBeFalse();
    expect(console.error).toHaveBeenCalled();

    component.executeReverseGeocode(-31.4, -64.1);
    flushMicrotasks();
    expect(component.isGeocoding).toBeFalse();
    expect(console.error).toHaveBeenCalledTimes(2);
  }));

  it('should react to debounced address valueChanges', fakeAsync(() => {
    tick(150);
    fetchSpy.and.resolveTo(
      mockJsonResponse([{ lat: '-31.415', lon: '-64.185' }]),
    );
    const setLatLngSpy = spyOn(component.marker!, 'setLatLng').and.callThrough();
    const setViewSpy = spyOn(component.map!, 'setView').and.callThrough();

    component.f['address'].setValue('Bv. Chacabuco 500');
    tick(1100);
    flushMicrotasks();
    expect(fetchSpy).toHaveBeenCalled();
    expect(setLatLngSpy).toHaveBeenCalledWith([-31.415, -64.185]);
    expect(setViewSpy).toHaveBeenCalledWith([-31.415, -64.185], 16);
  }));

  it('should populate form and recenter map via setCoordinatesAndNode', fakeAsync(() => {
    tick(150);
    const nodo = getMockNodo();
    const setViewSpy = spyOn(component.map!, 'setView').and.callThrough();

    component.setCoordinatesAndNode(-31.44, -64.22, nodo);

    expect(component.f['name'].value).toBe('Nodo Centro');
    expect(component.f['latitude'].value).toBe(-31.44);
    expect(component.f['longitude'].value).toBe(-64.22);
    expect(setViewSpy).toHaveBeenCalledWith([-31.44, -64.22], 15);
  }));

  it('should clean up map safely including stale _leaflet_id and removal errors', () => {
    spyOn(console, 'warn');
    expect(component.map).toBeDefined();
    const mapInstance = component.map!;
    spyOn(mapInstance, 'remove').and.callThrough();
    component.ngOnDestroy();
    expect(mapInstance.remove).toHaveBeenCalled();
    expect(component.map).toBeUndefined();

    const el = document.createElement('div');
    (el as unknown as { _leaflet_id?: number })._leaflet_id = 77;
    component.initMap(el);
    expect(component.map).toBeDefined();

    component.marker = {
      remove: () => { throw new Error('marker fail'); },
    } as unknown as L.Marker;
    component.map = {
      remove: () => { throw new Error('map fail'); },
    } as unknown as L.Map;
    component.cleanupMap();
    expect(console.warn).toHaveBeenCalledTimes(2);
    expect(component.map).toBeUndefined();
    expect(component.marker).toBeUndefined();
  });
});
