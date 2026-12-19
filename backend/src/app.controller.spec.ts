import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaService } from './prisma/prisma.service';
import { RolesGuard } from './auth/roles.guard';
import { Reflector } from '@nestjs/core';

describe('AppController', () => {
  let appController: AppController;
  let mockPrisma: any;

  beforeEach(async () => {
    mockPrisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      productos: { count: jest.fn().mockResolvedValue(3) },
      nodos: { count: jest.fn().mockResolvedValue(2) },
      group_orders: { findMany: jest.fn().mockResolvedValue([]) },
      buy_groups: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: Reflector, useValue: new Reflector() },
      ],
    })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: jest.fn().mockReturnValue(true) })
      .compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health probes', () => {
    it('getHealth should return status ok', () => {
      const res = appController.getHealth();
      expect(res.status).toBe('ok');
      expect(res.timestamp).toBeDefined();
    });

    it('getReadiness should return connected when DB responds and throw 503 when unreachable', async () => {
      const ok = await appController.getReadiness();
      expect(ok).toEqual(expect.objectContaining({ status: 'ok', database: 'connected' }));

      mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('Connection refused'));
      await expect(appController.getReadiness()).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('admin dashboard KPIs', () => {
    it('should count only CONFIRMED and FINALIZED orders and avoid fabricated 25% fallback savings', async () => {
      mockPrisma.group_orders.findMany.mockResolvedValueOnce([
        {
          quantity: 2,
          unit_price: 100,
          created_at: new Date(),
          buy_groups: {
            productos: { retail_price: null },
            nodos: { id: 'n1', name: 'Nodo 1' },
          },
        },
      ]);

      const stats = await appController.getAdminDashboardStats();

      expect(mockPrisma.group_orders.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: { in: ['CONFIRMED', 'FINALIZED'] } },
        }),
      );
      expect(stats.totalSales).toBe(200);
      expect(stats.totalSavings).toBe(0);
    });
  });
});
