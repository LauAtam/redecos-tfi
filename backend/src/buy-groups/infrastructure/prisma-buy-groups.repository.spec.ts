import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  PrismaBuyGroupsRepository,
  reversePaymentByRemoteStatus,
} from './prisma-buy-groups.repository';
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
      user_cards: { findFirst: jest.fn() },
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
      getSavedCardIdentification: jest.fn(),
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

  it('reversePaymentByRemoteStatus handles all remote states and exceptions', async () => {
    mockMp.getPaymentStatus.mockResolvedValueOnce('cancelled');
    await expect(reversePaymentByRemoteStatus(mockMp, 'mp-1', 'k', 'o1')).resolves.toBe(true);

    mockMp.getPaymentStatus.mockResolvedValueOnce('approved');
    mockMp.refundPayment.mockResolvedValueOnce(true);
    await expect(reversePaymentByRemoteStatus(mockMp, 'mp-2', 'k', 'o2')).resolves.toBe(true);
    expect(mockMp.refundPayment).toHaveBeenCalledWith('mp-2', 'k-refund-o2');

    mockMp.getPaymentStatus.mockResolvedValueOnce('authorized');
    mockMp.cancelPayment.mockResolvedValueOnce(true);
    await expect(reversePaymentByRemoteStatus(mockMp, 'mp-3', 'k', 'o3')).resolves.toBe(true);
    expect(mockMp.cancelPayment).toHaveBeenCalledWith('mp-3', 'k-cancel-o3');

    mockMp.getPaymentStatus.mockResolvedValueOnce(null);
    await expect(reversePaymentByRemoteStatus(mockMp, 'mp-4', 'k', 'o4')).resolves.toBe(false);

    mockMp.getPaymentStatus.mockRejectedValueOnce(new Error('boom'));
    await expect(reversePaymentByRemoteStatus(mockMp, 'mp-5', 'k', 'o5')).resolves.toBe(false);
  });

  it('covers getActiveGroups, getMyOrders, findFiltered, getCoordinatorNodeId, and getGroupNodeId', async () => {
    mockPrisma.buy_groups.findMany.mockResolvedValueOnce([
      {
        id: 'g1',
        product_id: 'p1',
        node_id: 'n1',
        status: 'OPEN',
        target_size: 4,
        created_at: new Date(),
        closed_at: null,
        expires_at: new Date(Date.now() + 60000),
        productos: {
          id: 'p1',
          name: 'Yerba',
          description: 'Desc',
          price: 100,
          bulk_size: 4,
          image_url: null,
          retail_price: 150,
        },
        group_orders: [
          { quantity: 2, status: 'CONFIRMED', payment_intent_id: 'mp-1' },
          { quantity: 1, status: 'CANCELLED', payment_intent_id: 'mp-2' },
          { quantity: 1, status: 'PENDING', payment_intent_id: 'mp-stranded' },
        ],
      },
    ]);
    const active = await repo.getActiveGroups('n1');
    expect(active[0].unitsBought).toBe(2);
    expect(active[0].unitsLeft).toBe(2);
    expect(active[0].progress).toBe(50);

    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'o1',
        group_id: 'g1',
        profile_id: 'u1',
        quantity: 1,
        unit_price: 100,
        status: 'CONFIRMED',
        created_at: new Date(),
        buy_groups: {
          id: 'g1',
          status: 'OPEN',
          target_size: 4,
          productos: { id: 'p1', name: 'Yerba', price: 100, image_url: null },
          nodos: { id: 'n1', name: 'Centro', address: 'Av. 1' },
        },
      },
    ]);
    const myOrders = await repo.getMyOrders('u1');
    expect(myOrders[0].group.node.name).toBe('Centro');

    mockPrisma.buy_groups.findMany.mockResolvedValueOnce([
      {
        id: 'g2',
        product_id: 'p1',
        node_id: 'n1',
        status: 'OPEN',
        target_size: 0,
        created_at: new Date(),
        closed_at: null,
        expires_at: new Date(),
        productos: {
          id: 'p1',
          name: 'Yerba',
          description: null,
          price: 100,
          bulk_size: 4,
          image_url: null,
          retail_price: 150,
        },
        nodos: { id: 'n1', name: 'Centro', address: 'Av. 1' },
        group_orders: [
          {
            id: 'o2',
            quantity: 2,
            unit_price: 85.5,
            status: 'CONFIRMED',
            payment_intent_id: 'mp-1',
            profiles: { first_name: '', last_name: '', email: 'v@test.com' },
          },
        ],
      },
    ]);
    const filtered = await repo.findFiltered({ status: 'OPEN', nodeId: 'n1', productId: 'p1' });
    expect(filtered[0].orders[0].buyerName).toBe('Vecino');
    expect(filtered[0].orders[0].unitPrice).toBe(85.5);
    expect(filtered[0].totalWholesaleAmount).toBe(171);
    expect(filtered[0].progress).toBe(0);

    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ default_node_id: 'n1' });
    await expect(repo.getCoordinatorNodeId('u1')).resolves.toBe('n1');
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({ node_id: 'n1' });
    await expect(repo.getGroupNodeId('g1')).resolves.toBe('n1');
  });

  it('covers joinOrCreateGroup validation, expired group release, happy close, payment rejection, and partial capture failure', async () => {
    const baseDto = {
      productId: 'prod-1',
      nodeId: 'node-1',
      quantity: 1,
      paymentToken: 'tok',
      paymentMethodId: 'visa',
      cardholderEmail: 'u@test.com',
    };

    await expect(repo.joinOrCreateGroup('u1', { ...baseDto, quantity: 0 })).rejects.toThrow(
      /mayor a cero/,
    );

    mockPrisma.productos.findUnique.mockResolvedValueOnce(null);
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com' });
    await expect(repo.joinOrCreateGroup('u1', baseDto)).rejects.toThrow(/producto no existe/);

    mockPrisma.productos.findUnique.mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 5 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce(null);
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com' });
    await expect(repo.joinOrCreateGroup('u1', baseDto)).rejects.toThrow(/punto de retiro no existe/);

    // Expired group release -> creates new group -> rejected payment cleans up temp order + empty group
    mockPrisma.productos.findUnique.mockResolvedValueOnce({ price: 100, bulk_size: 2, stock: 5 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ email: 'u@test.com', customer_id: null });
    mockPrisma.$transaction
      .mockImplementationOnce(async (cb: any) =>
        cb({
          $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 5 }]),
          buy_groups: {
            findFirst: jest
              .fn()
              .mockResolvedValueOnce(null)
              .mockResolvedValueOnce({ id: 'grp-exp' }),
          },
        }),
      )
      .mockImplementationOnce(async (cb: any) =>
        cb({
          group_orders: { updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }) },
          buy_groups: { updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }) },
        }),
      )
      .mockImplementationOnce(async (cb: any) =>
        cb({
          $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 2, stock: 5 }]),
          buy_groups: {
            findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null),
            create: jest.fn().mockResolvedValueOnce({ id: 'grp-new', target_size: 2 }),
          },
          group_orders: {
            deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
            findMany: jest.fn().mockResolvedValueOnce([]),
            create: jest.fn().mockResolvedValueOnce({ id: 'ord-rej' }),
          },
        }),
      )
      .mockImplementationOnce(async (cb: any) =>
        cb({
          $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'grp-new' }]),
          group_orders: { count: jest.fn().mockResolvedValueOnce(0) },
          buy_groups: { delete: jest.fn().mockResolvedValueOnce({ id: 'grp-new' }) },
        }),
      );
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'grp-exp',
      status: 'OPEN',
      productos: { name: 'Yerba' },
      group_orders: [
        { id: 'ord-exp', status: 'PAYMENT_HELD', payment_intent_id: 'mp-exp', profiles: { email: 'e@test.com' } },
      ],
    });
    mockMp.cancelPayment.mockResolvedValueOnce(true);
    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-rej', status: 'rejected' });
    mockPrisma.group_orders.deleteMany.mockResolvedValueOnce({ count: 1 });

    await expect(repo.joinOrCreateGroup('u1', baseDto)).rejects.toThrow(/rechazado/);
    expect(mockEvents.emit).toHaveBeenCalledWith('buyGroup.cancelled', {
      emails: ['e@test.com'],
      groupName: 'Yerba',
    });

    // Happy path completing group and emitting buyGroup.consolidated
    mockPrisma.productos.findUnique
      .mockResolvedValueOnce({ price: 100, bulk_size: 1, stock: 3 })
      .mockResolvedValueOnce({ stock: 3 });
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({
      email: 'u@test.com',
      customer_id: 'c1',
      first_name: 'Ana',
      last_name: 'Vecina',
      created_at: '2026-01-02T03:04:05.000Z',
    });
    mockPrisma.$transaction
      .mockImplementationOnce(async (cb: any) =>
        cb({
          $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'prod-1', price: 100, bulk_size: 1, stock: 3 }]),
          buy_groups: { findFirst: jest.fn().mockResolvedValueOnce({ id: 'grp-ok', target_size: 1 }) },
          group_orders: {
            deleteMany: jest.fn().mockResolvedValueOnce({ count: 0 }),
            findMany: jest.fn().mockResolvedValueOnce([]),
            create: jest.fn().mockResolvedValueOnce({ id: 'ord-ok' }),
          },
        }),
      )
      .mockImplementationOnce(async (cb: any) =>
        cb({
          $queryRaw: jest.fn().mockResolvedValueOnce([{ id: 'grp-ok', status: 'OPEN' }]),
          productos: { updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }) },
          buy_groups: { update: jest.fn().mockResolvedValueOnce({ id: 'grp-ok', status: 'COMPLETED' }) },
          group_orders: { updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }) },
        }),
      );
    mockMp.createPreauthorizedPayment.mockResolvedValueOnce({ id: 'mp-ok', status: 'authorized' });
    mockPrisma.buy_groups.findUnique
      .mockResolvedValueOnce({ status: 'OPEN', target_size: 1 })
      .mockResolvedValueOnce({
        id: 'grp-ok',
        productos: { name: 'Yerba' },
        group_orders: [{ profiles: { email: 'u@test.com' } }],
      });
    mockPrisma.group_orders.findUnique.mockResolvedValueOnce({ id: 'ord-ok', status: 'PENDING' });
    mockPrisma.group_orders.update.mockResolvedValueOnce({ id: 'ord-ok', status: 'PAYMENT_HELD' });
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      { id: 'ord-ok', quantity: 1, payment_intent_id: 'mp-ok', status: 'PAYMENT_HELD' },
    ]);
    mockMp.capturePayment.mockResolvedValueOnce(true);

    const qualityDto = {
      ...baseDto,
      savedCardId: 'user-card-1',
      deviceId: 'device-session-123',
    };
    mockPrisma.user_cards.findFirst.mockResolvedValueOnce({ card_id: 'mp-card-1' });
    mockMp.getSavedCardIdentification.mockResolvedValueOnce({ type: 'DNI', number: '12345678' });
    const joined = await repo.joinOrCreateGroup('u1', qualityDto);
    expect(joined.status).toBe('CONFIRMED');
    expect(mockPrisma.user_cards.findFirst).toHaveBeenCalledWith({
      where: { id: 'user-card-1', profile_id: 'u1' },
      select: { card_id: true },
    });
    expect(mockMp.getSavedCardIdentification).toHaveBeenCalledWith('c1', 'mp-card-1');
    expect(mockMp.createPreauthorizedPayment).toHaveBeenCalledWith(
      100,
      'tok',
      'u@test.com',
      'visa',
      'c1',
      'preauth-ord-ok',
      undefined,
      'redeco-order-ord-ok',
      expect.objectContaining({
        payerFirstName: 'Ana',
        payerLastName: 'Vecina',
        payerIdentificationType: 'DNI',
        payerIdentificationNumber: '12345678',
        payerRegistrationDate: '2026-01-02T03:04:05.000Z',
        statementDescriptor: 'REDECO',
        deviceId: 'device-session-123',
      }),
    );
  });

  it('covers updateStatus NODO checks, SHIPPED/READY/FINALIZED events, stranded CANCELLED, and consolidateGroups edge cases', async () => {
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce(null);
    await expect(repo.updateStatus('missing', 'CANCELLED', 'ADMIN', 'a1')).rejects.toThrow(
      BadRequestException,
    );

    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'g1',
      node_id: 'n1',
      status: 'SHIPPED',
      target_size: 2,
      group_orders: [],
    });
    await expect(repo.updateStatus('g1', 'READY_FOR_PICKUP', 'NODO')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'g1',
      node_id: 'n1',
      status: 'SHIPPED',
      target_size: 2,
      group_orders: [],
    });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ default_node_id: 'n-other' });
    await expect(repo.updateStatus('g1', 'READY_FOR_PICKUP', 'NODO', 'c1')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'g1',
      node_id: 'n1',
      status: 'COMPLETED',
      target_size: 2,
      group_orders: [],
    });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ default_node_id: 'n1' });
    await expect(repo.updateStatus('g1', 'PROCESSING_ORDER', 'NODO', 'c1')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'g1',
      node_id: 'n1',
      status: 'COMPLETED',
      target_size: 2,
      group_orders: [{ id: 'o1', status: 'CONFIRMED', quantity: 1 }],
    });
    await expect(repo.updateStatus('g1', 'PROCESSING_ORDER', 'ADMIN', 'a1')).rejects.toThrow(
      /unidades del bulto/,
    );

    mockPrisma.buy_groups.findUnique
      .mockResolvedValueOnce({
        id: 'g-fin',
        node_id: 'n1',
        status: 'READY_FOR_PICKUP',
        target_size: 1,
        group_orders: [],
      })
      .mockResolvedValueOnce({
        id: 'g-fin',
        productos: { name: 'Aceite' },
        group_orders: [{ profiles: { email: 'fin@test.com' } }],
      });
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        buy_groups: {
          updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }),
          findUnique: jest.fn().mockResolvedValueOnce({ id: 'g-fin', status: 'FINALIZED' }),
        },
        group_orders: {
          updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }),
        },
      }),
    );
    const finalized = await repo.updateStatus('g-fin', 'FINALIZED', 'ADMIN', 'a1');
    expect(finalized.status).toBe('FINALIZED');

    // Cancel OPEN group with stranded PENDING order and payment failure partial cleanup
    mockPrisma.buy_groups.findUnique.mockResolvedValueOnce({
      id: 'g-can',
      node_id: 'n1',
      product_id: 'p1',
      status: 'OPEN',
      target_size: 2,
      group_orders: [
        { id: 'o-held', status: 'PAYMENT_HELD', payment_intent_id: 'mp-h' },
        { id: 'o-pend', status: 'PENDING', payment_intent_id: 'mp-p' },
      ],
    });
    mockMp.cancelPayment.mockResolvedValueOnce(true);
    mockMp.getPaymentStatus.mockResolvedValueOnce(null);
    mockPrisma.group_orders.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(repo.updateStatus('g-can', 'CANCELLED', 'ADMIN', 'a1')).rejects.toThrow(
      /no fue cancelado/,
    );
    expect(mockPrisma.group_orders.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['o-held'] } },
      data: { status: 'CANCELLED' },
    });

    // consolidateGroups: missing node, forbidden NODO, merge two groups for same product
    mockPrisma.nodos.findUnique.mockResolvedValueOnce(null);
    await expect(repo.consolidateGroups('a1', 'ADMIN', { nodeId: 'n-miss' })).rejects.toThrow(
      BadRequestException,
    );

    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'n1' });
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ default_node_id: 'n2' });
    await expect(repo.consolidateGroups('c1', 'NODO', { nodeId: 'n1' })).rejects.toThrow(
      ForbiddenException,
    );

    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'n1' });
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        buy_groups: {
          findMany: jest.fn().mockResolvedValueOnce([
            {
              id: 'g1',
              product_id: 'p1',
              target_size: 2,
              productos: { name: 'Aceite', price: 500, bulk_size: 2 },
              group_orders: [{ quantity: 2, unit_price: 500 }],
            },
            {
              id: 'g2',
              product_id: 'p1',
              target_size: 2,
              productos: { name: 'Aceite', price: 600, bulk_size: 2 },
              group_orders: [{ quantity: 2, unit_price: 600 }],
            },
          ]),
          updateMany: jest.fn().mockResolvedValueOnce({ count: 2 }),
        },
      }),
    );
    const merged = await repo.consolidateGroups('a1', 'ADMIN', { nodeId: 'n1' });
    expect(merged.consolidatedGroupsCount).toBe(2);
    expect(merged.items).toHaveLength(1);
    expect(merged.items[0].totalQuantity).toBe(4);
    expect(merged.items[0].totalBulks).toBe(2);
    expect(merged.items[0].wholesaleUnitPrice).toBe(550);
  });
});
