import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BuyGroupsController } from './buy-groups.controller';
import { BuyGroupsService } from './buy-groups.service';
import { BuyGroupsCronService } from './buy-groups-cron.service';
import { RolesGuard } from '../auth/roles.guard';
import { Reflector } from '@nestjs/core';
import { AUTH_TOKEN_VERIFIER } from '../auth/auth-token-verifier.interface';

describe('BuyGroupsController', () => {
  let controller: BuyGroupsController;
  let mockBuyGroupsService: any;
  let mockCronService: { handleExpiration: jest.Mock };
  let mockTokenVerifier: { verify: jest.Mock };

  beforeEach(async () => {
    mockBuyGroupsService = {
      getActiveGroups: jest.fn(),
      joinOrCreateGroup: jest.fn(),
      getMyOrders: jest.fn(),
      getCoordinatorNodeId: jest.fn(),
      getGroupNodeId: jest.fn(),
      updateStatus: jest.fn(),
      findFiltered: jest.fn(),
      consolidateGroups: jest.fn(),
    };
    mockCronService = {
      handleExpiration: jest.fn().mockResolvedValue(undefined),
    };
    mockTokenVerifier = {
      verify: jest.fn(),
    };

    const mockRolesGuard = {
      canActivate: jest.fn().mockReturnValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BuyGroupsController],
      providers: [
        { provide: BuyGroupsService, useValue: mockBuyGroupsService },
        { provide: Reflector, useValue: new Reflector() },
        { provide: BuyGroupsCronService, useValue: mockCronService },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) =>
              key === 'CRON_SECRET' ? 'super-cron-secret' : undefined,
            ),
          },
        },
        { provide: AUTH_TOKEN_VERIFIER, useValue: mockTokenVerifier },
      ],
    })
      .overrideGuard(RolesGuard)
      .useValue(mockRolesGuard)
      .compile();

    controller = module.get<BuyGroupsController>(BuyGroupsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getActiveGroups', () => {
    it('should call service with nodeId', async () => {
      mockBuyGroupsService.getActiveGroups.mockResolvedValueOnce([]);

      const result = await controller.getActiveGroups('node-1');

      expect(mockBuyGroupsService.getActiveGroups).toHaveBeenCalledWith(
        'node-1',
      );
      expect(result).toEqual([]);
    });

    it('should throw BadRequestException if nodeId is missing', async () => {
      await expect(controller.getActiveGroups('')).rejects.toThrow(
        new BadRequestException('El parámetro nodeId es requerido.'),
      );
    });
  });

  describe('joinGroup', () => {
    it('should call service with user id and dto', async () => {
      const mockDto = {
        productId: 'prod-1',
        quantity: 3,
        nodeId: 'node-1',
        paymentToken: 'mock_token',
        paymentMethodId: 'visa',
        cardholderEmail: 'test@example.com',
      };
      mockBuyGroupsService.joinOrCreateGroup.mockResolvedValueOnce({
        id: 'order-1',
      });

      const mockReq = { user: { id: 'user-1' } };
      const result = await controller.joinGroup(mockReq, mockDto);

      expect(mockBuyGroupsService.joinOrCreateGroup).toHaveBeenCalledWith(
        'user-1',
        mockDto,
      );
      expect(result.id).toBe('order-1');
    });
  });

  describe('getMyOrders', () => {
    it('should call service with user id from req', async () => {
      mockBuyGroupsService.getMyOrders.mockResolvedValueOnce([]);

      const mockReq = { user: { id: 'user-1' } };
      const result = await controller.getMyOrders(mockReq);

      expect(mockBuyGroupsService.getMyOrders).toHaveBeenCalledWith('user-1');
      expect(result).toEqual([]);
    });
  });

  describe('POST /buy-groups/internal/expire', () => {
    it('should run expiration with valid X-Cron-Secret header', async () => {
      const res = await controller.triggerExpiration('super-cron-secret', undefined);
      expect(mockCronService.handleExpiration).toHaveBeenCalledTimes(1);
      expect(res.success).toBe(true);
    });

    it('should throw UnauthorizedException with invalid X-Cron-Secret', async () => {
      await expect(controller.triggerExpiration('wrong-secret', undefined)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(mockCronService.handleExpiration).not.toHaveBeenCalled();
    });

    it('should allow ADMIN Bearer JWT and forbid CLIENT Bearer JWT', async () => {
      mockTokenVerifier.verify.mockResolvedValueOnce({ sub: 'admin-1', role: 'ADMIN' });
      const res = await controller.triggerExpiration(undefined, 'Bearer admin-jwt');
      expect(mockCronService.handleExpiration).toHaveBeenCalledTimes(1);
      expect(res.success).toBe(true);

      mockTokenVerifier.verify.mockResolvedValueOnce({ sub: 'cli-1', role: 'CLIENTE' });
      await expect(controller.triggerExpiration(undefined, 'Bearer client-jwt')).rejects.toThrow(
        ForbiddenException,
      );

      mockTokenVerifier.verify.mockRejectedValueOnce(new Error('expired'));
      await expect(controller.triggerExpiration(undefined, 'Bearer bad-jwt')).rejects.toThrow(
        UnauthorizedException,
      );

      await expect(controller.triggerExpiration(undefined, 'Bearer   ')).rejects.toThrow(
        UnauthorizedException,
      );

      await expect(controller.triggerExpiration(undefined, undefined)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('getFilteredGroups, updateStatus, and consolidateGroups', () => {
    it('filters groups for ADMIN and scopes NODO to assigned node', async () => {
      mockBuyGroupsService.findFiltered.mockResolvedValueOnce([{ id: 'g1' }]);
      await controller.getFilteredGroups({ user: { id: 'a1', role: 'ADMIN' } }, 'OPEN', 'n1', 'p1');
      expect(mockBuyGroupsService.findFiltered).toHaveBeenCalledWith({
        status: 'OPEN',
        nodeId: 'n1',
        productId: 'p1',
      });

      mockBuyGroupsService.getCoordinatorNodeId.mockResolvedValueOnce(null);
      await expect(
        controller.getFilteredGroups({ user: { id: 'c1', role: 'NODO' } }),
      ).rejects.toThrow(ForbiddenException);

      mockBuyGroupsService.getCoordinatorNodeId.mockResolvedValueOnce('n-coord');
      mockBuyGroupsService.findFiltered.mockResolvedValueOnce([]);
      await controller.getFilteredGroups({ user: { id: 'c1', role: 'NODO' } }, 'COMPLETED', 'n-other');
      expect(mockBuyGroupsService.findFiltered).toHaveBeenLastCalledWith({
        status: 'COMPLETED',
        nodeId: 'n-coord',
        productId: undefined,
      });
    });

    it('enforces node ownership and allowed transitions on updateStatus', async () => {
      mockBuyGroupsService.getCoordinatorNodeId.mockResolvedValueOnce(null);
      await expect(
        controller.updateStatus({ user: { id: 'c1', role: 'NODO' } }, 'g1', {
          status: 'READY_FOR_PICKUP' as any,
        }),
      ).rejects.toThrow(ForbiddenException);

      mockBuyGroupsService.getCoordinatorNodeId.mockResolvedValueOnce('n-coord');
      mockBuyGroupsService.getGroupNodeId.mockResolvedValueOnce(null);
      await expect(
        controller.updateStatus({ user: { id: 'c1', role: 'NODO' } }, 'g-missing', {
          status: 'READY_FOR_PICKUP' as any,
        }),
      ).rejects.toThrow(BadRequestException);

      mockBuyGroupsService.getCoordinatorNodeId.mockResolvedValueOnce('n-coord');
      mockBuyGroupsService.getGroupNodeId.mockResolvedValueOnce('n-other');
      await expect(
        controller.updateStatus({ user: { id: 'c1', role: 'NODO' } }, 'g-other', {
          status: 'READY_FOR_PICKUP' as any,
        }),
      ).rejects.toThrow(ForbiddenException);

      mockBuyGroupsService.getCoordinatorNodeId.mockResolvedValueOnce('n-coord');
      mockBuyGroupsService.getGroupNodeId.mockResolvedValueOnce('n-coord');
      await expect(
        controller.updateStatus({ user: { id: 'c1', role: 'NODO' } }, 'g1', {
          status: 'SHIPPED' as any,
        }),
      ).rejects.toThrow(ForbiddenException);

      mockBuyGroupsService.getCoordinatorNodeId.mockResolvedValueOnce('n-coord');
      mockBuyGroupsService.getGroupNodeId.mockResolvedValueOnce('n-coord');
      mockBuyGroupsService.updateStatus.mockResolvedValueOnce({ id: 'g1', status: 'READY_FOR_PICKUP' });
      await expect(
        controller.updateStatus({ user: { id: 'c1', role: 'NODO' } }, 'g1', {
          status: 'READY_FOR_PICKUP' as any,
        }),
      ).resolves.toEqual({ id: 'g1', status: 'READY_FOR_PICKUP' });
    });

    it('delegates consolidateGroups with user context', async () => {
      mockBuyGroupsService.consolidateGroups.mockResolvedValueOnce({ consolidatedCount: 1 });
      const res = await controller.consolidateGroups(
        { user: { id: 'admin-1', role: 'ADMIN' } },
        { nodeId: 'n1' },
      );
      expect(mockBuyGroupsService.consolidateGroups).toHaveBeenCalledWith('admin-1', 'ADMIN', {
        nodeId: 'n1',
      });
      expect(res).toEqual({ consolidatedCount: 1 });
    });
  });
});
