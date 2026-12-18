import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaBuyGroupsRepository } from './prisma-buy-groups.repository';
import { PrismaService } from '../../prisma/prisma.service';
import { MercadoPagoService } from './mercado-pago.service';

describe('PrismaBuyGroupsRepository', () => {
  let repo: PrismaBuyGroupsRepository;
  let mockPrisma: any;
  let mockMp: any;
  let mockEvents: any;

  beforeEach(() => {
    mockPrisma = {
      productos: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
      nodos: { findUnique: jest.fn() },
      profiles: { findUnique: jest.fn() },
      buy_groups: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      group_orders: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        deleteMany: jest.fn(),
        count: jest.fn(),
      },
      $transaction: jest.fn(),
      $queryRaw: jest.fn(),
    };

    mockMp = {
      createPreauthorizedPayment: jest.fn(),
      capturePayment: jest.fn(),
      cancelPayment: jest.fn(),
      refundPayment: jest.fn(),
      getPaymentStatus: jest.fn(),
    };

    mockEvents = { emit: jest.fn() };

    repo = new PrismaBuyGroupsRepository(
      mockPrisma as unknown as PrismaService,
      mockMp as unknown as MercadoPagoService,
      mockEvents as unknown as EventEmitter2,
    );
  });

  it('should reject joinOrCreateGroup when product has stock <= 0', async () => {
    mockPrisma.productos.findUnique.mockResolvedValueOnce({
      price: 100,
      bulk_size: 4,
      stock: 0,
    });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'a@b.com', customer_id: null });

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'a@b.com',
      }),
    ).rejects.toThrow(/stock disponible/i);
  });

  it('should enforce FSM and reject invalid status transitions such as READY_FOR_PICKUP -> CANCELLED', async () => {
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'grp-1',
      status: 'READY_FOR_PICKUP',
      target_size: 2,
      product_id: 'prod-1',
      node_id: 'node-1',
      group_orders: [],
    });

    await expect(repo.updateStatus('grp-1', 'CANCELLED', 'ADMIN', 'admin-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should NOT mark COMPLETED group CANCELLED if MP refund fails', async () => {
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'grp-2',
      status: 'COMPLETED',
      target_size: 2,
      product_id: 'prod-1',
      node_id: 'node-1',
      group_orders: [
        { id: 'ord-1', status: 'CONFIRMED', payment_intent_id: 'mp-1' },
      ],
    });
    mockMp.refundPayment.mockResolvedValueOnce(false);

    await expect(repo.updateStatus('grp-2', 'CANCELLED', 'ADMIN', 'admin-1')).rejects.toThrow(
      BadRequestException,
    );
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('should restore 1 unit of product stock when cancelling a COMPLETED group after refund succeeds', async () => {
    mockPrisma.buy_groups.findUnique
      .mockResolvedValueOnce({
        id: 'grp-3',
        status: 'COMPLETED',
        target_size: 2,
        product_id: 'prod-1',
        node_id: 'node-1',
        group_orders: [
          { id: 'ord-1', status: 'CONFIRMED', payment_intent_id: 'mp-1' },
        ],
      })
      .mockResolvedValueOnce({
        id: 'grp-3',
        productos: { name: 'Arroz' },
        group_orders: [{ profiles: { email: 'v@test.com' } }],
      });

    mockMp.refundPayment.mockResolvedValueOnce(true);

    const txClient = {
      buy_groups: {
        updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }),
        findUnique: jest.fn().mockResolvedValueOnce({ id: 'grp-3', status: 'CANCELLED' }),
      },
      group_orders: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productos: {
        update: jest.fn().mockResolvedValueOnce({ id: 'prod-1', stock: 10 }),
      },
    };
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => cb(txClient));

    const updated = await repo.updateStatus('grp-3', 'CANCELLED', 'ADMIN', 'admin-1');
    expect(updated.status).toBe('CANCELLED');
    expect(txClient.productos.update).toHaveBeenCalledWith({
      where: { id: 'prod-1' },
      data: { stock: { increment: 1 } },
    });
  });

  it('consolidateGroups should compute financial amount from order.unit_price and run inside transaction', async () => {
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.buy_groups.findMany = jest.fn();

    const txClient = {
      buy_groups: {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            id: 'grp-c1',
            product_id: 'prod-1',
            target_size: 2,
            productos: { name: 'Aceite', price: 999, bulk_size: 2 },
            group_orders: [
              { quantity: 1, unit_price: 500 },
              { quantity: 1, unit_price: 550 },
            ],
          },
        ]),
        updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }),
      },
    };
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => cb(txClient));

    const result = await repo.consolidateGroups('admin-1', 'ADMIN', {
      nodeId: 'node-1',
      groupIds: ['grp-c1'],
    });

    expect(result.consolidatedGroupsCount).toBe(1);
    expect(result.totalPurchaseAmount).toBe(1050);
    expect(result.items[0].wholesaleUnitPrice).toBe(525);
  });
});
