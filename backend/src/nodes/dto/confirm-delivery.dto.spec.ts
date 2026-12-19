import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ConfirmDeliveryDto } from './confirm-delivery.dto';
import { UpdateNodeDto } from './update-node.dto';
import { NodeDashboardStatsDto, NodeInfoDto, NodeStatsCountsDto } from './node-stats.dto';

const getMockDeliveryPayload = (overrides: Record<string, any> = {}) => ({
  profileId: 'prof-1',
  otp: '123456',
  orderIds: ['ord-1', 'ord-2'],
  ...overrides,
});

describe('Nodes DTOs', () => {
  describe('ConfirmDeliveryDto', () => {
    it('accepts valid profileId, 6-digit OTP, and non-empty orderIds', async () => {
      const dto = plainToInstance(ConfirmDeliveryDto, getMockDeliveryPayload());
      await expect(validate(dto)).resolves.toHaveLength(0);
    });

    it('rejects non-6-digit OTP and empty orderIds', async () => {
      const dto = plainToInstance(
        ConfirmDeliveryDto,
        getMockDeliveryPayload({ profileId: '', otp: '12ab', orderIds: [] }),
      );
      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toEqual(expect.arrayContaining(['profileId', 'otp', 'orderIds']));
    });
  });

  describe('UpdateNodeDto', () => {
    it('permits partial updates', async () => {
      const dto = plainToInstance(UpdateNodeDto, { name: 'Nodo Norte' });
      await expect(validate(dto)).resolves.toHaveLength(0);
    });
  });

  describe('NodeDashboardStatsDto', () => {
    it('instantiates DTO classes with typed shapes', () => {
      const node = new NodeInfoDto();
      node.id = 'n1';
      node.name = 'Centro';
      node.address = 'Av. 1';
      node.manager_name = 'Ana';

      const stats = new NodeStatsCountsDto();
      stats.processingOrderCount = 1;
      stats.shippedCount = 2;
      stats.readyForPickupCount = 3;
      stats.completedCount = 4;
      stats.finalizedCount = 5;

      const dashboard = new NodeDashboardStatsDto();
      dashboard.node = node;
      dashboard.stats = stats;

      expect(dashboard.node.id).toBe('n1');
      expect(dashboard.stats.finalizedCount).toBe(5);
    });
  });
});
