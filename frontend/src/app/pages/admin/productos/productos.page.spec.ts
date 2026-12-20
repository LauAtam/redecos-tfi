import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IonModal, NavController } from '@ionic/angular/standalone';
import { ProductosPage } from './productos.page';
import { AppFacadeService } from '../../../app-facade.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { Categoria, Producto } from '../../../core/models/auth.models';

const getMockProducto = (overrides?: Partial<Producto>): Producto => ({
  id: 'prod-1',
  name: 'Aceite de Girasol',
  description: 'Botella 900ml',
  price: 1200,
  bulk_size: 12,
  retail_price: 1800,
  image_url: 'https://cdn.example.com/aceite.jpg',
  category_id: 'cat-1',
  stock: 24,
  ...overrides,
});

const getMockCategoria = (overrides?: Partial<Categoria>): Categoria => ({
  id: 'cat-1',
  name: 'Almacén',
  ...overrides,
});

describe('ProductosPage', () => {
  let component: ProductosPage;
  let fixture: ComponentFixture<ProductosPage>;
  let mockFacade: jasmine.SpyObj<AppFacadeService>;
  let mockToast: jasmine.SpyObj<ToastService>;
  let mockConfirm: jasmine.SpyObj<ConfirmService>;

  beforeEach(async () => {
    mockFacade = jasmine.createSpyObj<AppFacadeService>('AppFacadeService', [
      'getCategorias',
      'getProductos',
      'createProducto',
      'updateProducto',
      'deleteProducto',
      'importCatalog',
    ]);
    mockToast = jasmine.createSpyObj<ToastService>('ToastService', ['showSuccess', 'showError']);
    mockConfirm = jasmine.createSpyObj<ConfirmService>('ConfirmService', ['confirm']);
    mockConfirm.confirm.and.resolveTo(true);
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    mockFacade.getCategorias.and.resolveTo({ data: [getMockCategoria()], error: null });
    mockFacade.getProductos.and.resolveTo({ data: [getMockProducto()], error: null });
    mockFacade.createProducto.and.resolveTo({
      data: getMockProducto({ id: 'prod-2' }),
      error: null,
    });
    mockFacade.updateProducto.and.resolveTo({
      data: getMockProducto({ id: 'prod-1', name: 'Aceite Actualizado' }),
      error: null,
    });
    mockFacade.deleteProducto.and.resolveTo({ success: true, error: null });
    mockFacade.importCatalog.and.resolveTo({
      data: { importedCount: 5, categoriesCreated: 2 },
      error: null,
    });

    await TestBed.configureTestingModule({
      imports: [ProductosPage],
      providers: [
        provideRouter([]),
        { provide: AppFacadeService, useValue: mockFacade },
        { provide: ToastService, useValue: mockToast },
        { provide: ConfirmService, useValue: mockConfirm },
        { provide: NavController, useValue: mockNavCtrl },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProductosPage);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should load categories and products on init and mark no more pages when below limit', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    expect(component.categorias.length).toBe(1);
    expect(component.productos.length).toBe(1);
    expect(component.hasMoreProducts).toBeFalse();
    expect(component.isLoading).toBeFalse();
    expect(component.f['name']).toBeDefined();
  }));

  it('should handle errors and null data in loadProductos and loadCategorias', fakeAsync(() => {
    mockFacade.getCategorias.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error categorías' },
    });
    mockFacade.getProductos.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error productos' },
    });

    fixture.detectChanges();
    tick();

    expect(component.categorias).toEqual([]);
    expect(component.loadError).toBe('Error productos');
    expect(component.errorMessage).toBe('Error productos');

    mockFacade.getProductos.and.resolveTo({ data: null, error: null });
    component.loadProductos();
    tick();
    expect(component.loadError).toBeNull();
    expect(component.productos).toEqual([]);
  }));

  it('should append products on loadMore, toast on append error, and complete infinite scroll event', fakeAsync(() => {
    const fullPage = Array.from({ length: 20 }, (_, i) => getMockProducto({ id: `p-${i}` }));
    mockFacade.getProductos.and.resolveTo({ data: fullPage, error: null });
    fixture.detectChanges();
    tick();
    expect(component.hasMoreProducts).toBeTrue();

    mockFacade.getProductos.and.resolveTo({
      data: [getMockProducto({ id: 'p-20' })],
      error: null,
    });
    const completeSpy = jasmine.createSpy('complete');
    component.loadMore({ target: { complete: completeSpy } });
    tick();

    expect(component.currentPage).toBe(2);
    expect(component.productos.length).toBe(21);
    expect(component.hasMoreProducts).toBeFalse();
    expect(completeSpy).toHaveBeenCalled();

    mockFacade.getProductos.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error al paginar' },
    });
    component.loadMore({ target: { complete: completeSpy } });
    tick();
    expect(mockToast.showError).toHaveBeenCalledWith('Error al paginar');
  }));

  it('should filter by category, clear filters, and debounce search terms with min length 3', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    mockFacade.getProductos.calls.reset();

    component.selectCategory('cat-1');
    tick();
    expect(component.selectedCategoryId).toBe('cat-1');
    expect(component.hasActiveFilters).toBeTrue();
    expect(mockFacade.getProductos).toHaveBeenCalledWith(
      jasmine.objectContaining({ categoryId: 'cat-1' }),
    );

    mockFacade.getProductos.calls.reset();
    component.onSearch({ target: { value: 'ab' } });
    expect(component.showMinSearchHint).toBeTrue();
    tick(350);
    expect(mockFacade.getProductos).not.toHaveBeenCalled();

    component.onSearch({ target: { value: '  aceite  ' } });
    expect(component.showMinSearchHint).toBeFalse();
    tick(350);
    expect(component.searchQuery).toBe('aceite');
    expect(mockFacade.getProductos).toHaveBeenCalledWith(
      jasmine.objectContaining({ search: 'aceite' }),
    );

    mockFacade.getProductos.calls.reset();
    component.clearFilters();
    tick();
    expect(component.rawSearch).toBe('');
    expect(component.searchQuery).toBe('');
    expect(component.selectedCategoryId).toBeNull();
    expect(component.hasActiveFilters).toBeFalse();
    expect(mockFacade.getProductos).toHaveBeenCalled();
  }));

  it('should validate integer fields, retail_price >= price, and reset stock to 0', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    component.toggleForm(true);
    component.productoForm.patchValue({
      name: 'Fideos',
      price: 1000,
      retail_price: 800,
      bulk_size: 2.5,
      stock: 1.5,
    });

    expect(component.productoForm.hasError('retailBelowPrice')).toBeTrue();
    expect(component.f['bulk_size'].hasError('pattern')).toBeTrue();
    expect(component.f['stock'].hasError('pattern')).toBeTrue();
    expect(component.productoForm.invalid).toBeTrue();

    component.productoForm.patchValue({
      retail_price: 1000,
      bulk_size: 10,
      stock: 5,
    });
    expect(component.productoForm.valid).toBeTrue();

    component.toggleForm(false);
    expect(component.f['stock'].value).toBe(0);
  }));

  it('should validate form and create a product on submit, reloading when filters are active', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    component.onSubmit();
    tick();
    expect(component.f['name'].touched).toBeTrue();
    expect(mockFacade.createProducto).not.toHaveBeenCalled();

    component.toggleForm(true);
    component.productoForm.setValue({
      name: 'Fideos Tirabuzón',
      description: 'Paquete 500g',
      price: 900,
      bulk_size: 10,
      image_url: 'https://cdn.example.com/fideos.jpg',
      category_id: 'cat-1',
      retail_price: 1300,
      stock: 15,
    });
    component.onSubmit();
    tick();

    expect(mockFacade.createProducto).toHaveBeenCalled();
    expect(component.productos[0].id).toBe('prod-2');
    expect(mockToast.showSuccess).toHaveBeenCalled();
    expect(component.showForm).toBeFalse();

    mockFacade.getProductos.calls.reset();
    component.selectedCategoryId = 'cat-1';
    component.toggleForm(true);
    component.productoForm.patchValue({
      name: 'Yerba Mate',
      price: 1500,
      bulk_size: 6,
      stock: 12,
    });
    component.onSubmit();
    tick();
    expect(mockFacade.getProductos).toHaveBeenCalled();
  }));

  it('should handle create product error without closing the form', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    mockFacade.createProducto.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'Error al crear' },
    });
    component.toggleForm(true);
    component.productoForm.patchValue({
      name: 'Arroz Largo',
      price: 1000,
      bulk_size: 10,
      stock: 5,
    });
    component.onCreateProducto();
    tick();

    expect(component.errorMessage).toBe('Error al crear');
    expect(mockToast.showError).toHaveBeenCalledWith('Error al crear');
    expect(component.showForm).toBeTrue();
  }));

  it('should edit and update product, and handle update errors', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    const prod = getMockProducto({ id: 'prod-1', name: 'Aceite Viejo' });
    component.productos = [prod];
    component.onEditProduct(prod);

    expect(component.isEditing).toBeTrue();
    expect(component.editingProductId).toBe('prod-1');
    expect(component.showForm).toBeTrue();

    component.onSubmit();
    tick();

    expect(mockFacade.updateProducto).toHaveBeenCalledWith(
      'prod-1',
      jasmine.objectContaining({ name: 'Aceite Viejo' }),
    );
    expect(component.productos[0].name).toBe('Aceite Actualizado');
    expect(mockToast.showSuccess).toHaveBeenCalled();
    expect(component.showForm).toBeFalse();
    expect(component.isEditing).toBeFalse();
    expect(component.editingProductId).toBeNull();

    mockFacade.updateProducto.and.resolveTo({
      data: null,
      error: { code: 'ERR', message: 'No se pudo actualizar' },
    });
    component.onEditProduct(
      getMockProducto({
        id: 'prod-1',
        description: undefined,
        image_url: undefined,
        category_id: undefined,
        retail_price: undefined,
        stock: undefined,
      }),
    );
    component.onUpdateProduct();
    tick();

    expect(component.errorMessage).toBe('No se pudo actualizar');
    expect(mockToast.showError).toHaveBeenCalledWith('No se pudo actualizar');
  }));

  it('should delete product via ConfirmService and handle cancel, missing id, and delete error', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    component.onDeleteProduct(getMockProducto({ id: undefined }));
    tick();
    expect(mockConfirm.confirm).not.toHaveBeenCalled();

    const prod = getMockProducto({ id: 'prod-1', name: 'Aceite' });
    component.productos = [prod];

    mockConfirm.confirm.and.resolveTo(false);
    component.onDeleteProduct(prod);
    tick();
    expect(mockFacade.deleteProducto).not.toHaveBeenCalled();

    mockConfirm.confirm.and.resolveTo(true);
    component.onDeleteProduct(prod);
    tick();

    expect(mockConfirm.confirm).toHaveBeenCalledWith(
      jasmine.objectContaining({ destructive: true, confirmText: 'Eliminar' }),
    );
    expect(mockFacade.deleteProducto).toHaveBeenCalledWith('prod-1');
    expect(component.productos.length).toBe(0);
    expect(mockToast.showSuccess).toHaveBeenCalled();

    mockFacade.deleteProducto.and.resolveTo({
      success: false,
      error: { code: 'ERR', message: 'No se pudo eliminar' },
    });
    component.onDeleteProduct(prod);
    tick();

    expect(mockToast.showError).toHaveBeenCalledWith('No se pudo eliminar');
  }));

  it('should open detail modal, close via IonModal or fallback, edit and delete from detail', () => {
    spyOn(component, 'onDeleteProduct');

    const prod = getMockProducto();
    component.showProductDetail(prod);
    expect(component.isDetailModalOpen).toBeTrue();
    expect(component.selectedProduct).toBe(prod);

    component.detailModal = undefined;
    component.closeProductDetail();
    expect(component.isDetailModalOpen).toBeFalse();
    expect(component.selectedProduct).toBeNull();

    const dismissSpy = jasmine.createSpy('dismiss').and.resolveTo(true);
    component.detailModal = { dismiss: dismissSpy } as unknown as IonModal;
    component.showProductDetail(prod);
    component.closeProductDetail();
    expect(dismissSpy).toHaveBeenCalledTimes(1);

    component.showProductDetail(prod);
    component.editProductFromDetail();
    expect(component.isDetailModalOpen).toBeFalse();
    expect(component.isEditing).toBeTrue();

    component.showProductDetail(prod);
    component.deleteProductFromDetail();
    expect(component.isDetailModalOpen).toBeFalse();
    expect(component.onDeleteProduct).toHaveBeenCalledWith(prod);
  });

  it('should format product names and ARS prices via shared helpers', () => {
    expect(component.formatProductName('')).toBe('');
    expect(component.formatProductName('  fIDEOS secos ')).toBe('Fideos secos');
    expect(component.formatPrice(undefined)).toContain('0,00');
    expect(component.formatPrice(1234.5)).toContain('1.234,50');
  });

  it('should trigger CSV upload using isImportingCsv without blanking the grid', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    const clickSpy = jasmine.createSpy('click');
    component.csvFileInput = { nativeElement: { click: clickSpy } as unknown as HTMLInputElement };
    component.triggerCsvUpload();
    expect(clickSpy).toHaveBeenCalled();

    component.onCsvFileSelected({ target: { files: [] } } as unknown as Event);
    tick();
    expect(mockFacade.importCatalog).not.toHaveBeenCalled();

    let resolveImport!: (res: { data: { importedCount: number; categoriesCreated: number }; error: null }) => void;
    mockFacade.importCatalog.and.callFake(
      () => new Promise((resolve) => { resolveImport = resolve; }),
    );
    const file = new File(['name,price'], 'catalogo.csv', { type: 'text/csv' });
    const mockInput = { files: [file], value: 'catalogo.csv' };
    mockFacade.getCategorias.calls.reset();
    mockFacade.getProductos.calls.reset();

    const importPromise = component.onCsvFileSelected({ target: mockInput } as unknown as Event);
    expect(component.isImportingCsv).toBeTrue();
    expect(component.isLoading).toBeFalse();

    resolveImport({ data: { importedCount: 5, categoriesCreated: 2 }, error: null });
    tick();
    void importPromise;

    expect(component.isImportingCsv).toBeFalse();
    expect(mockFacade.importCatalog).toHaveBeenCalledWith(file);
    expect(mockInput.value).toBe('');
    expect(mockToast.showSuccess).toHaveBeenCalledWith(
      'Importación exitosa: se crearon/actualizaron 5 productos y 2 categorías.',
    );
    expect(mockFacade.getCategorias).toHaveBeenCalled();
    expect(mockFacade.getProductos).toHaveBeenCalled();

    mockFacade.importCatalog.and.resolveTo({
      data: null,
      error: { code: 'CSV_ERR', message: 'CSV inválido' },
    });
    mockInput.value = 'bad.csv';
    component.onCsvFileSelected({ target: mockInput } as unknown as Event);
    tick();

    expect(mockInput.value).toBe('');
    expect(mockToast.showError).toHaveBeenCalledWith('CSV inválido');
  }));
});
