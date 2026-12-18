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

  it('should rollback all captures including earlier CONFIRMED orders and mark refunded orders CANCELLED on OUT_OF_STOCK TX failure', async () => {
    mockPrisma.productos.findUnique
      .mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 1 })
      .mockResolvedValueOnce({ stock: 1 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });

    const phase1Tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 1 }]),
      buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-race', target_size: 2 }) },
      group_orders: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
        findMany: jest.fn().mockResolvedValueOnce([{ quantity: 1 }]),
        create: jest.fn().mockResolvedValueOnce({ id: 'ord-new' }),
      },
    };
    const closeTx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'grp-race', status: 'OPEN' }]),
      productos: { updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }) }, // OUT_OF_STOCK
    };
    const reconcileTx = {
      group_orders: { updateMany: jest.fn().mockResolvedValueOnce({ count: 2 }) },
      buy_groups: { updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }) },
    };

    mockPrisma.$transaction
      .mockImplementationOnce(async (cb: any) => cb(phase1Tx))
      .mockImplementationOnce(async (cb: any) => cb(closeTx))
      .mockImplementationOnce(async (cb: any) => cb(reconcileTx));

    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-new', status: 'authorized' });
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ status: 'OPEN', target_size: 2 });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-new', status: 'PENDING' });
    mockPrisma.group_orders.update.mockResolvedValueOnce({ id: 'ord-new', status: 'PAYMENT_HELD' });
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      { id: 'ord-prev-conf', quantity: 1, payment_intent_id: 'mp-prev', status: 'CONFIRMED' },
      { id: 'ord-new', quantity: 1, payment_intent_id: 'mp-new', status: 'PAYMENT_HELD' },
    ]);
    mockMp.capturePayment.mockResolvedValueOnce(true);
    mockMp.refundPayment.mockResolvedValue(true);

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'u@test.com',
      }),
    ).rejects.toThrow(/OUT_OF_STOCK/);

    // Both previous CONFIRMED order AND newly captured order must be refunded!
    expect(mockMp.refundPayment).toHaveBeenCalledWith('mp-prev', 'txrollback-refund-ord-prev-conf');
    expect(mockMp.refundPayment).toHaveBeenCalledWith('mp-new', 'txrollback-refund-ord-new');
    expect(reconcileTx.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ord-prev-conf', 'ord-new'] } },
      data: { status: 'CANCELLED' },
    });
    expect(reconcileTx.buy_groups.updateMany).toHaveBeenCalledWith({
      where: { id: 'grp-race', status: 'OPEN' },
      data: expect.objectContaining({ status: 'CANCELLED' }),
    });
  });

  it('should reverse in-flight payment immediately if group closed/cancelled before Phase 3 persisted payment_intent_id', async () => {
    mockPrisma.productos.findUnique.mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 5 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });

    const phase1Tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 5 }]),
      buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-closed', target_size: 2 }) },
      group_orders: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
        findMany: jest.fn().mockResolvedValueOnce([]),
        create: jest.fn().mockResolvedValueOnce({ id: 'ord-inflight' }),
      },
    };
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => cb(phase1Tx));
    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-inflight', status: 'authorized' });

    // Concurrently cancelled while MP call was in flight
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ status: 'CANCELLED', target_size: 2 });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-inflight', status: 'CANCELLED' });
    mockMp.cancelPayment.mockResolvedValueOnce(true);
    mockPrisma.group_orders.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'u@test.com',
      }),
    ).rejects.toThrow(/revertido/i);

    expect(mockMp.cancelPayment).toHaveBeenCalledWith('mp-inflight', 'closed-cancel-ord-inflight');
    expect(mockPrisma.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord-inflight' },
      data: { status: 'CANCELLED', payment_intent_id: 'mp-inflight' },
    });
  });

  it('should persist newly captured order as CONFIRMED (not PAYMENT_HELD) and keep group OPEN when TX rollback refund fails', async () => {
    mockPrisma.productos.findUnique
      .mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 1 })
      .mockResolvedValueOnce({ stock: 1 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });

    const phase1Tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 1 }]),
      buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-partial', target_size: 2 }) },
      group_orders: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
        findMany: jest.fn().mockResolvedValueOnce([{ quantity: 1 }]),
        create: jest.fn().mockResolvedValueOnce({ id: 'ord-new' }),
      },
    };
    const closeTx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'grp-partial', status: 'OPEN' }]),
      productos: { updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }) },
    };
    const reconcileTx = {
      group_orders: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      buy_groups: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };

    mockPrisma.$transaction
      .mockImplementationOnce(async (cb: any) => cb(phase1Tx))
      .mockImplementationOnce(async (cb: any) => cb(closeTx))
      .mockImplementationOnce(async (cb: any) => cb(reconcileTx));

    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-new', status: 'authorized' });
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ status: 'OPEN', target_size: 2 });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-new', status: 'PENDING' });
    mockPrisma.group_orders.update.mockResolvedValueOnce({ id: 'ord-new', status: 'PAYMENT_HELD' });
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      { id: 'ord-prev-conf', quantity: 1, payment_intent_id: 'mp-prev', status: 'CONFIRMED' },
      { id: 'ord-new', quantity: 1, payment_intent_id: 'mp-new', status: 'PAYMENT_HELD' },
    ]);
    mockMp.capturePayment.mockResolvedValueOnce(true);
    mockMp.refundPayment
      .mockResolvedValueOnce(true) // ord-prev-conf refunded OK
      .mockResolvedValueOnce(false); // ord-new capture refund FAILED

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'u@test.com',
      }),
    ).rejects.toThrow(/pendientes de reversión/i);

    expect(reconcileTx.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ord-prev-conf'] } },
      data: { status: 'CANCELLED' },
    });
    expect(reconcileTx.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ord-new'] }, status: { not: 'CANCELLED' } },
      data: { status: 'CONFIRMED' },
    });
    expect(reconcileTx.buy_groups.updateMany).not.toHaveBeenCalled();
  });

  it('should persist PENDING with payment_intent_id when closed-group cancelPayment returns false', async () => {
    mockPrisma.productos.findUnique.mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 5 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });

    const phase1Tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 5 }]),
      buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-closed', target_size: 2 }) },
      group_orders: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
        findMany: jest.fn().mockResolvedValueOnce([]),
        create: jest.fn().mockResolvedValueOnce({ id: 'ord-fail-cancel' }),
      },
    };
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => cb(phase1Tx));
    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-fail-cancel', status: 'authorized' });
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ status: 'CANCELLED', target_size: 2 });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-fail-cancel', status: 'CANCELLED' });
    mockMp.cancelPayment.mockResolvedValueOnce(false);
    mockPrisma.group_orders.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'u@test.com',
      }),
    ).rejects.toThrow(/no se pudo revertir automáticamente/i);

    expect(mockPrisma.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord-fail-cancel' },
      data: { status: 'PENDING', payment_intent_id: 'mp-fail-cancel' },
    });
  });

  it('should persist PENDING with payment_intent_id when closed-group refundPayment throws', async () => {
    mockPrisma.productos.findUnique.mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 5 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });

    const phase1Tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 5 }]),
      buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-closed', target_size: 2 }) },
      group_orders: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
        findMany: jest.fn().mockResolvedValueOnce([]),
        create: jest.fn().mockResolvedValueOnce({ id: 'ord-throw-ref' }),
      },
    };
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => cb(phase1Tx));
    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-throw-ref', status: 'approved' });
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ status: 'COMPLETED', target_size: 2 });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-throw-ref', status: 'PENDING' });
    mockMp.refundPayment.mockRejectedValueOnce(new Error('MP timeout'));
    mockPrisma.group_orders.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'u@test.com',
      }),
    ).rejects.toThrow(/no se pudo revertir automáticamente/i);

    expect(mockPrisma.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord-throw-ref' },
      data: { status: 'PENDING', payment_intent_id: 'mp-throw-ref' },
    });
  });

  it('should persist PENDING with payment_intent_id when Phase 3 group_orders.update and rollback reversal fail', async () => {
    mockPrisma.productos.findUnique.mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 5 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });

    const phase1Tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 5 }]),
      buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-open', target_size: 2 }) },
      group_orders: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
        findMany: jest.fn().mockResolvedValueOnce([]),
        create: jest.fn().mockResolvedValueOnce({ id: 'ord-upd-fail' }),
      },
    };
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => cb(phase1Tx));
    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-upd-fail', status: 'authorized' });
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ status: 'OPEN', target_size: 2 });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-upd-fail', status: 'PENDING' });
    mockPrisma.group_orders.update.mockRejectedValueOnce(new Error('DB transient failure'));
    mockMp.cancelPayment.mockRejectedValueOnce(new Error('MP connection reset'));
    mockPrisma.group_orders.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'u@test.com',
      }),
    ).rejects.toThrow(/pendiente de reversión automática/i);

    expect(mockPrisma.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: 'ord-upd-fail' },
      data: { status: 'PENDING', payment_intent_id: 'mp-upd-fail' },
    });
    expect(mockPrisma.group_orders.deleteMany).not.toHaveBeenCalled();
  });

  it('should keep group OPEN and report pending reversals when pre-capture nostock reversal fails', async () => {
    mockPrisma.productos.findUnique
      .mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 1 })
      .mockResolvedValueOnce({ stock: 0 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });

    const phase1Tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 1 }]),
      buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-nostock', target_size: 2 }) },
      group_orders: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
        findMany: jest.fn().mockResolvedValueOnce([{ quantity: 1 }]),
        create: jest.fn().mockResolvedValueOnce({ id: 'ord-ns-new' }),
      },
    };
    const reconcileTx = {
      group_orders: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      buy_groups: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    mockPrisma.$transaction
      .mockImplementationOnce(async (cb: any) => cb(phase1Tx))
      .mockImplementationOnce(async (cb: any) => cb(reconcileTx));

    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-ns-new', status: 'authorized' });
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ status: 'OPEN', target_size: 2 });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-ns-new', status: 'PENDING' });
    mockPrisma.group_orders.update.mockResolvedValueOnce({ id: 'ord-ns-new', status: 'PAYMENT_HELD' });
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      { id: 'ord-ns-prev', quantity: 1, payment_intent_id: 'mp-ns-prev', status: 'PAYMENT_HELD' },
      { id: 'ord-ns-new', quantity: 1, payment_intent_id: 'mp-ns-new', status: 'PAYMENT_HELD' },
    ]);
    mockMp.cancelPayment
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    await expect(
      repo.joinOrCreateGroup('user-1', {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 1,
        paymentToken: 'tok',
        paymentMethodId: 'visa',
        cardholderEmail: 'u@test.com',
      }),
    ).rejects.toThrow(/pendientes de reversión/i);

    expect(reconcileTx.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ord-ns-prev'] } },
      data: { status: 'CANCELLED' },
    });
    expect(reconcileTx.buy_groups.updateMany).not.toHaveBeenCalled();
  });
});
