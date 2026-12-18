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
      group_orders: {
        findMany: jest.fn(),
        updateMany: jest.fn(),
      },
      profiles: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      buy_groups: {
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
});
