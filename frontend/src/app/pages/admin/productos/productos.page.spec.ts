import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  ActionSheetController,
  AlertButton,
  AlertController,
  NavController,
} from '@ionic/angular/standalone';
import { ProductosPage } from './productos.page';
import { AppFacadeService } from '../../../app-facade.service';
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
  let mockAlertCtrl: jasmine.SpyObj<AlertController>;
  let mockActionSheetCtrl: jasmine.SpyObj<ActionSheetController>;
  let mockAlert: { present: jasmine.Spy };
  let mockActionSheet: { present: jasmine.Spy };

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
    mockAlert = { present: jasmine.createSpy('present').and.resolveTo() };
    mockAlertCtrl = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    mockAlertCtrl.create.and.resolveTo(mockAlert as unknown as HTMLIonAlertElement);
    mockActionSheet = { present: jasmine.createSpy('present').and.resolveTo() };
    mockActionSheetCtrl = jasmine.createSpyObj<ActionSheetController>('ActionSheetController', [
      'create',
    ]);
    mockActionSheetCtrl.create.and.resolveTo(
      mockActionSheet as unknown as HTMLIonActionSheetElement,
    );
    const mockNavCtrl = jasmine.createSpyObj<NavController>('NavController', [
      'navigateBack',
      'navigateForward',
    ]);

    mockFacade.getCategorias.and.resolveTo({ data: [getMockCategoria()], error: null });
    mockFacade.getProductos.and.resolveTo({ data: [getMockProducto()], error: null });
    mockFacade.createProducto.and.resolveTo({ data: getMockProducto({ id: 'prod-2' }), error: null });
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
        { provide: AlertController, useValue: mockAlertCtrl },
        { provide: ActionSheetController, useValue: mockActionSheetCtrl },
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
    expect(component.errorMessage).toBe('Error productos');

    mockFacade.getProductos.and.resolveTo({ data: null, error: null });
    component.loadProductos();
    tick();
    expect(component.productos).toEqual([]);
  }));

  it('should append products on loadMore and complete infinite scroll event', fakeAsync(() => {
    const fullPage = Array.from({ length: 20 }, (_, i) => getMockProducto({ id: `p-${i}` }));
    mockFacade.getProductos.and.resolveTo({ data: fullPage, error: null });
    fixture.detectChanges();
    tick();
    expect(component.hasMoreProducts).toBeTrue();

    mockFacade.getProductos.and.resolveTo({ data: [getMockProducto({ id: 'p-20' })], error: null });
    const completeSpy = jasmine.createSpy('complete');
    component.loadMore({ target: { complete: completeSpy } });
    tick();

    expect(component.currentPage).toBe(2);
    expect(component.productos.length).toBe(21);
    expect(component.hasMoreProducts).toBeFalse();
    expect(completeSpy).toHaveBeenCalled();
  }));

  it('should filter by category and debounce search terms with min length 3', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    mockFacade.getProductos.calls.reset();

    component.selectCategory('cat-1');
    tick();
    expect(component.selectedCategoryId).toBe('cat-1');
    expect(mockFacade.getProductos).toHaveBeenCalledWith(
      jasmine.objectContaining({ categoryId: 'cat-1' }),
    );

    mockFacade.getProductos.calls.reset();
    component.onSearch({ target: { value: 'ab' } });
    tick(450);
    expect(mockFacade.getProductos).not.toHaveBeenCalled();

    component.onSearch({ target: { value: '  aceite  ' } });
    tick(450);
    expect(component.searchQuery).toBe('aceite');
    expect(mockFacade.getProductos).toHaveBeenCalledWith(
      jasmine.objectContaining({ search: 'aceite' }),
    );

    mockFacade.getProductos.calls.reset();
    component.onSearch({ target: { value: '' } });
    tick(450);
    expect(component.searchQuery).toBe('');
    expect(mockFacade.getProductos).toHaveBeenCalled();
  }));

  it('should validate form and create a product on submit', fakeAsync(() => {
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
    component.onEditProduct(getMockProducto({ id: 'prod-1', description: undefined, image_url: undefined, category_id: undefined, retail_price: undefined, stock: undefined }));
    component.onUpdateProduct();
    tick();

    expect(component.errorMessage).toBe('No se pudo actualizar');
    expect(mockToast.showError).toHaveBeenCalledWith('No se pudo actualizar');
  }));

  it('should delete product via alert confirm handler and handle delete error', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    const prod = getMockProducto({ id: 'prod-1', name: 'Aceite' });
    component.productos = [prod];
    component.onDeleteProduct(prod);
    tick();

    expect(mockAlert.present).toHaveBeenCalled();
    const alertArgs = mockAlertCtrl.create.calls.mostRecent().args[0];
    const destructiveBtn = alertArgs?.buttons?.[1] as AlertButton;
    destructiveBtn.handler?.(undefined);
    tick();

    expect(mockFacade.deleteProducto).toHaveBeenCalledWith('prod-1');
    expect(component.productos.length).toBe(0);
    expect(mockToast.showSuccess).toHaveBeenCalled();

    mockFacade.deleteProducto.and.resolveTo({
      success: false,
      error: { code: 'ERR', message: 'No se pudo eliminar' },
    });
    destructiveBtn.handler?.(undefined);
    tick();

    expect(mockToast.showError).toHaveBeenCalledWith('No se pudo eliminar');
  }));

  it('should open detail modal, edit from detail, and trigger action sheet delete', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    spyOn(console, 'log');
    spyOn(component, 'onDeleteProduct');

    // No selectedProduct -> action sheet no-op
    component.presentProductActionSheet();
    tick();
    expect(mockActionSheetCtrl.create).not.toHaveBeenCalled();

    const prod = getMockProducto();
    component.showProductDetail(prod);
    expect(component.isDetailModalOpen).toBeTrue();
    expect(component.selectedProduct).toBe(prod);

    component.editProductFromDetail();
    expect(component.isDetailModalOpen).toBeFalse();
    expect(component.isEditing).toBeTrue();

    component.showProductDetail(prod);
    component.presentProductActionSheet();
    tick();

    expect(mockActionSheet.present).toHaveBeenCalled();
    const sheetArgs = mockActionSheetCtrl.create.calls.mostRecent().args[0];
    const deleteBtn = sheetArgs?.buttons?.[0] as { handler: () => void };
    deleteBtn.handler();

    expect(component.isDetailModalOpen).toBeFalse();
    expect(component.onDeleteProduct).toHaveBeenCalledWith(prod);
  }));

  it('should format product names and ARS prices', () => {
    expect(component.formatProductName('')).toBe('');
    expect(component.formatProductName('  fIDEOS secos ')).toBe('Fideos secos');
    expect(component.formatPrice(undefined)).toBe('$0,00');
    expect(component.formatPrice(1234.5)).toContain('1.234,50');
  });

  it('should trigger CSV input click and handle importCatalog success, error, and empty file list', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    const clickSpy = jasmine.createSpy('click');
    component.csvFileInput = { nativeElement: { click: clickSpy } as unknown as HTMLInputElement };
    component.triggerCsvUpload();
    expect(clickSpy).toHaveBeenCalled();

    // Empty files -> no-op
    component.onCsvFileSelected({ target: { files: [] } } as unknown as Event);
    tick();
    expect(mockFacade.importCatalog).not.toHaveBeenCalled();

    const file = new File(['name,price'], 'catalogo.csv', { type: 'text/csv' });
    const mockInput = { files: [file], value: 'catalogo.csv' };
    mockFacade.getCategorias.calls.reset();
    mockFacade.getProductos.calls.reset();

    component.onCsvFileSelected({ target: mockInput } as unknown as Event);
    tick();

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
