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
});
