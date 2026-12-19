import { Test, TestingModule } from '@nestjs/testing';
import { NodesService } from './nodes.service';
import { NodesRepository } from './interfaces/nodes-repository.interface';
import { NotFoundException } from '@nestjs/common';

describe('NodesService', () => {
  let service: NodesService;

  const mockNodesRepository = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    getDashboardStats: jest.fn(),
    getCoordinatorNodeId: jest.fn(),
    generateWithdrawalOtp: jest.fn(),
    getClientPendingOrders: jest.fn(),
    getReadyOrdersForNode: jest.fn(),
    confirmDelivery: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NodesService,
        {
          provide: NodesRepository,
          useValue: mockNodesRepository,
        },
      ],
    }).compile();

    service = module.get<NodesService>(NodesService);

    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should return an array of nodes', async () => {
      const result = [{ id: '1', name: 'Node 1' }];
      mockNodesRepository.findAll.mockResolvedValueOnce(result);

      expect(await service.findAll()).toBe(result);
      expect(mockNodesRepository.findAll).toHaveBeenCalled();
    });

    it('should throw error if repository returns error', async () => {
      mockNodesRepository.findAll.mockRejectedValueOnce(new Error('DB Error'));

      await expect(service.findAll()).rejects.toThrow('DB Error');
    });
  });

  describe('findOne', () => {
    it('should return a single node', async () => {
      const result = { id: '1', name: 'Node 1' };
      mockNodesRepository.findOne.mockResolvedValueOnce(result);

      expect(await service.findOne('1')).toBe(result);
      expect(mockNodesRepository.findOne).toHaveBeenCalledWith('1');
    });

    it('should throw NotFoundException if node not found', async () => {
      mockNodesRepository.findOne.mockRejectedValueOnce(
        new NotFoundException(),
      );

      await expect(service.findOne('1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('should create a new node', async () => {
      const dto = { name: 'New Node', address: 'Addr', manager_name: 'Mgr' };
      const result = { id: '1', ...dto };
      mockNodesRepository.create.mockResolvedValueOnce(result);

      expect(await service.create(dto)).toBe(result);
      expect(mockNodesRepository.create).toHaveBeenCalledWith(dto);
    });
  });

  describe('generateWithdrawalOtp', () => {
    it('should generate withdrawal otp', async () => {
      const result = { otp: '123456', expiresAt: 'date', orders: [] };
      mockNodesRepository.generateWithdrawalOtp.mockResolvedValueOnce(result);

      expect(await service.generateWithdrawalOtp('client-id')).toBe(result);
      expect(mockNodesRepository.generateWithdrawalOtp).toHaveBeenCalledWith('client-id');
    });
  });

  describe('getClientPendingOrders', () => {
    it('should return pending orders of client in node', async () => {
      const result = [{ id: '1', productName: 'Prod 1', quantity: 2 }];
      mockNodesRepository.getClientPendingOrders.mockResolvedValueOnce(result);

      expect(await service.getClientPendingOrders('client-id', 'node-id')).toBe(result);
      expect(mockNodesRepository.getClientPendingOrders).toHaveBeenCalledWith('client-id', 'node-id');
    });
  });

  describe('confirmDelivery', () => {
    it('should confirm delivery and update orders', async () => {
      const result = { success: true };
      mockNodesRepository.confirmDelivery.mockResolvedValueOnce(result);

      expect(await service.confirmDelivery('client-id', '123456', ['order-id'], 'mgr-id', 'NODO')).toBe(result);
      expect(mockNodesRepository.confirmDelivery).toHaveBeenCalledWith(
        'client-id',
        '123456',
        ['order-id'],
        'mgr-id',
        'NODO',
      );
    });
  });

  it('delegates update, remove, getDashboardStats, getCoordinatorNodeId, and getReadyOrdersForNode', async () => {
    mockNodesRepository.update.mockResolvedValueOnce({ id: 'n1', name: 'Updated' });
    await expect(service.update('n1', { name: 'Updated' })).resolves.toEqual({
      id: 'n1',
      name: 'Updated',
    });

    mockNodesRepository.remove.mockResolvedValueOnce({ deleted: true });
    await expect(service.remove('n1')).resolves.toEqual({ deleted: true });

    mockNodesRepository.getDashboardStats.mockResolvedValueOnce({ node: { id: 'n1' } });
    await expect(service.getDashboardStats('n1')).resolves.toEqual({ node: { id: 'n1' } });

    mockNodesRepository.getCoordinatorNodeId.mockResolvedValueOnce('n1');
    await expect(service.getCoordinatorNodeId('coord-1')).resolves.toBe('n1');

    mockNodesRepository.getReadyOrdersForNode.mockResolvedValueOnce([]);
    await expect(service.getReadyOrdersForNode('n1')).resolves.toEqual([]);
  });
});
