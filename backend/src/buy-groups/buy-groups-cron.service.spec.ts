import { Test, TestingModule } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { BuyGroupsCronService } from './buy-groups-cron.service';
import { PrismaService } from '../prisma/prisma.service';
import { MercadoPagoService } from './infrastructure/mercado-pago.service';

describe('BuyGroupsCronService', () => {
  let service: BuyGroupsCronService;

  const mockPrismaService = {
    buy_groups: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    group_orders: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const mockMercadoPagoService = {
    cancelPayment: jest.fn(),
    refundPayment: jest.fn(),
    getPaymentStatus: jest.fn(),
  };

  const mockEventEmitter = {
    emit: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BuyGroupsCronService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: MercadoPagoService, useValue: mockMercadoPagoService },
        { provide: EventEmitter2, useValue: mockEventEmitter },
      ],
    }).compile();

    service = module.get<BuyGroupsCronService>(BuyGroupsCronService);
    jest.clearAllMocks();
    mockPrismaService.group_orders.findMany.mockResolvedValue([]);
    mockMercadoPagoService.cancelPayment.mockResolvedValue(true);
    mockMercadoPagoService.refundPayment.mockResolvedValue(true);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('handleExpiration', () => {
    it('should do nothing if no expired groups found', async () => {
      mockPrismaService.buy_groups.findMany.mockResolvedValueOnce([]);
      const loggerSpy = jest.spyOn(service['logger'], 'log');

      await service.handleExpiration();

      expect(mockPrismaService.$transaction).not.toHaveBeenCalled();
      expect(loggerSpy).toHaveBeenCalledWith('No se encontraron grupos vencidos para cancelar.');
    });

    it('should cancel expired groups, release HELD orders, refund CONFIRMED orders, cancel PENDING orders, and emit event', async () => {
      mockPrismaService.buy_groups.findMany.mockResolvedValueOnce([
        {
          id: 'group-1',
          productos: { name: 'Yerba' },
          group_orders: [
            {
              id: 'order-held',
              status: 'PAYMENT_HELD',
              payment_intent_id: 'payment-held-id',
              profiles: { email: 'vecino1@example.com' },
            },
            {
              id: 'order-confirmed',
              status: 'CONFIRMED',
              payment_intent_id: 'payment-confirmed-id',
              profiles: { email: 'vecino2@example.com' },
            },
            {
              id: 'order-pending',
              status: 'PENDING',
              payment_intent_id: null,
              profiles: { email: 'vecino3@example.com' },
            },
          ],
        },
      ]);

      mockPrismaService.$transaction.mockImplementationOnce(async (cb) => cb(mockPrismaService));

      await service.handleExpiration();

      expect(mockMercadoPagoService.cancelPayment).toHaveBeenCalledWith(
        'payment-held-id',
        'expire-cancel-order-held',
      );
      expect(mockMercadoPagoService.refundPayment).toHaveBeenCalledWith(
        'payment-confirmed-id',
        'expire-refund-order-confirmed',
      );
      expect(mockPrismaService.buy_groups.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['group-1'] }, status: 'OPEN' },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      });
      expect(mockPrismaService.group_orders.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['order-held', 'order-confirmed', 'order-pending'] } },
        data: { status: 'CANCELLED' },
      });
      expect(mockEventEmitter.emit).toHaveBeenCalledWith('buyGroup.cancelled', {
        emails: ['vecino1@example.com', 'vecino2@example.com'],
        groupName: 'Yerba',
      });
    });

    it('should NOT mark a group CANCELLED or emit cancelled email if a refund/cancel rejects or fails', async () => {
      mockPrismaService.buy_groups.findMany.mockResolvedValueOnce([
        {
          id: 'group-fail',
          productos: { name: 'Aceite' },
          group_orders: [
            {
              id: 'order-ok',
              status: 'PAYMENT_HELD',
              payment_intent_id: 'pay-ok',
              profiles: { email: 'ok@example.com' },
            },
            {
              id: 'order-err',
              status: 'CONFIRMED',
              payment_intent_id: 'pay-err',
              profiles: { email: 'err@example.com' },
            },
          ],
        },
      ]);

      mockMercadoPagoService.cancelPayment.mockResolvedValueOnce(true);
      mockMercadoPagoService.refundPayment.mockRejectedValueOnce(new Error('MP timeout'));
      mockPrismaService.$transaction.mockImplementationOnce(async (cb) => cb(mockPrismaService));

      await service.handleExpiration();

      expect(mockPrismaService.buy_groups.updateMany).not.toHaveBeenCalled();
      expect(mockPrismaService.group_orders.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['order-ok'] } },
        data: { status: 'CANCELLED' },
      });
      expect(mockEventEmitter.emit).not.toHaveBeenCalled();
    });
  });

  describe('handleCleanupPendingOrders', () => {
    it('should delete unpaid PENDING orders older than 5 minutes without deleting orders with payment_intent_id', async () => {
      mockPrismaService.group_orders.deleteMany.mockResolvedValueOnce({ count: 2 });

      await service.handleCleanupPendingOrders();

      expect(mockPrismaService.group_orders.deleteMany).toHaveBeenCalledWith({
        where: {
          status: 'PENDING',
          payment_intent_id: null,
          created_at: { lte: expect.any(Date) },
        },
      });
    });

    it('should reconcile stranded PENDING orders that have payment_intent_id by inspecting remote MP status and refunding approved payments', async () => {
      mockPrismaService.group_orders.deleteMany.mockResolvedValueOnce({ count: 0 });
      mockPrismaService.group_orders.findMany.mockResolvedValueOnce([
        { id: 'ord-stranded', payment_intent_id: 'mp-stranded-1' },
      ]);
      mockMercadoPagoService.getPaymentStatus.mockResolvedValueOnce('approved');
      mockMercadoPagoService.refundPayment.mockResolvedValueOnce(true);
      mockPrismaService.group_orders.updateMany.mockResolvedValueOnce({ count: 1 });

      await service.handleCleanupPendingOrders();

      expect(mockMercadoPagoService.getPaymentStatus).toHaveBeenCalledWith('mp-stranded-1');
      expect(mockMercadoPagoService.refundPayment).toHaveBeenCalledWith(
        'mp-stranded-1',
        'cleanup-pending-refund-ord-stranded',
      );
      expect(mockPrismaService.group_orders.updateMany).toHaveBeenCalledWith({
        where: { id: 'ord-stranded', status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
    });
  });
});
