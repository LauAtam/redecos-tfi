import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { MercadoPagoService } from './infrastructure/mercado-pago.service';
import { reversePaymentByRemoteStatus } from './infrastructure/prisma-buy-groups.repository';

@Injectable()
export class BuyGroupsCronService {
  private readonly logger = new Logger(BuyGroupsCronService.name);
  private isExpiring = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mercadoPago: MercadoPagoService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  @Cron('5 0 * * *', { timeZone: 'America/Argentina/Buenos_Aires' })
  async handleExpiration() {
    if (this.isExpiring) {
      this.logger.warn('Ejecución previa de handleExpiration aún en curso; omitiendo ciclo superpuesto.');
      return;
    }

    this.isExpiring = true;
    this.logger.log('Iniciando proceso diario de expiración de grupos de compra...');
    const now = new Date();

    try {
      const expiredGroups = await this.prisma.buy_groups.findMany({
        where: {
          status: 'OPEN',
          expires_at: { lte: now },
        },
        include: {
          productos: true,
          group_orders: {
            where: {
              status: { in: ['PENDING', 'PAYMENT_HELD', 'CONFIRMED'] },
            },
            include: {
              profiles: {
                select: { email: true },
              },
            },
          },
        },
      });

      if (expiredGroups.length === 0) {
        this.logger.log('No se encontraron grupos vencidos para cancelar.');
        return;
      }

      this.logger.log(`Encontrados ${expiredGroups.length} grupos vencidos. Procesando liberaciones y reembolsos...`);

      const heldTargets: Array<{ orderId: string; groupId: string; paymentIntentId: string }> = [];
      const confirmedTargets: Array<{ orderId: string; groupId: string; paymentIntentId: string }> = [];
      const strandedPendingTargets: Array<{ orderId: string; groupId: string; paymentIntentId: string }> = [];
      const noPaymentOrderByGroup = new Map<string, string[]>();

      for (const group of expiredGroups) {
        for (const order of group.group_orders || []) {
          if (order.status === 'PAYMENT_HELD' && order.payment_intent_id) {
            heldTargets.push({
              orderId: order.id,
              groupId: group.id,
              paymentIntentId: order.payment_intent_id,
            });
          } else if (order.status === 'CONFIRMED' && order.payment_intent_id) {
            confirmedTargets.push({
              orderId: order.id,
              groupId: group.id,
              paymentIntentId: order.payment_intent_id,
            });
          } else if (order.status === 'PENDING' && order.payment_intent_id) {
            strandedPendingTargets.push({
              orderId: order.id,
              groupId: group.id,
              paymentIntentId: order.payment_intent_id,
            });
          } else {
            const list = noPaymentOrderByGroup.get(group.id) || [];
            list.push(order.id);
            noPaymentOrderByGroup.set(group.id, list);
          }
        }
      }

      const [cancelResults, refundResults, strandedResults] = await Promise.all([
        Promise.allSettled(
          heldTargets.map(async (t) => {
            const success = await this.mercadoPago.cancelPayment(
              t.paymentIntentId,
              `expire-cancel-${t.orderId}`,
            );
            return { ...t, success };
          }),
        ),
        Promise.allSettled(
          confirmedTargets.map(async (t) => {
            const success = await this.mercadoPago.refundPayment(
              t.paymentIntentId,
              `expire-refund-${t.orderId}`,
            );
            return { ...t, success };
          }),
        ),
        Promise.allSettled(
          strandedPendingTargets.map(async (t) => {
            const success = await reversePaymentByRemoteStatus(
              this.mercadoPago,
              t.paymentIntentId,
              'expire-pending',
              t.orderId,
              this.logger,
            );
            return { ...t, success };
          }),
        ),
      ]);

      const successfulOrderIds: string[] = [];
      const failedOrderIds: string[] = [];
      const failedGroupIds = new Set<string>();

      for (const batch of [
        { results: cancelResults, targets: heldTargets },
        { results: refundResults, targets: confirmedTargets },
        { results: strandedResults, targets: strandedPendingTargets },
      ]) {
        batch.results.forEach((result, idx) => {
          const target = batch.targets[idx];
          if (result.status === 'fulfilled' && result.value.success) {
            successfulOrderIds.push(target.orderId);
          } else {
            failedOrderIds.push(target.orderId);
            failedGroupIds.add(target.groupId);
          }
        });
      }

      if (failedOrderIds.length > 0) {
        this.logger.error(
          `No se pudieron liberar/reembolsar fondos en Mercado Pago para ${failedOrderIds.length} órdenes (${failedGroupIds.size} grupos permanecen OPEN para reintento).`,
        );
      }

      const cleanGroups = expiredGroups.filter((g) => !failedGroupIds.has(g.id));
      const cleanGroupIds = cleanGroups.map((g) => g.id);

      const cleanNoPaymentOrderIds: string[] = [];
      for (const gId of cleanGroupIds) {
        const ids = noPaymentOrderByGroup.get(gId);
        if (ids && ids.length > 0) {
          cleanNoPaymentOrderIds.push(...ids);
        }
      }

      const orderIdsToCancel = [...successfulOrderIds, ...cleanNoPaymentOrderIds];

      if (cleanGroupIds.length > 0 || orderIdsToCancel.length > 0) {
        await this.prisma.$transaction(async (tx) => {
          if (cleanGroupIds.length > 0) {
            await tx.buy_groups.updateMany({
              where: {
                id: { in: cleanGroupIds },
                status: 'OPEN',
              },
              data: {
                status: 'CANCELLED',
                closed_at: now,
              },
            });
          }

          if (orderIdsToCancel.length > 0) {
            await tx.group_orders.updateMany({
              where: {
                id: { in: orderIdsToCancel },
              },
              data: {
                status: 'CANCELLED',
              },
            });
          }
        });
      }

      for (const group of cleanGroups) {
        const emails = (group.group_orders || [])
          .filter((o) => o.status === 'PAYMENT_HELD' || o.status === 'CONFIRMED')
          .map((o) => o.profiles?.email)
          .filter((e): e is string => !!e);

        if (emails.length > 0) {
          this.eventEmitter.emit('buyGroup.cancelled', {
            emails,
            groupName: group.productos?.name || 'Compra colectiva',
          });
        }
      }

      this.logger.log(
        `Expiración completada: ${cleanGroupIds.length} grupos cancelados, ${failedGroupIds.size} pendientes de reintento.`,
      );
    } catch (error: any) {
      this.logger.error(`Error al expirar grupos de compra: ${error.message}`);
    } finally {
      this.isExpiring = false;
    }
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async handleCleanupPendingOrders() {
    this.logger.log('Iniciando limpieza de órdenes en estado PENDING colgadas...');
    const threshold = new Date(Date.now() - 5 * 60 * 1000);

    try {
      const deleted = await this.prisma.group_orders.deleteMany({
        where: {
          status: 'PENDING',
          payment_intent_id: null,
          created_at: { lte: threshold },
        },
      });

      if (deleted.count > 0) {
        this.logger.log(`Limpieza completada: se eliminaron ${deleted.count} órdenes huérfanas en PENDING.`);
      } else {
        this.logger.log('No se encontraron órdenes PENDING colgadas para limpiar.');
      }

      const strandedOrders = await this.prisma.group_orders.findMany({
        where: {
          status: 'PENDING',
          payment_intent_id: { not: null },
        },
        select: { id: true, payment_intent_id: true },
      });

      if (strandedOrders.length > 0) {
        let reconciledCount = 0;
        for (const order of strandedOrders) {
          if (!order.payment_intent_id) continue;
          const reversed = await reversePaymentByRemoteStatus(
            this.mercadoPago,
            order.payment_intent_id,
            'cleanup-pending',
            order.id,
            this.logger,
          );
          if (reversed) {
            const res = await this.prisma.group_orders.updateMany({
              where: { id: order.id, status: 'PENDING' },
              data: { status: 'CANCELLED' },
            });
            reconciledCount += res.count;
          } else {
            this.logger.error(
              `No se pudo reconciliar el pago huérfano ${order.payment_intent_id} de la orden ${order.id}; permanecerá en reintento.`,
            );
          }
        }
        this.logger.log(
          `Reconciliación de pagos PENDING huérfanos: ${reconciledCount}/${strandedOrders.length} resueltas.`,
        );
      }
    } catch (error: any) {
      this.logger.error(`Error al limpiar órdenes PENDING colgadas: ${error.message}`);
    }
  }
}
