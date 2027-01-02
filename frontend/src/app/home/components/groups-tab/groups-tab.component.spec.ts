import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { Router, provideRouter } from '@angular/router';
import { AppFacadeService } from '../../../app-facade.service';
import { BuyGroup, Nodo, Producto } from '../../../core/models/auth.models';
import { GroupsTabComponent } from './groups-tab.component';

const getMockNodo = (overrides: Partial<Nodo> = {}): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Juan',
  ...overrides,
});

const getMockProducto = (overrides: Partial<Producto> = {}): Producto => ({
  id: 'prod-1',
  name: 'ARROZ LARGO FINO',
  price: 1200,
  bulk_size: 10,
  ...overrides,
});

const getMockGroup = (overrides: Partial<BuyGroup> = {}): BuyGroup => ({
  id: 'grp-1',
  productId: 'prod-1',
  nodeId: 'node-1',
  status: 'OPEN',
  targetSize: 10,
  createdAt: '2026-01-01T10:00:00.000Z',
  unitsBought: 5,
  unitsLeft: 5,
  progress: 50,
  ...overrides,
});

describe('GroupsTabComponent', () => {
  let component: GroupsTabComponent;
  let fixture: ComponentFixture<GroupsTabComponent>;
  let appFacadeSpy: any;

  beforeEach(async () => {
    appFacadeSpy = {
      currentUser$: new BehaviorSubject(null).asObservable(),
      currentUserValue: null,
      getActiveBuyGroups: jasmine.createSpy('getActiveBuyGroups').and.resolveTo({
        data: [getMockGroup()],
        error: null,
      }),
      listSavedCards: jasmine.createSpy('listSavedCards').and.resolveTo({ data: [], error: null }),
    };

    await TestBed.configureTestingModule({
      imports: [GroupsTabComponent],
      providers: [provideRouter([]), { provide: AppFacadeService, useValue: appFacadeSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(GroupsTabComponent);
    component = fixture.componentInstance;
    component.activeNode = getMockNodo();
    fixture.detectChanges();
  });

  it('should invite to start a group from the catalog when there are no active groups', () => {
    const router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    component.activeGroups = [];
    component.isLoadingGroups = false;
    component.isLoadingProducts = false;
    component.isLoadingNode = false;
    fixture.detectChanges();

    const empty = (fixture.nativeElement as HTMLElement).querySelector('app-empty-state');
    expect(empty?.textContent).toContain('Todavía no hay compras colectivas');

    component.goToCatalog();
    expect(router.navigate).toHaveBeenCalledWith(['/cliente/home'], { queryParams: { tab: 'products' } });
  });

  it('should render an accessible skeleton while groups load', () => {
    component.isLoadingGroups = true;
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const status = host.querySelector('[role="status"]');
    expect(status?.getAttribute('aria-label')).toBe('Cargando grupos');
    expect(status?.children.length).toBe(3);
    expect(host.querySelector('ion-spinner')).toBeNull();

    component.isLoadingGroups = false;
    fixture.detectChanges();
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('should load active groups on init and reset when activeNode is missing', async () => {
    await Promise.resolve();
    expect(appFacadeSpy.getActiveBuyGroups).toHaveBeenCalledWith('node-1');
    expect(component.activeGroups.length).toBe(1);

    component.activeNode = null;
    component.ngOnChanges({ activeNode: new SimpleChange(getMockNodo(), null, false) });
    expect(component.activeGroups).toEqual([]);

    component.activeNode = getMockNodo();
    appFacadeSpy.getActiveBuyGroups.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'fail' },
    });
    await component.loadActiveGroups();
    expect(component.isLoadingGroups).toBeFalse();
  });

  it('should open/close product modal, look up groups, and format helpers', async () => {
    await Promise.resolve();
    const product = getMockProducto();

    component.openProductModal(product);
    expect(component.isProductModalOpen()).toBeTrue();
    expect(component.selectedProduct()).toEqual(product);
    component.closeProductModal();
    expect(component.isProductModalOpen()).toBeFalse();
    expect(component.selectedProduct()).toBeNull();

    expect(component.getGroupForProduct('prod-1')?.id).toBe('grp-1');
    expect(component.getGroupForProduct('other')).toBeNull();
    expect(component.getGroupForProduct(undefined)).toBeNull();

    expect(component.formatProductName(undefined)).toBe('');
    expect(component.formatProductName('  ARROZ LARGO  ')).toBe('Arroz largo');
    expect(component.getRemainingTimeText('2026-01-01T10:00:00.000Z')).toMatch(
      /^(Cierra en \d{2}:\d{2} Hs|Cierra ahora)$/,
    );
    expect(() => component.blurActiveElement()).not.toThrow();
  });
});
