import { TestBed } from '@angular/core/testing';
import { Categoria, Producto } from '../models/auth.models';
import { AuthService } from './auth.service';
import { ProductService } from './product.service';

const getMockProducto = (overrides: Partial<Producto> = {}): Producto => ({
  id: 'prod-1',
  name: 'Yerba Mate',
  price: 2500,
  bulk_size: 12,
  stock: 20,
  ...overrides,
});

const getMockCategoria = (overrides: Partial<Categoria> = {}): Categoria => ({
  id: 'cat-1',
  name: 'Almacén',
  ...overrides,
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('ProductService', () => {
  let service: ProductService;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    const authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['getSessionToken']);
    authServiceSpy.getSessionToken.and.resolveTo('jwt-tok');
    fetchSpy = spyOn(window, 'fetch').and.callFake(async () => jsonResponse([]));

    TestBed.configureTestingModule({
      providers: [ProductService, { provide: AuthService, useValue: authServiceSpy }],
    });

    service = TestBed.inject(ProductService);
  });

  it('should normalize array and paginated products responses with query filters', async () => {
    const product = getMockProducto();
    fetchSpy.and.resolveTo(jsonResponse([product]));

    const arrayRes = await service.getProductos();
    expect(arrayRes.data).toEqual([product]);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/products$/);

    fetchSpy.and.resolveTo(jsonResponse({ items: [product] }));
    const pagedRes = await service.getProductos({
      search: 'yerba',
      categoryId: 'cat-1',
      page: 2,
      limit: 10,
      onlyWithStock: true,
    });
    expect(pagedRes.data).toEqual([product]);
    const url = fetchSpy.calls.mostRecent().args[0] as string;
    expect(url).toContain('search=yerba');
    expect(url).toContain('categoryId=cat-1');
    expect(url).toContain('page=2');
    expect(url).toContain('limit=10');
    expect(url).toContain('onlyWithStock=true');

    fetchSpy.and.resolveTo(jsonResponse({}));
    const emptyItemsRes = await service.getProductos();
    expect(emptyItemsRes.data).toEqual([]);

    fetchSpy.and.resolveTo(jsonResponse({ message: 'Error' }, 500));
    const errRes = await service.getProductos();
    expect(errRes.data).toBeNull();
    expect(errRes.error?.code).toBe('api/500');
  });

  it('should fetch categories and perform product CRUD operations', async () => {
    const category = getMockCategoria();
    const product = getMockProducto();

    fetchSpy.and.resolveTo(jsonResponse([category]));
    expect((await service.getCategorias()).data).toEqual([category]);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/products\/categories$/);

    fetchSpy.and.resolveTo(jsonResponse(product));
    expect((await service.createProducto(product)).data).toEqual(product);
    expect(fetchSpy.calls.mostRecent().args[1].method).toBe('POST');

    fetchSpy.and.resolveTo(jsonResponse({ ...product, price: 2700 }));
    expect((await service.updateProducto('prod-1', { price: 2700 })).data?.price).toBe(2700);
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/products\/prod-1$/);
    expect(fetchSpy.calls.mostRecent().args[1].method).toBe('PATCH');

    fetchSpy.and.resolveTo(new Response(null, { status: 204 }));
    expect(await service.deleteProducto('prod-1')).toEqual({ success: true, error: null });

    fetchSpy.and.resolveTo(jsonResponse({ message: 'In use' }, 409));
    expect((await service.deleteProducto('prod-1')).success).toBeFalse();
  });

  it('should upload catalog file as FormData', async () => {
    const file = new File(['name,price\nArroz,1000'], 'catalog.csv', { type: 'text/csv' });
    fetchSpy.and.resolveTo(jsonResponse({ importedCount: 1, categoriesCreated: 0 }));

    const res = await service.importCatalog(file);
    expect(res.data).toEqual({ importedCount: 1, categoriesCreated: 0 });
    expect(fetchSpy.calls.mostRecent().args[0]).toMatch(/\/products\/import$/);
    expect(fetchSpy.calls.mostRecent().args[1].body instanceof FormData).toBeTrue();
  });
});
