import { BadRequestException } from '@nestjs/common';
import {
  PrismaProfilesRepository,
  PUBLIC_PROFILE_SELECT,
} from './prisma-profiles.repository';
import { PrismaService } from '../../prisma/prisma.service';

describe('PrismaProfilesRepository', () => {
  let repo: PrismaProfilesRepository;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      nodos: {
        findUnique: jest.fn(),
      },
      profiles: {
        update: jest.fn(),
        findUnique: jest.fn(),
      },
      account_deletion_requests: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
      group_orders: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      user_cards: {
        create: jest.fn(),
        findMany: jest.fn(),
        deleteMany: jest.fn(),
        findFirst: jest.fn(),
      },
    };

    repo = new PrismaProfilesRepository(mockPrisma as unknown as PrismaService);
  });

  it('PUBLIC_PROFILE_SELECT should exclude withdrawal_otp, withdrawal_otp_exp and customer_id', () => {
    expect((PUBLIC_PROFILE_SELECT as any).withdrawal_otp).toBeUndefined();
    expect((PUBLIC_PROFILE_SELECT as any).withdrawal_otp_exp).toBeUndefined();
    expect((PUBLIC_PROFILE_SELECT as any).customer_id).toBeUndefined();
    expect(PUBLIC_PROFILE_SELECT.id).toBe(true);
    expect(PUBLIC_PROFILE_SELECT.role).toBe(true);
  });

  it('updateProfile should whitelist only safe fields and reject non-existent node', async () => {
    mockPrisma.nodos.findUnique.mockResolvedValueOnce({ id: 'node-1' });
    mockPrisma.profiles.update.mockResolvedValueOnce({ id: 'u-1', first_name: 'Ana' });

    await repo.updateProfile('u-1', {
      first_name: 'Ana',
      default_node_id: 'node-1',
      role: 'ADMIN',
      customer_id: 'hack',
    } as any);

    expect(mockPrisma.profiles.update).toHaveBeenCalledWith({
      where: { id: 'u-1' },
      data: {
        first_name: 'Ana',
        default_node_id: 'node-1',
      },
      select: PUBLIC_PROFILE_SELECT,
    });

    mockPrisma.nodos.findUnique.mockResolvedValueOnce(null);
    await expect(
      repo.updateProfile('u-1', { default_node_id: 'missing-node' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('requestAccountDeletion should return existing PENDING request without duplicating', async () => {
    const existing = { id: 'req-1', status: 'PENDING' };
    mockPrisma.account_deletion_requests.findFirst.mockResolvedValueOnce(existing);

    const res = await repo.requestAccountDeletion('u-1', 'Motivo');
    expect(res).toBe(existing);
    expect(mockPrisma.account_deletion_requests.create).not.toHaveBeenCalled();
  });

  it('getSavingsStats should NOT fabricate 25% savings when retail_price <= unit_price', async () => {
    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      {
        status: 'CONFIRMED',
        quantity: 2,
        unit_price: 100,
        created_at: new Date(),
        buy_groups: {
          productos: {
            retail_price: null,
            categories: { name: 'Almacén' },
          },
        },
      },
      {
        status: 'FINALIZED',
        quantity: 3,
        unit_price: 80,
        created_at: new Date(),
        buy_groups: {
          productos: {
            retail_price: 100,
            categories: { name: 'Almacén' },
          },
        },
      },
    ]);

    const stats = await repo.getSavingsStats('u-1');
    expect(stats.totalSavings).toBe(60); // 0 from first order + 3 * (100 - 80)
  });

  it('covers updateProfile error wrapping, customer_id update, lookups, node access, cards, deletion creation, and PAYMENT_HELD stats', async () => {
    mockPrisma.profiles.update.mockRejectedValueOnce(new Error('db fail'));
    await expect(repo.updateProfile('u-1', { last_name: 'Gomez' })).rejects.toThrow(
      BadRequestException,
    );

    mockPrisma.profiles.update.mockResolvedValueOnce({ id: 'u-1' });
    await repo.updateCustomerId('u-1', 'cust-1');
    expect(mockPrisma.profiles.update).toHaveBeenLastCalledWith({
      where: { id: 'u-1' },
      data: { customer_id: 'cust-1' },
      select: { id: true },
    });

    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ id: 'u-1' });
    await expect(repo.findProfileById('u-1')).resolves.toEqual({ id: 'u-1' });

    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ id: 'u-1', customer_id: 'c1' });
    await expect(repo.findProfileInternalById('u-1')).resolves.toEqual({
      id: 'u-1',
      customer_id: 'c1',
    });

    mockPrisma.profiles.findUnique.mockResolvedValueOnce(null);
    await expect(repo.canNodeAccessClientProfile('n1', 'u-missing')).resolves.toBe(false);

    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ default_node_id: 'n1' });
    await expect(repo.canNodeAccessClientProfile('n1', 'u-1')).resolves.toBe(true);

    mockPrisma.profiles.findUnique.mockResolvedValueOnce({ default_node_id: 'n2' });
    mockPrisma.group_orders.findFirst.mockResolvedValueOnce({ id: 'ord-1' });
    await expect(repo.canNodeAccessClientProfile('n1', 'u-1')).resolves.toBe(true);

    mockPrisma.user_cards.create.mockResolvedValueOnce({ id: 'uc-1' });
    await repo.addCard('u-1', {
      card_id: 'mp-1',
      last_four: '1234',
      brand: 'visa',
      expiration_mo: 12,
      expiration_yr: 2030,
    });
    mockPrisma.user_cards.findMany.mockResolvedValueOnce([]);
    await expect(repo.listCards('u-1')).resolves.toEqual([]);
    mockPrisma.user_cards.deleteMany.mockResolvedValueOnce({ count: 1 });
    await repo.deleteCard('u-1', 'uc-1');
    mockPrisma.user_cards.findFirst.mockResolvedValueOnce({ id: 'uc-1' });
    await expect(repo.findCardById('uc-1')).resolves.toEqual({ id: 'uc-1' });

    mockPrisma.account_deletion_requests.findFirst.mockResolvedValueOnce(null);
    mockPrisma.account_deletion_requests.create.mockResolvedValueOnce({ id: 'req-new' });
    await expect(repo.requestAccountDeletion('u-1', 'bye')).resolves.toEqual({ id: 'req-new' });

    mockPrisma.group_orders.findMany.mockResolvedValueOnce([
      { status: 'PAYMENT_HELD', quantity: 1, unit_price: 50, created_at: new Date() },
      { status: 'PENDING', quantity: 1, unit_price: 50, created_at: new Date() },
      { status: 'CANCELLED', quantity: 1, unit_price: 50, created_at: new Date() },
    ]);
    const stats = await repo.getSavingsStats('u-1');
    expect(stats.charts.ordersStatus.data).toEqual([2, 0, 0, 1]);
  });
});
