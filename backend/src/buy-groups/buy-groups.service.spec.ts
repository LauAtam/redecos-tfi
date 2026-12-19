import { Test, TestingModule } from '@nestjs/testing';
import { BuyGroupsService } from './buy-groups.service';
import { BuyGroupsRepository } from './interfaces/buy-groups-repository.interface';
import { JoinGroupDto } from './dto/join-group.dto';
import { BadRequestException } from '@nestjs/common';

describe('BuyGroupsService', () => {
  let service: BuyGroupsService;
  let repository: BuyGroupsRepository;

  const mockBuyGroupsRepository = {
    getActiveGroups: jest.fn(),
    joinOrCreateGroup: jest.fn(),
    getMyOrders: jest.fn(),
    findFiltered: jest.fn(),
    getCoordinatorNodeId: jest.fn(),
    getGroupNodeId: jest.fn(),
    updateStatus: jest.fn(),
    consolidateGroups: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BuyGroupsService,
        {
          provide: BuyGroupsRepository,
          useValue: mockBuyGroupsRepository,
        },
      ],
    }).compile();

    service = module.get<BuyGroupsService>(BuyGroupsService);
    repository = module.get<BuyGroupsRepository>(BuyGroupsRepository);

    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getActiveGroups', () => {
    it('should delegate to repository', async () => {
      const nodeId = 'node-123';
      const expectedResult = [{ id: 'group-1' }];
      mockBuyGroupsRepository.getActiveGroups.mockResolvedValueOnce(expectedResult);

      const result = await service.getActiveGroups(nodeId);
      expect(result).toEqual(expectedResult);
      expect(mockBuyGroupsRepository.getActiveGroups).toHaveBeenCalledWith(nodeId);
    });
  });

  describe('joinOrCreateGroup', () => {
    it('should delegate to repository', async () => {
      const userId = 'user-123';
      const dto: JoinGroupDto = {
        productId: 'prod-1',
        nodeId: 'node-1',
        quantity: 2,
        paymentToken: 'mock_token',
        paymentMethodId: 'visa',
        cardholderEmail: 'test@example.com',
      };
      const expectedResult = { id: 'order-1' };

      mockBuyGroupsRepository.joinOrCreateGroup.mockResolvedValueOnce(expectedResult);

      const result = await service.joinOrCreateGroup(userId, dto);
      expect(result).toEqual(expectedResult);
      expect(mockBuyGroupsRepository.joinOrCreateGroup).toHaveBeenCalledWith(userId, dto);
    });
  });

  describe('getMyOrders', () => {
    it('should delegate to repository', async () => {
      const userId = 'user-123';
      const expectedResult = [{ id: 'order-1' }];
      mockBuyGroupsRepository.getMyOrders.mockResolvedValueOnce(expectedResult);

      const result = await service.getMyOrders(userId);
      expect(result).toEqual(expectedResult);
      expect(mockBuyGroupsRepository.getMyOrders).toHaveBeenCalledWith(userId);
    });
  });

  it('delegates findFiltered, getCoordinatorNodeId, getGroupNodeId, updateStatus, and consolidateGroups', async () => {
    mockBuyGroupsRepository.findFiltered.mockResolvedValueOnce([{ id: 'g1' }]);
    await expect(service.findFiltered({ status: 'OPEN', nodeId: 'n1' })).resolves.toEqual([
      { id: 'g1' },
    ]);

    mockBuyGroupsRepository.getCoordinatorNodeId.mockResolvedValueOnce('n1');
    await expect(service.getCoordinatorNodeId('coord-1')).resolves.toBe('n1');

    mockBuyGroupsRepository.getGroupNodeId.mockResolvedValueOnce('n1');
    await expect(service.getGroupNodeId('g1')).resolves.toBe('n1');

    mockBuyGroupsRepository.updateStatus.mockResolvedValueOnce({ id: 'g1', status: 'SHIPPED' });
    await expect(service.updateStatus('g1', 'SHIPPED', 'ADMIN', 'admin-1')).resolves.toEqual({
      id: 'g1',
      status: 'SHIPPED',
    });

    const dto = { nodeId: 'n1' };
    mockBuyGroupsRepository.consolidateGroups.mockResolvedValueOnce({ consolidatedCount: 2 });
    await expect(service.consolidateGroups('admin-1', 'ADMIN', dto)).resolves.toEqual({
      consolidatedCount: 2,
    });
  });
});
