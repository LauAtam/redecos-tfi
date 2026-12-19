import { Test, TestingModule } from '@nestjs/testing';
import { ProductsService } from './products.service';
import { ProductsRepository } from './interfaces/products-repository.interface';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('ProductsService', () => {
  let service: ProductsService;

  const mockProductsRepository = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    findCategories: jest.fn(),
    bulkUpsert: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        {
          provide: ProductsRepository,
          useValue: mockProductsRepository,
        },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);

    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should return an array of products', async () => {
      const result = [{ id: '1', name: 'Product 1' }];
      mockProductsRepository.findAll.mockResolvedValueOnce(result);

      expect(await service.findAll()).toBe(result);
      expect(mockProductsRepository.findAll).toHaveBeenCalled();
    });

    it('should call repository with filters', async () => {
      const result = [{ id: '1', name: 'Product 1' }];
      const filters = {
        search: 'test',
        categoryId: 'cat-1',
        page: 1,
        limit: 10,
      };
      mockProductsRepository.findAll.mockResolvedValueOnce(result);

      expect(await service.findAll(filters)).toBe(result);
      expect(mockProductsRepository.findAll).toHaveBeenCalledWith(filters);
    });
  });

  describe('findOne', () => {
    it('should return a single product', async () => {
      const result = { id: '1', name: 'Product 1' };
      mockProductsRepository.findOne.mockResolvedValueOnce(result);

      expect(await service.findOne('1')).toBe(result);
      expect(mockProductsRepository.findOne).toHaveBeenCalledWith('1');
    });

    it('should throw NotFoundException if product not found', async () => {
      mockProductsRepository.findOne.mockRejectedValueOnce(
        new NotFoundException(),
      );

      await expect(service.findOne('1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('should create a new product', async () => {
      const dto = { name: 'New Product', price: 100, bulk_size: 10, stock: 5 };
      const result = { id: '1', ...dto };
      mockProductsRepository.create.mockResolvedValueOnce(result);

      expect(await service.create(dto)).toBe(result);
      expect(mockProductsRepository.create).toHaveBeenCalledWith(dto);
    });
  });

  describe('findCategories', () => {
    it('should return categories', async () => {
      const result = [{ id: 'cat-1', name: 'Category 1' }];
      mockProductsRepository.findCategories.mockResolvedValueOnce(result);

      expect(await service.findCategories()).toBe(result);
      expect(mockProductsRepository.findCategories).toHaveBeenCalled();
    });
  });

  describe('image URL & CSV validation', () => {
    it('should reject javascript: image URLs on product create', async () => {
      await expect(
        service.create({
          name: 'Malicious',
          price: 100,
          bulk_size: 2,
          image_url: 'javascript:alert(1)',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject CSV missing required columns', async () => {
      const buf = Buffer.from('Categoria,Nombre\nAlmacen,Yerba\n', 'utf-8');
      await expect(service.importFromCsv(buf)).rejects.toThrow(BadRequestException);
    });

    it('should reject CSV with negative price or invalid stock', async () => {
      const buf = Buffer.from(
        'Nombre_Producto,Precio_Mayorista,Tamano_Bulto,Stock\nYerba,-10,2,5\n',
        'utf-8',
      );
      await expect(service.importFromCsv(buf)).rejects.toThrow(BadRequestException);

      const badStockBuf = Buffer.from(
        'Nombre_Producto,Precio_Mayorista,Tamano_Bulto,Stock\nYerba,100,2,-1\n',
        'utf-8',
      );
      await expect(service.importFromCsv(badStockBuf)).rejects.toThrow(BadRequestException);
    });

    it('should parse valid CSV rows and delegate to bulkUpsert', async () => {
      const buf = Buffer.from(
        'Categoria,Nombre_Producto,Precio_Mayorista,Tamano_Bulto,URL_Imagen,Precio_Minorista,Stock\nAlmacen,Yerba 1kg,2500,4,https://cdn.example.com/yerba.jpg,3200,10\n',
        'utf-8',
      );
      mockProductsRepository.bulkUpsert.mockResolvedValueOnce({ importedCount: 1, categoriesCreated: 1 });

      const res = await service.importFromCsv(buf);
      expect(res).toEqual({ importedCount: 1, categoriesCreated: 1 });
      expect(mockProductsRepository.bulkUpsert).toHaveBeenCalledWith([
        {
          category: 'Almacen',
          name: 'Yerba 1kg',
          description: null,
          price: 2500,
          bulk_size: 4,
          image_url: 'https://cdn.example.com/yerba.jpg',
          retail_price: 3200,
          stock: 10,
        },
      ]);
    });

    it('should validate image_url on update, delegate remove, and handle quoted CSV edge cases', async () => {
      mockProductsRepository.update.mockResolvedValueOnce({ id: '1', image_url: 'https://cdn.example.com/u.jpg' });
      await service.update('1', { image_url: ' https://cdn.example.com/u.jpg ' });
      expect(mockProductsRepository.update).toHaveBeenCalledWith('1', {
        image_url: 'https://cdn.example.com/u.jpg',
      });

      mockProductsRepository.update.mockResolvedValueOnce({ id: '1', name: 'Renamed' });
      await service.update('1', { name: 'Renamed' });

      mockProductsRepository.remove.mockResolvedValueOnce({ deleted: true });
      await expect(service.remove('1')).resolves.toEqual({ deleted: true });

      const quotedBuf = Buffer.from(
        '\uFEFFCategoria,Nombre_Producto,Descripcion,Precio_Mayorista,Tamano_Bulto,Precio_Minorista,Stock\r\nAlmacen,"Yerba ""Suave""",Pack x10,2000,10,2500,4\r\n\r\n',
        'utf-8',
      );
      mockProductsRepository.bulkUpsert.mockResolvedValueOnce({ importedCount: 1, categoriesCreated: 1 });
      await service.importFromCsv(quotedBuf);
      expect(mockProductsRepository.bulkUpsert).toHaveBeenLastCalledWith([
        expect.objectContaining({ name: 'Yerba "Suave"', description: 'Pack x10' }),
      ]);

      await expect(service.importFromCsv(Buffer.from(''))).rejects.toThrow(BadRequestException);
      await expect(
        service.importFromCsv(
          Buffer.from('Nombre_Producto,Precio_Mayorista,Tamano_Bulto\nYerba,100,0\n'),
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.importFromCsv(
          Buffer.from('Nombre_Producto,Precio_Mayorista,Tamano_Bulto,Precio_Minorista\nYerba,100,2,-5\n'),
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.importFromCsv(
          Buffer.from('Nombre_Producto,Precio_Mayorista,Tamano_Bulto\n,100,2\n'),
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
