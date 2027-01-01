import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController } from '@ionic/angular/standalone';
import { BehaviorSubject } from 'rxjs';
import { AppFacadeService } from '../../../app-facade.service';
import { ToastService } from '../../../core/services/toast.service';
import { BuyGroup, Nodo, Producto, UserCard } from '../../../core/models/auth.models';
import { CatalogTabComponent } from './catalog-tab.component';

const getMockNodo = (overrides: Partial<Nodo> = {}): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Juan',
  ...overrides,
});

const getMockProducto = (overrides: Partial<Producto> = {}): Producto => ({
  id: 'prod-1',
  name: 'YERBA MATE',
  price: 2000,
  retail_price: 2500,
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
  unitsBought: 3,
  unitsLeft: 7,
  progress: 30,
  ...overrides,
});

const getMockCard = (overrides: Partial<UserCard> = {}): UserCard => ({
  id: 'card-1',
  profile_id: 'u-1',
  card_id: 'mp-1',
  last_four: '4242',
  brand: 'VISA',
  expiration_mo: 5,
  expiration_yr: 2031,
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('CatalogTabComponent', () => {
  let component: CatalogTabComponent;
  let fixture: ComponentFixture<CatalogTabComponent>;
  let queryParamsSubject: BehaviorSubject<Record<string, any>>;
  let appFacadeSpy: any;
  let toastSpy: jasmine.SpyObj<ToastService>;
  let alertControllerSpy: jasmine.SpyObj<AlertController>;
  let routerSpy: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    queryParamsSubject = new BehaviorSubject<Record<string, any>>({});
    appFacadeSpy = {
      currentUser$: new BehaviorSubject(null).asObservable(),
      currentUserValue: null,
      getCategorias: jasmine.createSpy('getCategorias').and.resolveTo({
        data: [{ id: 'cat-1', name: 'Almacén' }],
        error: null,
      }),
      getProductos: jasmine.createSpy('getProductos').and.resolveTo({
        data: [getMockProducto()],
        error: null,
      }),
      getActiveBuyGroups: jasmine.createSpy('getActiveBuyGroups').and.resolveTo({
        data: [getMockGroup()],
        error: null,
      }),
      getNodos: jasmine.createSpy('getNodos').and.resolveTo({
        data: [getMockNodo(), getMockNodo({ id: 'node-2', name: 'Nodo Norte' })],
        error: null,
      }),
      updateProfile: jasmine.createSpy('updateProfile').and.resolveTo({
        user: { id: 'u-1', default_node_id: 'node-2' },
        error: null,
      }),
      listSavedCards: jasmine.createSpy('listSavedCards').and.resolveTo({ data: [], error: null }),
    };
    toastSpy = jasmine.createSpyObj<ToastService>('ToastService', ['showError', 'showSuccess']);
    alertControllerSpy = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    alertControllerSpy.create.and.resolveTo({ present: jasmine.createSpy('present').and.resolveTo() } as any);
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);

    await TestBed.configureTestingModule({
      imports: [CatalogTabComponent],
      providers: [
        { provide: AppFacadeService, useValue: appFacadeSpy },
        { provide: ToastService, useValue: toastSpy },
        { provide: AlertController, useValue: alertControllerSpy },
        { provide: Router, useValue: routerSpy },
        { provide: ActivatedRoute, useValue: { queryParams: queryParamsSubject.asObservable() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CatalogTabComponent);
    component = fixture.componentInstance;
    component.activeNode = getMockNodo();
    fixture.detectChanges();
  });

  it('should render an accessible skeleton grid while products load', () => {
    component.isLoadingProducts = true;
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const status = host.querySelector('[role="status"]');
    expect(status?.getAttribute('aria-label')).toBe('Cargando productos');
    expect(status?.children.length).toBe(8);
    expect(host.querySelector('ion-spinner')).toBeNull();

    component.isLoadingProducts = false;
    fixture.detectChanges();
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('should load categories, products, and active groups and react to node changes', async () => {
    await Promise.resolve();
    expect(component.categories().length).toBe(1);
    expect(component.filteredProducts.length).toBe(1);
    expect(component.hasMoreProducts()).toBeFalse();
    expect(component.isGroupActive('prod-1')).toBeTrue();
    expect(component.isGroupActive(undefined)).toBeFalse();
    expect(component.getGroupForProduct('prod-1')?.id).toBe('grp-1');
    expect(component.getGroupForProduct(undefined)).toBeNull();

    component.activeNode = null;
    component.ngOnChanges({ activeNode: new SimpleChange(getMockNodo(), null, false) });
    expect(component.activeGroups).toEqual([]);
  });

  it('should debounce search terms, filter categories, paginate, and handle load errors', fakeAsync(() => {
    tick();
    appFacadeSpy.getProductos.calls.reset();

    component.onSearch({ target: { value: 'ye' } } as any);
    tick(400);
    expect(appFacadeSpy.getProductos).not.toHaveBeenCalled();

    component.onSearch({ target: { value: 'yerba' } } as any);
    tick(400);
    expect(component.searchQuery()).toBe('yerba');
    expect(appFacadeSpy.getProductos).toHaveBeenCalled();

    component.selectCategory('cat-1');
    tick();
    expect(component.selectedCategory()).toBe('cat-1');

    const completeSpy = jasmine.createSpy('complete');
    appFacadeSpy.getProductos.and.resolveTo({
      data: [getMockProducto({ id: 'prod-2', name: 'Arroz' })],
      error: null,
    });
    component.loadMore({ target: { complete: completeSpy } });
    tick();
    expect(component.products.length).toBe(2);
    expect(completeSpy).toHaveBeenCalled();

    appFacadeSpy.getProductos.and.resolveTo({
      data: null,
      error: { code: 'api/500', message: 'Error catálogo' },
    });
    component.loadProducts();
    tick();
    expect(component.errorMessage).toBe('Error catálogo');
  }));

  it('should format helper values and handle query param modal flows', async () => {
    await Promise.resolve();

    expect(component.calculateSavings(2000, 2500)).toBe(20);
    expect(component.calculateSavings(2000, 0)).toBe(0);
    expect(component.formatProductName(undefined)).toBe('');
    expect(component.formatProductName('  YERBA MATE  ')).toBe('Yerba mate');
    expect(component.formatCardOptionText(getMockCard())).toBe('Visa •••• 4242 (05/31)');
    expect(component.formatCardOptionText(getMockCard({ brand: '', expiration_yr: 31 }))).toBe(
      'Tarjeta •••• 4242 (05/31)',
    );

    component.onProductClick(getMockProducto());
    expect(routerSpy.navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({ queryParams: { productId: 'prod-1', nodeId: 'node-1' } }),
    );

    await component.handleQueryProduct('missing');
    expect(toastSpy.showError).toHaveBeenCalledWith('El producto no está disponible.');

    await component.handleQueryProduct('prod-1', 'node-1');
    expect(component.isModalOpen()).toBeTrue();
    component.closeDetailModal();
    expect(component.isModalOpen()).toBeFalse();
    expect(component.selectedProduct()).toBeNull();
  });

  it('should prompt to change pickup node when query nodeId differs from activeNode', async () => {
    await Promise.resolve();
    let capturedOptions: any;
    alertControllerSpy.create.and.callFake(async (options: any) => {
      capturedOptions = options;
      return { present: jasmine.createSpy('present').and.resolveTo() } as any;
    });

    await component.handleQueryProduct('prod-1', 'node-2');
    expect(alertControllerSpy.create).toHaveBeenCalled();

    capturedOptions.buttons[0].handler();
    expect(routerSpy.navigate).toHaveBeenCalled();

    appFacadeSpy.updateProfile.and.resolveTo({
      user: null,
      error: { code: 'api/500', message: 'fail' },
    });
    await capturedOptions.buttons[1].handler();
    expect(toastSpy.showError).toHaveBeenCalledWith(
      'No se pudo cambiar el punto de retiro: fail',
    );

    appFacadeSpy.updateProfile.and.resolveTo({ user: { id: 'u-1' }, error: null });
    component.activeNode = getMockNodo({ id: 'node-2', name: 'Nodo Norte' });
    await capturedOptions.buttons[1].handler();
    expect(toastSpy.showSuccess).toHaveBeenCalledWith('Cambiado al Punto de Retiro: Nodo Norte');
    expect(component.isModalOpen()).toBeTrue();
  });
});
