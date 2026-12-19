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
    });
  });
});
