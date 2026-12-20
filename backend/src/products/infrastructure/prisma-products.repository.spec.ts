import { NotFoundException } from '@nestjs/common';
import { PrismaProductsRepository } from './prisma-products.repository';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateProductDto } from '../dto/create-product.dto';
import { UpdateProductDto } from '../dto/update-product.dto';

const getMockProduct = (overrides: Record<string, any> = {}) => ({
  id: 'prod-1',
  name: 'Yerba Mate 1kg',
  description: 'Pack mayorista',
  price: 2500,
  bulk_size: 10,
  image_url: 'https://cdn.example.com/yerba.jpg',
  category_id: 'cat-1',
  retail_price: 3500,
  stock: 20,
  categories: { id: 'cat-1', name: 'Almacen' },
  ...overrides,
});

const getMockPrisma = () => {
  const tx = {
    categories: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: 'cat-new', name: 'Bebidas' }),
    },
    productos: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  return {
    tx,
    prisma: {
      productos: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      categories: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (cb: (client: typeof tx) => any) => cb(tx)),
    },
  };
};

describe('PrismaProductsRepository', () => {
  let repo: PrismaProductsRepository;
  let prisma: ReturnType<typeof getMockPrisma>['prisma'];
  let tx: ReturnType<typeof getMockPrisma>['tx'];

  beforeEach(() => {
    const mocks = getMockPrisma();
    prisma = mocks.prisma;
    tx = mocks.tx;
    repo = new PrismaProductsRepository(prisma as unknown as PrismaService);
  });

  describe('findAll', () => {
    it('returns unpaginated products without filters', async () => {
      const products = [getMockProduct()];
      prisma.productos.findMany.mockResolvedValue(products);

      const result = await repo.findAll();

      expect(result).toEqual(products);
      expect(prisma.productos.findMany).toHaveBeenCalledWith({
        where: {},
        include: { categories: true },
      });
    });

    it('applies stock, categoryId, and case-insensitive search filters with pagination', async () => {
      const products = [getMockProduct()];
      prisma.productos.findMany.mockResolvedValue(products);
      prisma.productos.count.mockResolvedValue(15);

      const result = await repo.findAll({
        onlyWithStock: true,
        categoryId: 'cat-1',
        search: 'yerba',
        page: 2,
        limit: 5,
      });

      const expectedWhere = {
        stock: { gt: 0 },
        category_id: 'cat-1',
        OR: [
          { name: { contains: 'yerba', mode: 'insensitive' } },
          { description: { contains: 'yerba', mode: 'insensitive' } },
        ],
      };

      expect(prisma.productos.findMany).toHaveBeenCalledWith({
        where: expectedWhere,
        skip: 5,
        take: 5,
        include: { categories: true },
      });
      expect(prisma.productos.count).toHaveBeenCalledWith({ where: expectedWhere });
      expect(result).toEqual({
        items: products,
        total: 15,
        page: 2,
        limit: 5,
      });
    });
  });

  describe('findOne', () => {
    it('returns product when found', async () => {
      const product = getMockProduct();
      prisma.productos.findUnique.mockResolvedValue(product);

      await expect(repo.findOne('prod-1')).resolves.toEqual(product);
    });

    it('throws NotFoundException when missing', async () => {
      prisma.productos.findUnique.mockResolvedValue(null);

      await expect(repo.findOne('missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('maps explicit fields and applies null/0 defaults', async () => {
      const created = getMockProduct({ description: null, image_url: null, category_id: null, retail_price: null, stock: 0 });
      prisma.productos.create.mockResolvedValue(created);

      const dto: CreateProductDto = {
        name: 'Fideos',
        price: 1000,
        bulk_size: 12,
      };

      await expect(repo.create(dto)).resolves.toEqual(created);
      expect(prisma.productos.create).toHaveBeenCalledWith({
        data: {
          name: 'Fideos',
          description: null,
          price: 1000,
          bulk_size: 12,
          image_url: null,
          category_id: null,
          retail_price: null,
          stock: 0,
        },
        include: { categories: true },
      });
    });

    it('persists all provided optional fields', async () => {
      const dto: CreateProductDto = {
        name: 'Aceite',
        description: 'Girasol',
        price: 1800,
        bulk_size: 6,
        image_url: 'https://cdn.example.com/aceite.jpg',
        category_id: 'cat-2',
        retail_price: 2400,
        stock: 30,
      };
      prisma.productos.create.mockResolvedValue(getMockProduct(dto));

      await repo.create(dto);

      expect(prisma.productos.create).toHaveBeenCalledWith({
        data: dto,
        include: { categories: true },
      });
    });
  });

  describe('update', () => {
    it('updates only defined fields', async () => {
      const dto: UpdateProductDto = {
        name: 'Updated Name',
        description: 'Updated Desc',
        price: 3000,
        bulk_size: 8,
        image_url: 'https://cdn.example.com/new.jpg',
        category_id: 'cat-3',
        retail_price: 4000,
        stock: 50,
      };
      prisma.productos.update.mockResolvedValue(getMockProduct(dto));

      await repo.update('prod-1', dto);

      expect(prisma.productos.update).toHaveBeenCalledWith({
        where: { id: 'prod-1' },
        data: dto,
        include: { categories: true },
      });
    });

    it('handles empty update payload', async () => {
      prisma.productos.update.mockResolvedValue(getMockProduct());

      await repo.update('prod-1', {});

      expect(prisma.productos.update).toHaveBeenCalledWith({
        where: { id: 'prod-1' },
        data: {},
        include: { categories: true },
      });
    });

    it('maps Prisma P2025 error to NotFoundException', async () => {
      prisma.productos.update.mockRejectedValue({ code: 'P2025' });

      await expect(repo.update('missing', { name: 'X' })).rejects.toThrow(NotFoundException);
    });

    it('rethrows unexpected database errors', async () => {
      prisma.productos.update.mockRejectedValue(new Error('DB connection lost'));

      await expect(repo.update('prod-1', { name: 'X' })).rejects.toThrow('DB connection lost');
    });
  });

  describe('remove', () => {
    it('returns deleted true when delete succeeds', async () => {
      prisma.productos.delete.mockResolvedValue(getMockProduct());

      await expect(repo.remove('prod-1')).resolves.toEqual({ deleted: true });
    });

    it('returns deleted true idempotently on P2025', async () => {
      prisma.productos.delete.mockRejectedValue({ code: 'P2025' });

      await expect(repo.remove('missing')).resolves.toEqual({ deleted: true });
    });

    it('rethrows unexpected errors', async () => {
      prisma.productos.delete.mockRejectedValue(new Error('FK violation'));

      await expect(repo.remove('prod-1')).rejects.toThrow('FK violation');
    });
  });

  describe('findCategories', () => {
    it('orders categories alphabetically', async () => {
      const cats = [{ id: 'c1', name: 'Almacen' }];
      prisma.categories.findMany.mockResolvedValue(cats);

      await expect(repo.findCategories()).resolves.toEqual(cats);
      expect(prisma.categories.findMany).toHaveBeenCalledWith({ orderBy: { name: 'asc' } });
    });
  });

  describe('bulkUpsert', () => {
    it('deduplicates CSV rows, creates missing categories, inserts new items, and updates existing items', async () => {
      tx.categories.findMany.mockResolvedValue([{ id: 'cat-1', name: 'Almacen' }]);
      tx.categories.create.mockResolvedValue({ id: 'cat-2', name: 'Bebidas' });
      tx.productos.findMany.mockResolvedValue([{ id: 'prod-existing', name: 'yerba mate' }]);

      const result = await repo.bulkUpsert([
        {
          name: 'Yerba Mate',
          description: 'Old row',
          price: 100,
          bulk_size: 10,
          image_url: '',
          retail_price: 150,
          category: 'almacen',
          stock: 1,
        },
        {
          name: ' Yerba Mate ',
          description: ' Latest row ',
          price: 200,
          bulk_size: 10,
          image_url: ' https://cdn.example.com/y.jpg ',
          retail_price: 250,
          category: 'ALMACEN',
          stock: 12,
        },
        {
          name: 'Agua Mineral',
          description: null,
          price: 500,
          bulk_size: 6,
          image_url: null,
          retail_price: 700,
          category: ' Bebidas ',
          stock: 40,
        },
      ]);

      expect(tx.categories.create).toHaveBeenCalledTimes(1);
      expect(tx.categories.create).toHaveBeenCalledWith({ data: { name: 'Bebidas' } });
      expect(tx.productos.createMany).toHaveBeenCalledWith({
        data: [
          {
            name: 'Agua Mineral',
            description: null,
            price: 500,
            bulk_size: 6,
            image_url: null,
            retail_price: 700,
            category_id: 'cat-2',
            stock: 40,
          },
        ],
      });
      expect(tx.productos.update).toHaveBeenCalledWith({
        where: { id: 'prod-existing' },
        data: {
          name: 'Yerba Mate',
          description: 'Latest row',
          price: 200,
          bulk_size: 10,
          image_url: 'https://cdn.example.com/y.jpg',
          retail_price: 250,
          category_id: 'cat-1',
          stock: 12,
        },
      });
      expect(result).toEqual({ importedCount: 2, categoriesCreated: 1 });
    });

    it('skips createMany and update when input is empty', async () => {
      const result = await repo.bulkUpsert([]);

      expect(tx.productos.createMany).not.toHaveBeenCalled();
      expect(tx.productos.update).not.toHaveBeenCalled();
      expect(result).toEqual({ importedCount: 0, categoriesCreated: 0 });
    });
  });
});
