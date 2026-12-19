import { ForbiddenException } from '@nestjs/common';
import { NodesController } from './nodes.controller';
import { NodesService } from './nodes.service';

const getMockNodesService = () => ({
  findAll: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
  getCoordinatorNodeId: jest.fn(),
  getReadyOrdersForNode: jest.fn(),
  getClientPendingOrders: jest.fn(),
  getDashboardStats: jest.fn(),
  generateWithdrawalOtp: jest.fn(),
  confirmDelivery: jest.fn(),
});

const getMockRequest = (role: string, id = 'user-1') => ({
  user: { id, role },
});

describe('NodesController', () => {
  let controller: NodesController;
  let service: ReturnType<typeof getMockNodesService>;

  beforeEach(() => {
    service = getMockNodesService();
    controller = new NodesController(service as unknown as NodesService);
  });

  it('delegates CRUD endpoints directly to NodesService', () => {
    controller.findAll();
    expect(service.findAll).toHaveBeenCalled();

    controller.findOne('node-1');
    expect(service.findOne).toHaveBeenCalledWith('node-1');

    const createDto = { name: 'N1', address: 'A1', manager_name: 'M1', latitude: -34.6, longitude: -58.4 };
    controller.create(createDto);
    expect(service.create).toHaveBeenCalledWith(createDto);

    controller.update('node-1', { name: 'N2' });
    expect(service.update).toHaveBeenCalledWith('node-1', { name: 'N2' });

    controller.remove('node-1');
    expect(service.remove).toHaveBeenCalledWith('node-1');
  });

  describe('getReadyOrders', () => {
    it('passes requested nodeId through for ADMIN', async () => {
      await controller.getReadyOrders(getMockRequest('ADMIN'), 'node-admin');
      expect(service.getReadyOrdersForNode).toHaveBeenCalledWith('node-admin');
      expect(service.getCoordinatorNodeId).not.toHaveBeenCalled();
    });

    it('overrides nodeId with coordinator node for NODO', async () => {
      service.getCoordinatorNodeId.mockResolvedValue('node-coord');
      await controller.getReadyOrders(getMockRequest('NODO', 'coord-1'), 'node-other');
      expect(service.getCoordinatorNodeId).toHaveBeenCalledWith('coord-1');
      expect(service.getReadyOrdersForNode).toHaveBeenCalledWith('node-coord');
    });

    it('throws ForbiddenException when NODO has no assigned node', async () => {
      service.getCoordinatorNodeId.mockResolvedValue(null);
      await expect(controller.getReadyOrders(getMockRequest('NODO'))).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('getClientPendingOrders', () => {
    it('allows ADMIN to query any nodeId', async () => {
      await controller.getClientPendingOrders(getMockRequest('ADMIN'), 'prof-1', 'node-x');
      expect(service.getClientPendingOrders).toHaveBeenCalledWith('prof-1', 'node-x');
    });

    it('scopes NODO queries to coordinator node', async () => {
      service.getCoordinatorNodeId.mockResolvedValue('node-coord');
      await controller.getClientPendingOrders(getMockRequest('NODO'), 'prof-1', 'node-other');
      expect(service.getClientPendingOrders).toHaveBeenCalledWith('prof-1', 'node-coord');
    });

    it('throws ForbiddenException when NODO lacks assigned node', async () => {
      service.getCoordinatorNodeId.mockResolvedValue(null);
      await expect(
        controller.getClientPendingOrders(getMockRequest('NODO'), 'prof-1'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getDashboardStats', () => {
    it('passes route id for ADMIN', async () => {
      await controller.getDashboardStats(getMockRequest('ADMIN'), 'node-9');
      expect(service.getDashboardStats).toHaveBeenCalledWith('node-9');
    });

    it('scopes NODO stats to coordinator node', async () => {
      service.getCoordinatorNodeId.mockResolvedValue('node-coord');
      await controller.getDashboardStats(getMockRequest('NODO'), 'node-9');
      expect(service.getDashboardStats).toHaveBeenCalledWith('node-coord');
    });

    it('throws ForbiddenException when NODO lacks assigned node', async () => {
      service.getCoordinatorNodeId.mockResolvedValue(null);
      await expect(
        controller.getDashboardStats(getMockRequest('NODO'), 'node-9'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('OTP and delivery confirmation', () => {
    it('delegates generateWithdrawalOtp using authenticated user id', async () => {
      await controller.generateWithdrawalOtp(getMockRequest('CLIENTE', 'cli-1'));
      expect(service.generateWithdrawalOtp).toHaveBeenCalledWith('cli-1');
    });

    it('delegates confirmDelivery with body and actor metadata', async () => {
      const dto = { profileId: 'cli-1', otp: '123456', orderIds: ['ord-1'] };
      await controller.confirmDelivery(getMockRequest('NODO', 'coord-1'), dto);
      expect(service.confirmDelivery).toHaveBeenCalledWith('cli-1', '123456', ['ord-1'], 'coord-1', 'NODO');
    });
  });
});
