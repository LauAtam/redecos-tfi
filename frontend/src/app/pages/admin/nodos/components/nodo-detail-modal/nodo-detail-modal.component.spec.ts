import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActionSheetController } from '@ionic/angular/standalone';
import * as L from 'leaflet';
import { NodoDetailModalComponent } from './nodo-detail-modal.component';
import { Nodo } from '../../../../../core/models/auth.models';

const getMockNodo = (overrides?: Partial<Nodo>): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Ana Gómez',
  latitude: -31.4201,
  longitude: -64.1888,
  ...overrides,
});

describe('NodoDetailModalComponent', () => {
  let component: NodoDetailModalComponent;
  let fixture: ComponentFixture<NodoDetailModalComponent>;
  let mockActionSheetCtrl: jasmine.SpyObj<ActionSheetController>;
  let mockActionSheet: { present: jasmine.Spy };
  let modalMapDiv: HTMLDivElement | null = null;

  beforeEach(async () => {
    spyOn<any>(L.TileLayer.prototype, 'createTile').and.callFake(() => document.createElement('div'));

    mockActionSheet = { present: jasmine.createSpy('present').and.resolveTo() };
    mockActionSheetCtrl = jasmine.createSpyObj<ActionSheetController>('ActionSheetController', [
      'create',
    ]);
    mockActionSheetCtrl.create.and.resolveTo(
      mockActionSheet as unknown as HTMLIonActionSheetElement,
    );

    await TestBed.configureTestingModule({
      imports: [NodoDetailModalComponent],
      providers: [{ provide: ActionSheetController, useValue: mockActionSheetCtrl }],
    }).compileComponents();

    fixture = TestBed.createComponent(NodoDetailModalComponent);
    component = fixture.componentInstance;

    modalMapDiv = document.createElement('div');
    modalMapDiv.id = 'modalMap';
    modalMapDiv.style.height = '150px';
    document.body.appendChild(modalMapDiv);

    fixture.detectChanges();
  });

  afterEach(() => {
    component.cleanupModalMap();
    modalMapDiv?.remove();
    modalMapDiv = null;
    fixture.destroy();
  });

  it('should create with closed defaults', () => {
    expect(component).toBeTruthy();
    expect(component.isOpen).toBeFalse();
    expect(component.nodo).toBeNull();
  });

  it('should emit edit, delete, and closeDetail only when nodo is present where required', () => {
    const editSpy = spyOn(component.edit, 'emit');
    const deleteSpy = spyOn(component.delete, 'emit');
    const closeSpy = spyOn(component.closeDetail, 'emit');

    // No nodo -> no edit/delete emissions
    component.onEdit();
    component.onDelete();
    expect(editSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();

    const nodo = getMockNodo();
    component.nodo = nodo;
    component.onEdit();
    component.onDelete();
    component.closeModal();

    expect(editSpy).toHaveBeenCalledWith(nodo);
    expect(deleteSpy).toHaveBeenCalledWith(nodo);
    expect(closeSpy).toHaveBeenCalled();
  });

  it('should present action sheet and invoke delete handler', fakeAsync(() => {
    const nodo = getMockNodo();
    component.nodo = nodo;
    const deleteSpy = spyOn(component.delete, 'emit');

    component.presentActionSheet();
    tick();

    expect(mockActionSheetCtrl.create).toHaveBeenCalled();
    expect(mockActionSheet.present).toHaveBeenCalled();

    const sheetArgs = mockActionSheetCtrl.create.calls.mostRecent().args[0];
    const deleteBtn = sheetArgs?.buttons?.[0] as { handler: () => void };
    deleteBtn.handler();

    expect(deleteSpy).toHaveBeenCalledWith(nodo);
  }));

  it('should initialize modal map on present and clean up on dismiss', fakeAsync(() => {
    // Missing nodo -> initModalMap is a no-op
    component.onDidPresent();
    expect(component.modalMap).toBeUndefined();

    component.nodo = getMockNodo();
    (modalMapDiv as unknown as { _leaflet_id?: number })._leaflet_id = 42;
    component.onDidPresent();
    tick(250);

    expect(component.modalMap).toBeDefined();
    expect(component.modalMarker).toBeDefined();

    const closeSpy = spyOn(component.closeDetail, 'emit');
    component.onDidDismiss();
    expect(component.modalMap).toBeUndefined();
    expect(component.modalMarker).toBeUndefined();
    expect(closeSpy).toHaveBeenCalled();
  }));

  it('should handle default coordinates and cleanup errors safely', fakeAsync(() => {
    spyOn(console, 'warn');
    component.nodo = getMockNodo({ latitude: undefined, longitude: undefined });
    component.initModalMap();
    tick(250);
    expect(component.modalMap).toBeDefined();
    component.cleanupModalMap();

    component.modalMarker = {
      remove: () => { throw new Error('marker remove error'); },
    } as unknown as L.Marker;
    component.modalMap = {
      remove: () => { throw new Error('map remove error'); },
    } as unknown as L.Map;

    component.ngOnDestroy();
    expect(console.warn).toHaveBeenCalledTimes(2);
    expect(component.modalMarker).toBeUndefined();
    expect(component.modalMap).toBeUndefined();
  }));
});
