import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { NavController } from '@ionic/angular/standalone';
import { provideRouter } from '@angular/router';
import * as L from 'leaflet';
import { NodosPage } from './nodos.page';
import { AppFacadeService } from '../../../app-facade.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { Nodo } from '../../../core/models/auth.models';

const getMockNodo = (overrides?: Partial<Nodo>): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Juan Pérez',
  latitude: -31.4201,
  longitude: -64.1888,
  ...overrides,
});

describe('NodosPage', () => {
  let component: NodosPage;
  let fixture: ComponentFixture<NodosPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let mockToast: jasmine.SpyObj<ToastService>;
  let mockConfirm: jasmine.SpyObj<ConfirmService>;
  let geolocationSpy: jasmine.Spy | null;

  beforeEach(async () => {
    // Prevent real OpenStreetMap tile requests in headless Chrome
    spyOn<any>(L.TileLayer.prototype, 'createTile').and.callFake(() => document.createElement('div'));

    geolocationSpy = null;
    if (navigator.geolocation) {
      geolocationSpy = spyOn(navigator.geolocation, 'getCurrentPosition');
    }

    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getNodos',
      'createNodo',
      'updateNodo',
      'deleteNodo',
    ]);
    mockToast = jasmine.createSpyObj<ToastService>('ToastService', ['showSuccess', 'showError']);
    mockConfirm = jasmine.createSpyObj<ConfirmService>('ConfirmService', ['confirm']);
    mockConfirm.confirm.and.resolveTo(true);
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    mockFacade.getNodos.and.resolveTo({ data: [], error: null });
    mockFacade.createNodo.and.resolveTo({ data: getMockNodo({ id: 'n-new', name: 'Nuevo' }), error: null });
    mockFacade.updateNodo.and.resolveTo({
      data: getMockNodo({ id: 'node-1', name: 'Actualizado' }),
      error: null,
    });
    mockFacade.deleteNodo.and.resolveTo({ success: true, error: null });

    await TestBed.configureTestingModule({
      imports: [NodosPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: ToastService, useValue: mockToast },
        { provide: ConfirmService, useValue: mockConfirm },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NodosPage);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    component.cleanupListMap();
    fixture.destroy();
  });

  it('should create and initialize listMap on render', fakeAsync(() => {
    fixture.detectChanges();
    tick(250);

    expect(component).toBeTruthy();
    expect(component.listMap).toBeDefined();
    expect(mockFacade.getNodos).toHaveBeenCalled();
  }));

  it('should filter nodos accent-insensitively by name, address, or manager and update search', fakeAsync(() => {
    fixture.detectChanges();
    tick(250);

    component.nodos = [
      getMockNodo({ id: '1', name: 'Nodo Güemes', address: 'Belgrano 50', manager_name: 'María' }),
      getMockNodo({ id: '2', name: 'Nodo Norte', address: 'Av. Córdoba 200', manager_name: 'Lucía' }),
      getMockNodo({ id: '3', name: '', address: '', manager_name: '' }),
    ];

    expect(component.filteredNodos.length).toBe(3);

    component.onSearchChange({ detail: { value: 'guemes' } });
    expect(component.filteredNodos.map((n) => n.id)).toEqual(['1']);

    component.onSearchChange({ detail: { value: 'cordoba' } });
    expect(component.filteredNodos.map((n) => n.id)).toEqual(['2']);

    component.onSearchChange({ detail: { value: 'maria' } });
    expect(component.filteredNodos.map((n) => n.id)).toEqual(['1']);

    component.onSearchChange({ detail: { value: '' } });
    expect(component.filteredNodos.length).toBe(3);
  }));

  it('should toggle form visibility and clear errors and edit flags', fakeAsync(() => {
    fixture.detectChanges();
    tick(250);

    component.errorMessage = 'Some error';
    component.isEditing = true;
    component.editingNodoId = 'node-1';
    component.toggleForm(true);
    expect(component.showForm).toBeTrue();

    component.toggleForm(false);
    expect(component.showForm).toBeFalse();
    expect(component.errorMessage).toBeNull();
    expect(component.isEditing).toBeFalse();
    expect(component.editingNodoId).toBeNull();
  }));

  it('should open and close details modal', () => {
    const testNodo = getMockNodo();
    component.openDetailModal(testNodo);
    expect(component.selectedNodo).toBe(testNodo);

    component.closeDetailModal();
    expect(component.selectedNodo).toBeNull();
  });

  it('should transition to edit mode and forward coordinates to nodoFormRef', fakeAsync(() => {
    fixture.detectChanges();
    tick(250);

    const testNodo = getMockNodo({ id: '1', latitude: -31.42, longitude: -64.18 });
    component.selectedNodo = testNodo;
    const setCoordsSpy = jasmine.createSpy('setCoordinatesAndNode');
    component.onEditNodo(testNodo);
    component.nodoFormRef = { setCoordinatesAndNode: setCoordsSpy } as never;

    expect(component.isEditing).toBeTrue();
    expect(component.editingNodoId).toBe('1');
    expect(component.showForm).toBeTrue();
    expect(component.selectedNodo).toBeNull();

    tick(200);
    expect(setCoordsSpy).toHaveBeenCalledWith(-31.42, -64.18, testNodo);

    // Fallback default coords when nodo lacks lat/lng
    component.onEditNodo(getMockNodo({ id: '2', latitude: undefined, longitude: undefined }));
    tick(200);
    expect(setCoordsSpy).toHaveBeenCalledWith(-31.4201, -64.1888, jasmine.anything());
  }));

  it('should route onSubmitForm to create or update based on editing state', () => {
    spyOn(component, 'onCreateNodo');
    spyOn(component, 'onUpdateNodo');
    const nodo = getMockNodo();

    component.isEditing = false;
    component.onSubmitForm(nodo);
    expect(component.onCreateNodo).toHaveBeenCalledWith(nodo);

    component.isEditing = true;
    component.editingNodoId = '123';
    component.onSubmitForm(nodo);
    expect(component.onUpdateNodo).toHaveBeenCalledWith('123', nodo);
  });

  it('should load nodos, handle error, and handle null data', fakeAsync(() => {
    mockFacade.getNodos.and.resolveTo({ data: [getMockNodo()], error: null });
    fixture.detectChanges();
    tick(250);
    expect(component.nodos.length).toBe(1);

    mockFacade.getNodos.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error al cargar nodos' },
    });
    component.loadNodos();
    tick();
    expect(component.loadError).toBe('Error al cargar nodos');
    expect(component.errorMessage).toBe('Error al cargar nodos');

    mockFacade.getNodos.and.resolveTo({ data: null, error: null });
    component.loadNodos();
    tick();
    expect(component.loadError).toBeNull();
    expect(component.nodos).toEqual([]);
  }));

  it('should handle geolocation success and error callbacks and sort by proximity', fakeAsync(() => {
    spyOn(console, 'warn');
    mockFacade.getNodos.and.resolveTo({
      data: [
        getMockNodo({ id: 'far', name: 'Far', latitude: -31.5, longitude: -64.2 }),
        getMockNodo({ id: 'near', name: 'Near', latitude: -31.421, longitude: -64.189 }),
      ],
      error: null,
    });
    fixture.detectChanges();
    tick(250);

    const successCb = geolocationSpy!.calls.mostRecent().args[0] as PositionCallback;
    successCb({ coords: { latitude: -31.4201, longitude: -64.1888 } } as GeolocationPosition);

    expect(component.userLatitude).toBe(-31.4201);
    expect(component.nodos[0].id).toBe('near');
    const firstUserMarker = component.userLocationMarker;
    expect(firstUserMarker).toBeDefined();
    spyOn(firstUserMarker!, 'remove').and.callThrough();

    // Calling geolocation callback again replaces the previous user location marker
    successCb({ coords: { latitude: -31.422, longitude: -64.19 } } as GeolocationPosition);
    expect(firstUserMarker!.remove).toHaveBeenCalledTimes(1);
    expect(component.userLocationMarker).toBeDefined();
    expect(component.userLocationMarker).not.toBe(firstUserMarker);

    const errorCb = geolocationSpy!.calls.mostRecent().args[1] as PositionErrorCallback;
    errorCb({ code: 1, message: 'Denied' } as GeolocationPositionError);
    expect(console.warn).toHaveBeenCalled();
  }));

  it('should format distance strings cleanly', () => {
    expect(component.getDistanceFormatted(-31.42, -64.18)).toBe('');

    component.userLatitude = -31.4201;
    component.userLongitude = -64.1888;
    expect(component.getDistanceFormatted(-31.421, -64.189)).toMatch(/^\d+ m$/);
    expect(component.getDistanceFormatted(-31.5, -64.2)).toMatch(/^\d+\.\d km$/);
  });

  it('should create and update nodos with success and error handling', fakeAsync(() => {
    fixture.detectChanges();
    tick(250);

    component.onCreateNodo(getMockNodo());
    tick();
    expect(component.nodos[0].id).toBe('n-new');
    expect(mockToast.showSuccess).toHaveBeenCalled();
    expect(component.showForm).toBeFalse();

    mockFacade.createNodo.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error creando nodo' },
    });
    component.toggleForm(true);
    component.onCreateNodo(getMockNodo());
    tick();
    expect(component.errorMessage).toBe('Error creando nodo');
    expect(mockToast.showError).toHaveBeenCalledWith('Error creando nodo');

    component.nodos = [getMockNodo({ id: 'node-1', name: 'Old' })];
    component.onUpdateNodo('node-1', getMockNodo({ name: 'Actualizado' }));
    tick();
    expect(component.nodos[0].name).toBe('Actualizado');
    expect(mockToast.showSuccess).toHaveBeenCalled();

    mockFacade.updateNodo.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error actualizando nodo' },
    });
    component.onUpdateNodo('node-1', getMockNodo());
    tick();
    expect(component.errorMessage).toBe('Error actualizando nodo');
    expect(mockToast.showError).toHaveBeenCalledWith('Error actualizando nodo');
  }));

  it('should focus on node marker with string Decimal coordinates and validate coords helper', fakeAsync(() => {
    const stringCoordNodo = getMockNodo({
      latitude: '-31.420100' as unknown as number,
      longitude: '-64.188800' as unknown as number,
    });
    mockFacade.getNodos.and.resolveTo({ data: [stringCoordNodo], error: null });
    fixture.detectChanges();
    tick(250);

    expect(component.hasValidCoords(stringCoordNodo)).toBeTrue();
    expect(component.hasValidCoords(getMockNodo({ latitude: undefined, longitude: undefined }))).toBeFalse();

    const marker = component.listMarkers[0];
    expect(marker).toBeDefined();
    spyOn(marker, 'openPopup').and.callThrough();

    const event = { stopPropagation: jasmine.createSpy('stopPropagation') } as unknown as Event;
    component.focusOnNode(component.nodos[0], event);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(marker.openPopup).toHaveBeenCalled();
  }));

  it('should delete nodo via ConfirmService and handle cancel, missing id, and delete error', fakeAsync(() => {
    fixture.detectChanges();
    tick(250);

    // Missing id -> no-op
    component.onDeleteNodo(getMockNodo({ id: undefined }));
    tick();
    expect(mockConfirm.confirm).not.toHaveBeenCalled();

    const target = getMockNodo({ id: 'node-1', name: 'Nodo Centro' });
    component.nodos = [target];
    component.selectedNodo = target;

    // User cancels confirmation
    mockConfirm.confirm.and.resolveTo(false);
    component.onDeleteNodo(target);
    tick();
    expect(mockFacade.deleteNodo).not.toHaveBeenCalled();

    // User confirms deletion
    mockConfirm.confirm.and.resolveTo(true);
    component.onDeleteNodo(target);
    tick();

    expect(mockConfirm.confirm).toHaveBeenCalledWith(
      jasmine.objectContaining({ destructive: true, confirmText: 'Eliminar' }),
    );
    expect(mockFacade.deleteNodo).toHaveBeenCalledWith('node-1');
    expect(component.nodos).toEqual([]);
    expect(component.selectedNodo).toBeNull();
    expect(mockToast.showSuccess).toHaveBeenCalled();

    mockFacade.deleteNodo.and.resolveTo({
      success: false,
      error: { code: 'ERR', message: 'Error eliminando nodo' },
    });
    component.onDeleteNodo(target);
    tick();
    expect(mockToast.showError).toHaveBeenCalledWith('Error eliminando nodo');
  }));

  it('should clean up listMap safely including when marker or map removal throws', fakeAsync(() => {
    fixture.detectChanges();
    tick(250);
    spyOn(console, 'warn');
    spyOn(console, 'error');

    const mapInstance = component.listMap!;
    spyOn(mapInstance, 'remove').and.callThrough();
    component.ngOnDestroy();
    expect(mapInstance.remove).toHaveBeenCalled();
    expect(component.listMap).toBeUndefined();

    // Test catch blocks inside cleanupListMap
    component.listMarkers = [
      { remove: () => { throw new Error('marker fail'); } } as unknown as L.Marker,
    ];
    component.userLocationMarker = {
      remove: () => { throw new Error('user marker fail'); },
    } as unknown as L.Marker;
    component.listMap = {
      remove: () => { throw new Error('map fail'); },
    } as unknown as L.Map;
    component.cleanupListMap();
    expect(console.warn).toHaveBeenCalledTimes(3);
    expect(component.listMap).toBeUndefined();
    expect(component.userLocationMarker).toBeUndefined();

    // Test catch block inside ngOnDestroy
    const cleanupSpy = spyOn(component, 'cleanupListMap').and.throwError('destroy fail');
    component.ngOnDestroy();
    expect(console.error).toHaveBeenCalled();
    cleanupSpy.and.callThrough();
  }));
});
