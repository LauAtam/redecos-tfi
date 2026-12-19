import {
  ForbiddenException,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaNodesRepository } from './prisma-nodes.repository';
import { PrismaService } from '../../prisma/prisma.service';

describe('PrismaNodesRepository', () => {
  let repo: PrismaNodesRepository;
  let mockPrisma: any;
  let mockEvents: { emit: jest.Mock };
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NODE_ENV: 'test', OTP_HASH_SECRET: 'test-otp-secret' };
    mockPrisma = {
      nodos: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      group_orders: {
        findMany: jest.fn(),
        updateMany: jest.fn(),
      },
      profiles: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      buy_groups: {
        count: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    mockEvents = { emit: jest.fn() };
    repo = new PrismaNodesRepository(
      mockPrisma as unknown as PrismaService,
      mockEvents as unknown as EventEmitter2,
    );
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('should generate a 6-digit PIN and store a 64-char HMAC-SHA256 hash instead of plaintext', async () => {
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'order-1',
        quantity: 2,
        buy_groups: {
          node_id: 'node-1',
          productos: { name: 'Yerba' },
          nodos: { name: 'Nodo Norte' },
        },
      },
    ]);
    mockPrisma.profiles.update.mockResolvedValueOnce({ id: 'client-1' });

    const res = await repo.generateWithdrawalOtp('client-1');

    expect(res.otp).toMatch(/^\d{6}$/);
    const updateCall = mockPrisma.profiles.update.mock.calls[0][0];
    expect(updateCall.data.withdrawal_otp).toHaveLength(64);
    expect(updateCall.data.withdrawal_otp).not.toBe(res.otp);
  });

  it('should fail with clear message if DB column is still VARCHAR(6) (Prisma P2000)', async () => {
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'order-1',
        quantity: 1,
        buy_groups: {
          node_id: 'node-1',
          productos: { name: 'Yerba' },
          nodos: { name: 'Nodo Norte' },
        },
      },
    ]);
    mockPrisma.profiles.update.mockRejectedValueOnce({ code: 'P2000' });

    await expect(repo.generateWithdrawalOtp('client-1')).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('should fail-closed in production when OTP_HASH_SECRET and SUPABASE_JWT_SECRET are missing', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.OTP_HASH_SECRET;
    delete process.env.SUPABASE_JWT_SECRET;

    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'order-1',
        quantity: 1,
        buy_groups: {
          node_id: 'node-1',
          productos: { name: 'Yerba' },
          nodos: { name: 'Nodo Norte' },
        },
      },
    ]);

    await expect(repo.generateWithdrawalOtp('client-1')).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('should lock out OTP after 5 failed verification attempts and reject expired OTP', async () => {
    // Generate valid OTP hash first
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'order-1',
        quantity: 1,
        buy_groups: {
          node_id: 'node-1',
          productos: { name: 'Yerba' },
          nodos: { name: 'Nodo Norte' },
        },
      },
    ]);
    mockPrisma.profiles.update.mockResolvedValue({ id: 'client-lock' });
    const generated = await repo.generateWithdrawalOtp('client-lock');
    const storedHash = mockPrisma.profiles.update.mock.calls[0][0].data.withdrawal_otp;
    const futureExp = new Date(Date.now() + 5 * 60 * 1000);

    mockPrisma.profiles.findUnique.mockResolvedValue({
      id: 'client-lock',
      email: 'c@test.com',
      withdrawal_otp: storedHash,
      withdrawal_otp_exp: futureExp,
    });

    const wrongOtp = generated.otp === '111111' ? '222222' : '111111';
    for (let i = 0; i < 4; i++) {
      await expect(
        repo.confirmDelivery('client-lock', wrongOtp, ['order-1'], 'admin-1', 'ADMIN'),
      ).rejects.toThrow(UnauthorizedException);
    }

    await expect(
      repo.confirmDelivery('client-lock', wrongOtp, ['order-1'], 'admin-1', 'ADMIN'),
    ).rejects.toThrow(/Demasiados intentos fallidos/);
    expect(mockPrisma.profiles.update).toHaveBeenLastCalledWith({
      where: { id: 'client-lock' },
      data: { withdrawal_otp: null, withdrawal_otp_exp: null },
      select: { id: true },
    });

    // Expired OTP
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({
      id: 'client-exp',
      email: 'exp@test.com',
      withdrawal_otp: storedHash,
      withdrawal_otp_exp: new Date(Date.now() - 1000),
    });
    await expect(
      repo.confirmDelivery('client-exp', generated.otp, ['order-1'], 'admin-1', 'ADMIN'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should enforce node ownership on confirmDelivery for NODO coordinators', async () => {
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'order-1',
        quantity: 1,
        buy_groups: {
          node_id: 'node-1',
          productos: { name: 'Yerba' },
          nodos: { name: 'Nodo Norte' },
        },
      },
    ]);
    mockPrisma.profiles.update.mockResolvedValue({ id: 'client-2' });
    const generated = await repo.generateWithdrawalOtp('client-2');
    const storedHash = mockPrisma.profiles.update.mock.calls[0][0].data.withdrawal_otp;

    mockPrisma.profiles.findUnique
      .mockResolvedValueOnce({
        id: 'client-2',
        email: 'c2@test.com',
        withdrawal_otp: storedHash,
        withdrawal_otp_exp: new Date(Date.now() + 60000),
      })
      .mockResolvedValueOnce({ default_node_id: 'node-other' });

    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        group_orders: {
          findMany: jest.fn().mockResolvedValueOnce([]), // node filter didn't match validOrders
        },
      }),
    );

    await expect(
      repo.confirmDelivery('client-2', generated.otp, ['order-1'], 'nodo-mgr', 'NODO'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should atomically reject reused OTP when profiles.updateMany matches 0 rows inside confirmDelivery transaction', async () => {
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'order-1',
        quantity: 1,
        buy_groups: {
          node_id: 'node-1',
          productos: { name: 'Yerba' },
          nodos: { name: 'Nodo Norte' },
        },
      },
    ]);
    mockPrisma.profiles.update.mockResolvedValue({ id: 'client-3' });
    const generated = await repo.generateWithdrawalOtp('client-3');
    const storedHash = mockPrisma.profiles.update.mock.calls[0][0].data.withdrawal_otp;

    mockPrisma.profiles.findUnique.mockResolvedValueOnce({
      id: 'client-3',
      email: 'c3@test.com',
      withdrawal_otp: storedHash,
      withdrawal_otp_exp: new Date(Date.now() + 60000),
    });

    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        group_orders: {
          findMany: jest.fn().mockResolvedValueOnce([
            { id: 'order-1', group_id: 'grp-1', buy_groups: { productos: { name: 'Yerba' } } },
          ]),
          updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }),
        },
        profiles: {
          updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }), // Concurrent request already consumed OTP
        },
      }),
    );

    await expect(
      repo.confirmDelivery('client-3', generated.otp, ['order-1'], 'admin-1', 'ADMIN'),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('covers node CRUD, getDashboardStats, pending/ready order listings, and successful confirmDelivery group finalization', async () => {
    mockPrisma.nodos.findMany.mockResolvedValueOnce([
      { id: 'n1', name: 'Centro', _count: { profiles: 7 } },
    ]);
    await expect(repo.findAll()).resolves.toEqual([
      { id: 'n1', name: 'Centro', participants_count: 7 },
    ]);

    mockPrisma.nodos.findUnique.mockResolvedValueOnce(null);
    await expect(repo.findOne('missing')).rejects.toThrow(/not found/i);

    mockPrisma.nodos.create.mockResolvedValueOnce({ id: 'n1', name: 'Centro' });
    await expect(
      repo.create({
        name: 'Centro',
        address: 'Av. 1',
        manager_name: 'Ana',
        latitude: -34.6,
        longitude: -58.4,
      }),
    ).resolves.toEqual({ id: 'n1', name: 'Centro' });

    mockPrisma.nodos.update.mockResolvedValueOnce({ id: 'n1', name: 'Sur' });
    await repo.update('n1', {
      name: 'Sur',
      address: 'Av. 2',
      manager_name: 'Luis',
      latitude: -34.7,
      longitude: -58.5,
    });
    mockPrisma.nodos.update.mockRejectedValueOnce({ code: 'P2025' });
    await expect(repo.update('missing', { name: 'X' })).rejects.toThrow(/not found/i);
    mockPrisma.nodos.update.mockRejectedValueOnce(new Error('db fail'));
    await expect(repo.update('n1', { name: 'X' })).rejects.toThrow('db fail');

    mockPrisma.nodos.delete.mockResolvedValueOnce({ id: 'n1' });
    await expect(repo.remove('n1')).resolves.toEqual({ deleted: true });
    mockPrisma.nodos.delete.mockRejectedValueOnce({ code: 'P2025' });
    await expect(repo.remove('missing')).resolves.toEqual({ deleted: true });
    mockPrisma.nodos.delete.mockRejectedValueOnce(new Error('fk error'));
    await expect(repo.remove('n1')).rejects.toThrow('fk error');

    mockPrisma.nodos.findUnique.mockResolvedValueOnce({
      id: 'n1',
      name: 'Centro',
      address: 'Av. 1',
      manager_name: 'Ana',
    });
    mockPrisma.buy_groups.count
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(5);
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        quantity: 2,
        unit_price: 500,
        created_at: new Date(),
        buy_groups: { productos: { id: 'p1', name: 'Yerba' } },
      },
      {
        quantity: 4,
        unit_price: 250,
        created_at: new Date(),
        buy_groups: { productos: { id: 'p2', name: 'Arroz' } },
      },
    ]);
    const dashboard = await repo.getDashboardStats('n1');
    expect(dashboard.stats.totalSales).toBe(2000);
    expect(dashboard.stats.totalEarnings).toBe(200);
    expect(dashboard.charts.topProducts.labels).toEqual(['Arroz', 'Yerba']);

    mockPrisma.group_orders.findMany.mockResolvedValueOnce([]);
    await expect(repo.generateWithdrawalOtp('cli-empty')).rejects.toThrow(/No tenés pedidos/);

    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'o1',
        quantity: 1,
        unit_price: 100,
        status: 'CONFIRMED',
        buy_groups: { node_id: 'n1', productos: { name: 'Yerba' }, nodos: { name: 'Centro' } },
      },
    ]);
    const pending = await repo.getClientPendingOrders('cli-1', 'n1');
    expect(pending[0].productName).toBe('Yerba');

    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'o-no-prof',
        profile_id: 'p-x',
        profiles: null,
        buy_groups: { node_id: 'n1', productos: { name: 'Sal' }, nodos: { name: 'Centro' } },
      },
      {
        id: 'o1',
        profile_id: 'p1',
        quantity: 1,
        unit_price: 100,
        status: 'CONFIRMED',
        profiles: { id: 'p1', first_name: 'Juan', last_name: 'Perez', email: 'j@test.com' },
        buy_groups: { node_id: 'n1', productos: { name: 'Yerba' }, nodos: { name: 'Centro' } },
      },
      {
        id: 'o2',
        profile_id: 'p1',
        quantity: 2,
        unit_price: 150,
        status: 'CONFIRMED',
        profiles: { id: 'p1', first_name: 'Juan', last_name: 'Perez', email: 'j@test.com' },
        buy_groups: { node_id: 'n1', productos: { name: 'Aceite' }, nodos: { name: 'Centro' } },
      },
    ]);
    const ready = await repo.getReadyOrdersForNode('n1');
    expect(ready).toHaveLength(1);
    expect(ready[0].fullName).toBe('Juan Perez');
    expect(ready[0].orders).toHaveLength(2);

    // confirmDelivery edge cases + happy path
    await expect(repo.confirmDelivery('c1', '123456', [], 'mgr', 'NODO')).rejects.toThrow(
      /al menos una orden/,
    );
    mockPrisma.profiles.findUnique.mockResolvedValueOnce(null);
    await expect(repo.confirmDelivery('c1', '123456', ['o1'], 'mgr', 'ADMIN')).rejects.toThrow(
      /Cliente no encontrado/,
    );
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({
      id: 'c1',
      email: 'c1@test.com',
      withdrawal_otp: null,
      withdrawal_otp_exp: null,
    });
    await expect(repo.confirmDelivery('c1', '123456', ['o1'], 'mgr', 'ADMIN')).rejects.toThrow(
      /No hay un código PIN activo/,
    );
    mockPrisma.profiles.findUnique.mockResolvedValueOnce({
      id: 'c1',
      email: 'c1@test.com',
      withdrawal_otp: 'short-hash',
      withdrawal_otp_exp: new Date(Date.now() + 60000),
    });
    await expect(repo.confirmDelivery('c1', '123456', ['o1'], 'mgr', 'ADMIN')).rejects.toThrow(
      UnauthorizedException,
    );

    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        id: 'o-ok',
        quantity: 1,
        buy_groups: { node_id: 'n1', productos: { name: 'Yerba' }, nodos: { name: 'Centro' } },
      },
    ]);
    mockPrisma.profiles.update.mockResolvedValue({ id: 'c-ok' });
    const gen = await repo.generateWithdrawalOtp('c-ok');
    const hash = mockPrisma.profiles.update.mock.calls[mockPrisma.profiles.update.mock.calls.length - 1][0].data.withdrawal_otp;

    mockPrisma.profiles.findUnique
      .mockResolvedValueOnce({
        id: 'c-ok',
        email: 'ok@test.com',
        withdrawal_otp: hash,
        withdrawal_otp_exp: new Date(Date.now() + 60000),
      })
      .mockResolvedValueOnce({ default_node_id: null });
    await expect(repo.confirmDelivery('c-ok', gen.otp, ['o-ok'], 'mgr-no-node', 'NODO')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrisma.profiles.findUnique.mockResolvedValueOnce({
      id: 'c-ok',
      email: 'ok@test.com',
      withdrawal_otp: hash,
      withdrawal_otp_exp: new Date(Date.now() + 60000),
    });
    const txFinal = {
      group_orders: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { id: 'o-ok', group_id: 'grp-f', buy_groups: { productos: { name: 'Yerba' } } },
          ])
          .mockResolvedValueOnce([{ status: 'FINALIZED' }]),
        updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }),
      },
      profiles: {
        updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }),
      },
      buy_groups: {
        update: jest.fn().mockResolvedValueOnce({ id: 'grp-f', status: 'FINALIZED' }),
      },
    };
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) => cb(txFinal));

    const confirmed = await repo.confirmDelivery('c-ok', gen.otp, ['o-ok'], 'admin-1', 'ADMIN');
    expect(confirmed.success).toBe(true);
    expect(txFinal.buy_groups.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'grp-f' },
        data: expect.objectContaining({ status: 'FINALIZED' }),
      }),
    );
    expect(mockEvents.emit).toHaveBeenCalledWith('buyGroup.retrieved', {
      email: 'ok@test.com',
      groupName: 'Yerba',
    });
  });
});
