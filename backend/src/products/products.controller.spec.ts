import { BadRequestException } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

const getMockProductsService = () => ({
  findAll: jest.fn(),
  findCategories: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
  importFromCsv: jest.fn(),
});

describe('ProductsController', () => {
  let controller: ProductsController;
  let service: ReturnType<typeof getMockProductsService>;

  beforeEach(() => {
    service = getMockProductsService();
    controller = new ProductsController(service as unknown as ProductsService);
  });

  describe('findAll', () => {
    it('normalizes defaults when no query parameters are supplied', () => {
      controller.findAll();
      expect(service.findAll).toHaveBeenCalledWith({
        search: undefined,
        categoryId: undefined,
        page: undefined,
        limit: undefined,
        onlyWithStock: true,
      });
    });

    it('clamps page and limit and respects onlyWithStock=false', () => {
      controller.findAll('cafe', 'cat-1', '0', '500', 'false');
      expect(service.findAll).toHaveBeenCalledWith({
        search: 'cafe',
        categoryId: 'cat-1',
        page: 1,
        limit: 100,
        onlyWithStock: false,
      });

      controller.findAll(undefined, undefined, '2', '0', 'true');
      expect(service.findAll).toHaveBeenLastCalledWith({
        search: undefined,
        categoryId: undefined,
        page: 2,
        limit: 1,
        onlyWithStock: true,
      });
    });

    it('falls back to default limit 20 when page is provided or limit is NaN', () => {
      controller.findAll(undefined, undefined, '3', undefined, undefined);
      expect(service.findAll).toHaveBeenCalledWith({
        search: undefined,
        categoryId: undefined,
        page: 3,
        limit: 20,
        onlyWithStock: true,
      });

      controller.findAll(undefined, undefined, 'abc', 'xyz', undefined);
      expect(service.findAll).toHaveBeenLastCalledWith({
        search: undefined,
        categoryId: undefined,
        page: 1,
        limit: 20,
        onlyWithStock: true,
      });
    });
  });

  it('delegates findCategories, findOne, create, update, remove', () => {
    controller.findCategories();
    expect(service.findCategories).toHaveBeenCalled();

    controller.findOne('p1');
    expect(service.findOne).toHaveBeenCalledWith('p1');

    const createDto = { name: 'Prod', price: 10, bulk_size: 2 };
    controller.create(createDto);
    expect(service.create).toHaveBeenCalledWith(createDto);

    const updateDto = { price: 20 };
    controller.update('p1', updateDto);
    expect(service.update).toHaveBeenCalledWith('p1', updateDto);

    controller.remove('p1');
    expect(service.remove).toHaveBeenCalledWith('p1');
  });

  describe('importProducts', () => {
    it('throws BadRequestException when file or buffer is missing', async () => {
      await expect(controller.importProducts(undefined)).rejects.toThrow(BadRequestException);
      await expect(controller.importProducts({})).rejects.toThrow(BadRequestException);
    });

    it('forwards CSV buffer to ProductsService.importFromCsv', async () => {
      const buffer = Buffer.from('name,price\nYerba,100');
      service.importFromCsv.mockResolvedValue({ importedCount: 1, categoriesCreated: 0 });

      const result = await controller.importProducts({ buffer });

      expect(service.importFromCsv).toHaveBeenCalledWith(buffer);
      expect(result).toEqual({ importedCount: 1, categoriesCreated: 0 });
    });
  });
});
