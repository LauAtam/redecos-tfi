import { Injectable, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { BuyGroupsRepository } from '../interfaces/buy-groups-repository.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { JoinGroupDto } from '../dto/join-group.dto';
import { ConsolidateGroupsDto } from '../dto/consolidate-groups.dto';
import { MercadoPagoService } from './mercado-pago.service';
import { MercadoPagoErrorMapper } from './mercado-pago-error.mapper';
import { EventEmitter2 } from '@nestjs/event-emitter';

const STATEMENT_DESCRIPTOR = 'REDECO';

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  OPEN: ['CANCELLED'],
  COMPLETED: ['PROCESSING_ORDER', 'CANCELLED'],
  PROCESSING_ORDER: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['READY_FOR_PICKUP'],
  READY_FOR_PICKUP: ['FINALIZED'],
  FINALIZED: [],
  CANCELLED: [],
};

export async function reversePaymentByRemoteStatus(
  mercadoPago: MercadoPagoService,
  paymentIntentId: string,
  keyPrefix: string,
  orderId: string,
  logger?: Logger,
): Promise<boolean> {
  try {
    const remoteStatus = await mercadoPago.getPaymentStatus(paymentIntentId);
    if (remoteStatus === 'cancelled' || remoteStatus === 'refunded' || remoteStatus === 'rejected') {
      return true;
    }
    if (remoteStatus === 'approved') {
      return await mercadoPago.refundPayment(paymentIntentId, `${keyPrefix}-refund-${orderId}`);
    }
    if (remoteStatus === 'authorized' || remoteStatus === 'in_process' || remoteStatus === 'pending') {
      return await mercadoPago.cancelPayment(paymentIntentId, `${keyPrefix}-cancel-${orderId}`);
    }
    logger?.warn(
      `Estado remoto indeterminado (${remoteStatus ?? 'null'}) para pago ${paymentIntentId} de orden ${orderId}; queda pendiente de reintento.`,
    );
    return false;
  } catch (error: any) {
    logger?.error(
      `Excepción al reconciliar pago huérfano ${paymentIntentId} de orden ${orderId}: ${error?.message || error}`,
    );
    return false;
  }
}

@Injectable()
export class PrismaBuyGroupsRepository implements BuyGroupsRepository {
  private readonly logger = new Logger(PrismaBuyGroupsRepository.name);
  private readonly groupLocks = new Map<string, Promise<void>>();
  private readonly productLocks = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly mercadoPago: MercadoPagoService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private async acquireNamedLock<T>(
    lockMap: Map<string, Promise<void>>,
    key: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const previous = lockMap.get(key) || Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current, () => current);
    lockMap.set(key, chained);

    await previous.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (lockMap.get(key) === chained) {
        lockMap.delete(key);
      }
    }
  }

  private withGroupLock<T>(groupId: string, fn: () => Promise<T>): Promise<T> {
    return this.acquireNamedLock(this.groupLocks, groupId, fn);
  }

  private withProductLock<T>(productId: string, fn: () => Promise<T>): Promise<T> {
    return this.acquireNamedLock(this.productLocks, productId, fn);
  }

  private getBuenosAiresEndOfDay(): Date {
    const nowBaires = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' }),
    );
    const expiresAtBaires = new Date(nowBaires);
    expiresAtBaires.setHours(23, 59, 59, 999);
    const diffMs = expiresAtBaires.getTime() - nowBaires.getTime();
    return new Date(Date.now() + diffMs);
  }

  private async tryReverseSinglePayment(
    paymentIntentId: string,
    initialOrderStatus: 'CONFIRMED' | 'PAYMENT_HELD',
    idempotencyKey: string,
  ): Promise<boolean> {
    try {
      return initialOrderStatus === 'CONFIRMED'
        ? await this.mercadoPago.refundPayment(paymentIntentId, idempotencyKey)
        : await this.mercadoPago.cancelPayment(paymentIntentId, idempotencyKey);
    } catch (error: any) {
      this.logger.error(
        `Excepción al revertir pago ${paymentIntentId} (${initialOrderStatus}, key=${idempotencyKey}): ${error?.message || error}`,
      );
      return false;
    }
  }

  /**
   * Reverts Mercado Pago holds/captures for a list of orders and reconciles DB state
   * so only verified-reversed orders become CANCELLED (never losing un-refunded payments).
   */
  private async reverseOrdersAndReconcileGroup(
    groupId: string,
    orders: Array<{ id: string; status: string; payment_intent_id?: string | null }>,
    options: { cancelGroupIfClean: boolean; keyPrefix: string; persistConfirmedIds?: string[] },
  ): Promise<{ reversedIds: string[]; failedIds: string[] }> {
    const withPayment = orders.filter((o) => !!o.payment_intent_id);
    const withoutPaymentIds = orders
      .filter((o) => !o.payment_intent_id && o.status !== 'CANCELLED')
      .map((o) => o.id);

    const settled = await Promise.allSettled(
      withPayment.map(async (o) => {
        let success: boolean;
        if (o.status === 'CONFIRMED') {
          success = await this.mercadoPago.refundPayment(
            o.payment_intent_id!,
            `${options.keyPrefix}-refund-${o.id}`,
          );
        } else if (o.status === 'PENDING') {
          success = await reversePaymentByRemoteStatus(
            this.mercadoPago,
            o.payment_intent_id!,
            options.keyPrefix,
            o.id,
            this.logger,
          );
        } else {
          success = await this.mercadoPago.cancelPayment(
            o.payment_intent_id!,
            `${options.keyPrefix}-cancel-${o.id}`,
          );
        }
        return { orderId: o.id, success };
      }),
    );

    const reversedIds: string[] = [...withoutPaymentIds];
    const failedIds: string[] = [];

    settled.forEach((res, idx) => {
      const target = withPayment[idx];
      if (res.status === 'fulfilled' && res.value.success) {
        reversedIds.push(target.id);
      } else {
        failedIds.push(target.id);
      }
    });

    if (failedIds.length > 0) {
      const failedSummary = failedIds
        .map((id) => {
          const ord = withPayment.find((o) => o.id === id);
          return `${id}(payment=${ord?.payment_intent_id ?? 'none'})`;
        })
        .join(', ');
      this.logger.error(
        `Fallo al revertir ${failedIds.length} pagos en grupo ${groupId} [${options.keyPrefix}]: ${failedSummary}`,
      );
    }

    const persistConfirmedSet = new Set(options.persistConfirmedIds ?? []);
    const failedCapturedIds = failedIds.filter((id) => persistConfirmedSet.has(id));

    await this.prisma.$transaction(async (tx) => {
      if (reversedIds.length > 0) {
        await tx.group_orders.updateMany({
          where: { id: { in: reversedIds } },
          data: { status: 'CANCELLED' },
        });
      }

      if (failedCapturedIds.length > 0) {
        await tx.group_orders.updateMany({
          where: { id: { in: failedCapturedIds }, status: { not: 'CANCELLED' } },
          data: { status: 'CONFIRMED' },
        });
      }

      if (options.cancelGroupIfClean && failedIds.length === 0) {
        await tx.buy_groups.updateMany({
          where: { id: groupId, status: 'OPEN' },
          data: { status: 'CANCELLED', closed_at: new Date() },
        });
      }
    });

    return { reversedIds, failedIds };
  }

  async getActiveGroups(nodeId: string): Promise<any> {
    const groups = await this.prisma.buy_groups.findMany({
      where: {
        node_id: nodeId,
        status: 'OPEN',
        expires_at: { gt: new Date() },
      },
      include: {
        productos: true,
        group_orders: {
          select: {
            quantity: true,
            status: true,
            payment_intent_id: true,
          },
        },
      },
    });

    return groups.map((group) => {
      const activeOrders = group.group_orders.filter(
        (o) => o.status !== 'CANCELLED' && !(o.status === 'PENDING' && o.payment_intent_id),
      );
      const gathered = activeOrders.reduce((sum, order) => sum + (order.quantity || 0), 0);
      const unitsLeft = Math.max(0, group.target_size - gathered);

      return {
        id: group.id,
        productId: group.product_id,
        nodeId: group.node_id,
        status: group.status,
        targetSize: group.target_size,
        createdAt: group.created_at,
        closedAt: group.closed_at,
        expiresAt: group.expires_at,
        product: {
          id: group.productos.id,
          name: group.productos.name,
          description: group.productos.description,
          price: group.productos.price,
          bulk_size: group.productos.bulk_size,
          image_url: group.productos.image_url,
          retail_price: group.productos.retail_price,
        },
        unitsBought: gathered,
        unitsLeft,
        progress: group.target_size > 0 ? (gathered / group.target_size) * 100 : 0,
      };
    });
  }

  private async expireGroupWithRefunds(expiredGroupId: string): Promise<void> {
    await this.withGroupLock(expiredGroupId, async () => {
      const group = await this.prisma.buy_groups.findUnique({
        where: { id: expiredGroupId },
        include: {
          productos: true,
          group_orders: {
            where: { status: { in: ['PENDING', 'PAYMENT_HELD', 'CONFIRMED'] } },
            include: { profiles: { select: { email: true } } },
          },
        },
      });

      if (!group || group.status !== 'OPEN') {
        return;
      }

      const { failedIds } = await this.reverseOrdersAndReconcileGroup(
        expiredGroupId,
        group.group_orders,
        { cancelGroupIfClean: true, keyPrefix: 'expire' },
      );

      if (failedIds.length > 0) {
        throw new BadRequestException(
          'No se pudo liberar el grupo vencido anterior porque falló una devolución en Mercado Pago. Intentá nuevamente en unos instantes.',
        );
      }

      const emails = group.group_orders
        .filter((o) => o.status === 'PAYMENT_HELD' || o.status === 'CONFIRMED')
        .map((o) => o.profiles?.email)
        .filter((e): e is string => !!e);

      if (emails.length > 0) {
        this.eventEmitter.emit('buyGroup.cancelled', {
          emails,
          groupName: group.productos?.name || 'Compra colectiva',
        });
      }
    });
  }

  private async reserveUnitInPhase1(userId: string, dto: JoinGroupDto): Promise<{
    expiredGroupIdToRelease?: string;
    groupId?: string;
    tempOrderId?: string;
    targetSize?: number;
    unitPrice?: number;
  }> {
    return await this.prisma.$transaction(
      async (tx) => {
        const lockedProducts = await tx.$queryRaw<
          Array<{ id: string; price: any; bulk_size: number; stock: number }>
        >`SELECT id, price, bulk_size, stock FROM productos WHERE id = ${dto.productId}::uuid FOR UPDATE`;

        const lockedProduct = lockedProducts?.[0];
        if (!lockedProduct) {
          throw new BadRequestException('El producto no existe.');
        }

        if (Number(lockedProduct.stock) <= 0) {
          throw new BadRequestException('El producto no cuenta con stock disponible en este momento.');
        }

        const unitPrice = Number(lockedProduct.price);
        const now = new Date();

        let activeGroup = await tx.buy_groups.findFirst({
          where: {
            product_id: dto.productId,
            node_id: dto.nodeId,
            status: 'OPEN',
            expires_at: { gt: now },
          },
          select: { id: true, target_size: true },
        });

        if (!activeGroup) {
          const expiredOpen = await tx.buy_groups.findFirst({
            where: {
              product_id: dto.productId,
              node_id: dto.nodeId,
              status: 'OPEN',
              expires_at: { lte: now },
            },
            select: { id: true },
          });

          if (expiredOpen) {
            return { expiredGroupIdToRelease: expiredOpen.id };
          }

          activeGroup = await tx.buy_groups.create({
            data: {
              product_id: dto.productId,
              node_id: dto.nodeId,
              target_size: lockedProduct.bulk_size,
              status: 'OPEN',
              expires_at: this.getBuenosAiresEndOfDay(),
            },
            select: { id: true, target_size: true },
          });
        }

        const groupId = activeGroup.id;
        const targetSize = activeGroup.target_size;

        const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
        await tx.group_orders.deleteMany({
          where: {
            group_id: groupId,
            status: 'PENDING',
            payment_intent_id: null,
            created_at: { lte: fiveMinutesAgo },
          },
        });

        const existingOrders = await tx.group_orders.findMany({
          where: {
            group_id: groupId,
            OR: [
              { status: { in: ['PAYMENT_HELD', 'CONFIRMED'] } },
              { status: 'PENDING', payment_intent_id: null },
            ],
          },
          select: { quantity: true },
        });

        const gathered = existingOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);
        const unitsLeft = targetSize - gathered;

        if (dto.quantity > unitsLeft) {
          throw new BadRequestException(
            `La cantidad solicitada (${dto.quantity}) supera las unidades disponibles para completar el grupo (${unitsLeft}).`,
          );
        }

        const tempOrder = await tx.group_orders.create({
          data: {
            group_id: groupId,
            profile_id: userId,
            quantity: dto.quantity,
            unit_price: unitPrice,
            status: 'PENDING',
          },
          select: { id: true },
        });

        return {
          groupId,
          tempOrderId: tempOrder.id,
          targetSize,
          unitPrice,
        };
      },
      { timeout: 20000, maxWait: 15000 },
    );
  }

  private async resolvePayerIdentification(
    userId: string,
    customerId?: string | null,
    savedCardId?: string,
  ): Promise<{ type: string; number: string } | null> {
    if (!customerId || !savedCardId) return null;

    const card = await this.prisma.user_cards.findFirst({
      where: { id: savedCardId, profile_id: userId },
      select: { card_id: true },
    });
    return card
      ? await this.mercadoPago.getSavedCardIdentification(customerId, card.card_id)
      : null;
  }

  async joinOrCreateGroup(userId: string, dto: JoinGroupDto): Promise<any> {
    if (dto.quantity <= 0) {
      throw new BadRequestException('La cantidad debe ser mayor a cero.');
    }

    const [product, node, profile] = await Promise.all([
      this.prisma.productos.findUnique({
        where: { id: dto.productId },
        select: { id: true, price: true, bulk_size: true, stock: true, name: true, category_id: true },
      }),
      this.prisma.nodos.findUnique({
        where: { id: dto.nodeId },
        select: { id: true },
      }),
      this.prisma.profiles.findUnique({
        where: { id: userId },
        select: {
          customer_id: true,
          email: true,
          first_name: true,
          last_name: true,
          created_at: true,
        },
      }),
    ]);

    if (!product) {
      throw new BadRequestException('El producto no existe.');
    }
    if (Number(product.stock) <= 0) {
      throw new BadRequestException('El producto no cuenta con stock disponible en este momento.');
    }
    if (!node) {
      throw new BadRequestException('El punto de retiro no existe.');
    }

    let reservation = await this.reserveUnitInPhase1(userId, dto);
    if (reservation.expiredGroupIdToRelease) {
      await this.expireGroupWithRefunds(reservation.expiredGroupIdToRelease);
      reservation = await this.reserveUnitInPhase1(userId, dto);
    }

    if (
      !reservation.groupId ||
      !reservation.tempOrderId ||
      !reservation.targetSize ||
      reservation.unitPrice === undefined
    ) {
      throw new BadRequestException('No se pudo inicializar la reserva del grupo de compra.');
    }

    const { groupId, tempOrderId, targetSize, unitPrice } = reservation;

    // --- FASE 2: Pre-autorización en Mercado Pago (Fuera de transacción DB) ---
    const amount = Math.round(unitPrice * dto.quantity * 100) / 100;
    let paymentResult: { id: string; status: string };

    try {
      const identification = await this.resolvePayerIdentification(
        userId,
        profile?.customer_id,
        dto.savedCardId,
      );
      paymentResult = await this.mercadoPago.createPreauthorizedPayment(
        amount,
        dto.paymentToken,
        dto.cardholderEmail || profile?.email || '',
        dto.paymentMethodId,
        profile?.customer_id || undefined,
        `preauth-${tempOrderId}`,
        dto.paymentTypeId,
        `redeco-order-${tempOrderId}`,
        {
          payerFirstName: profile?.first_name ?? undefined,
          payerLastName: profile?.last_name ?? undefined,
          payerIdentificationType: identification?.type,
          payerIdentificationNumber: identification?.number,
          payerRegistrationDate: profile?.created_at ?? undefined,
          statementDescriptor: STATEMENT_DESCRIPTOR,
          deviceId: dto.deviceId,
          itemId: product.id,
          itemDescription: product.name,
          itemCategoryId: product.category_id ?? undefined,
          itemQuantity: dto.quantity,
          itemUnitPrice: unitPrice,
        },
      );
    } catch (paymentError: any) {
      await this.prisma.group_orders.deleteMany({
        where: { id: tempOrderId, status: 'PENDING' },
      });
      await this.cleanupEmptyGroup(groupId);
      throw MercadoPagoErrorMapper.map(paymentError.raw || paymentError);
    }

    if (
      !paymentResult ||
      !paymentResult.id ||
      !['authorized', 'approved', 'pending', 'in_process'].includes(paymentResult.status)
    ) {
      await this.prisma.group_orders.deleteMany({
        where: { id: tempOrderId, status: 'PENDING' },
      });
      await this.cleanupEmptyGroup(groupId);
      throw new BadRequestException(
        `El pago fue rechazado o no pudo ser procesado por Mercado Pago. Estado: ${paymentResult?.status || 'desconocido'}.`,
      );
    }

    const initialOrderStatus = paymentResult.status === 'approved' ? 'CONFIRMED' : 'PAYMENT_HELD';

    // --- FASE 3: Confirmación de orden y cierre serializado en orden canónico (productLock -> groupLock) ---
    return await this.withProductLock(dto.productId, () =>
      this.withGroupLock(groupId, async () => {
        const currentGroup = await this.prisma.buy_groups.findUnique({
          where: { id: groupId },
          select: { status: true, target_size: true },
        });
        const currentTempOrder = await this.prisma.group_orders.findUnique({
          where: { id: tempOrderId },
        });

        if (
          !currentGroup ||
          currentGroup.status !== 'OPEN' ||
          !currentTempOrder ||
          currentTempOrder.status !== 'PENDING'
        ) {
          if (currentTempOrder?.status === 'CONFIRMED') {
            return currentTempOrder;
          }

          const reversed = await this.tryReverseSinglePayment(
            paymentResult.id,
            initialOrderStatus,
            initialOrderStatus === 'CONFIRMED'
              ? `closed-refund-${tempOrderId}`
              : `closed-cancel-${tempOrderId}`,
          );

          let persistedCount = 0;
          try {
            const updated = await this.prisma.group_orders.updateMany({
              where: { id: tempOrderId },
              data: {
                status: reversed ? 'CANCELLED' : 'PENDING',
                payment_intent_id: paymentResult.id,
              },
            });
            persistedCount = updated?.count ?? 0;
          } catch (persistErr: any) {
            this.logger.error(
              `No se pudo persistir reconciliación de orden ${tempOrderId} (pago=${paymentResult.id}, grupo=${groupId}): ${persistErr?.message || persistErr}`,
            );
          }

          if (reversed) {
            throw new BadRequestException(
              'El grupo ya cerró o fue cancelado mientras se procesaba tu pago. Tu pago fue revertido.',
            );
          }

          if (persistedCount === 0) {
            this.logger.error(
              `Orden ${tempOrderId} inexistente al persistir pago no revertido ${paymentResult.id} (${initialOrderStatus}) en grupo ${groupId} (estado grupo: ${currentGroup?.status ?? 'MISSING'}).`,
            );
          } else {
            this.logger.error(
              `No se pudo revertir automáticamente el pago ${paymentResult.id} (${initialOrderStatus}) para orden ${tempOrderId} en grupo ${groupId} (estado grupo: ${currentGroup?.status ?? 'MISSING'}). Quedó registrada en PENDING con payment_intent_id para reintento.`,
            );
          }

          throw new BadRequestException(
            'El grupo ya cerró o fue cancelado mientras se procesaba tu pago y no se pudo revertir automáticamente. Quedó registrado para reintento automático.',
          );
        }

        let newOrder: any;
        try {
          newOrder = await this.prisma.group_orders.update({
            where: { id: tempOrderId },
            data: {
              status: initialOrderStatus,
              payment_intent_id: paymentResult.id,
            },
          });
        } catch (error: any) {
          const reversed = await this.tryReverseSinglePayment(
            paymentResult.id,
            initialOrderStatus,
            `rollback-${tempOrderId}`,
          );

          if (reversed) {
            await this.prisma.group_orders.deleteMany({ where: { id: tempOrderId } }).catch(() => undefined);
            await this.cleanupEmptyGroup(groupId);
            throw new BadRequestException(`No se pudo confirmar tu reserva de compra: ${error.message}`);
          }

          this.logger.error(
            `Fallo al revertir pago ${paymentResult.id} (${initialOrderStatus}) tras error al actualizar orden ${tempOrderId} (grupo ${groupId}): ${error.message}`,
          );
          await this.prisma.group_orders
            .updateMany({
              where: { id: tempOrderId },
              data: { status: 'PENDING', payment_intent_id: paymentResult.id },
            })
            .catch((persistErr: any) => {
              this.logger.error(
                `No se pudo persistir payment_intent_id ${paymentResult.id} en orden ${tempOrderId}: ${persistErr?.message || persistErr}`,
              );
            });
          throw new BadRequestException(
            `No se pudo confirmar tu reserva de compra (${error.message}) y el pago quedó pendiente de reversión automática.`,
          );
        }

        const activeOrders = await this.prisma.group_orders.findMany({
          where: {
            group_id: groupId,
            status: { in: ['PAYMENT_HELD', 'CONFIRMED'] },
          },
          select: { id: true, quantity: true, payment_intent_id: true, status: true },
        });

        const totalGathered = activeOrders.reduce((sum, o) => sum + (o.quantity || 0), 0);
        const groupTargetSize = currentGroup.target_size || targetSize;

        if (totalGathered < groupTargetSize) {
          return newOrder;
        }

        // Bajo productLock: verificar stock actual antes de disparar capturas externas en MP
        const freshProduct = await this.prisma.productos.findUnique({
          where: { id: dto.productId },
          select: { stock: true },
        });

        if (!freshProduct || Number(freshProduct.stock) <= 0) {
          const { failedIds } = await this.reverseOrdersAndReconcileGroup(groupId, activeOrders, {
            cancelGroupIfClean: true,
            keyPrefix: 'nostock',
          });
          if (failedIds.length > 0) {
            this.logger.error(
              `Stock agotado en grupo ${groupId}: quedaron ${failedIds.length} pagos pendientes de reversión [${failedIds.join(', ')}].`,
            );
            throw new BadRequestException(
              `El producto se quedó sin stock antes de cerrar el grupo. Además quedaron ${failedIds.length} pagos pendientes de reversión para reintento.`,
            );
          }
          throw new BadRequestException('El producto se quedó sin stock antes de cerrar el grupo.');
        }

        const heldToCapture = activeOrders.filter(
          (o) => o.payment_intent_id && o.status === 'PAYMENT_HELD',
        );

        const captureResults = await Promise.allSettled(
          heldToCapture.map(async (o) => {
            const success = await this.mercadoPago.capturePayment(
              o.payment_intent_id!,
              `capture-${o.id}`,
            );
            return { orderId: o.id, paymentIntentId: o.payment_intent_id!, success };
          }),
        );

        const successfulOrderIds: string[] = [];
        const failedOrderIds: string[] = [];

        for (let idx = 0; idx < captureResults.length; idx++) {
          const result = captureResults[idx];
          const target = heldToCapture[idx];

          if (result.status === 'fulfilled' && result.value.success) {
            successfulOrderIds.push(target.id);
          } else {
            const remoteStatus = await this.mercadoPago.getPaymentStatus(target.payment_intent_id!);
            if (remoteStatus === 'approved') {
              successfulOrderIds.push(target.id);
            } else {
              failedOrderIds.push(target.id);
            }
          }
        }

        const allCapturesSuccessful = failedOrderIds.length === 0;

        try {
          await this.prisma.$transaction(async (tx) => {
            const lockedGroupRows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
              SELECT id, status FROM buy_groups WHERE id = ${groupId}::uuid FOR UPDATE
            `;
            if (!lockedGroupRows?.[0] || lockedGroupRows[0].status !== 'OPEN') {
              throw new Error('GROUP_ALREADY_CLOSED');
            }

            if (allCapturesSuccessful) {
              const decremented = await tx.productos.updateMany({
                where: { id: dto.productId, stock: { gt: 0 } },
                data: { stock: { decrement: 1 } },
              });
              if (decremented.count === 0) {
                throw new Error('OUT_OF_STOCK');
              }

              await tx.buy_groups.update({
                where: { id: groupId },
                data: {
                  status: 'COMPLETED',
                  closed_at: new Date(),
                },
              });
            } else {
              this.logger.warn(
                `Falla parcial de cobros en grupo ${groupId}. Exitosas: ${successfulOrderIds.length}, Fallidas: ${failedOrderIds.length}. El grupo permanece OPEN.`,
              );
            }

            if (successfulOrderIds.length > 0) {
              await tx.group_orders.updateMany({
                where: { id: { in: successfulOrderIds } },
                data: { status: 'CONFIRMED' },
              });
            }

            if (failedOrderIds.length > 0) {
              await tx.group_orders.updateMany({
                where: { id: { in: failedOrderIds } },
                data: { status: 'CANCELLED' },
              });
            }
          });
        } catch (updateError: any) {
          this.logger.error(
            `Error en TX de cierre del grupo ${groupId} (${updateError.message}). Revirtiendo cobros y reconciliando DB...`,
          );

          const newlyCapturedSet = new Set(successfulOrderIds);
          const ordersToReverse = activeOrders.map((o) =>
            newlyCapturedSet.has(o.id) ? { ...o, status: 'CONFIRMED' } : o,
          );

          const { failedIds } = await this.reverseOrdersAndReconcileGroup(groupId, ordersToReverse, {
            cancelGroupIfClean: updateError.message === 'OUT_OF_STOCK',
            keyPrefix: 'txrollback',
            persistConfirmedIds: successfulOrderIds,
          });

          if (failedIds.length > 0) {
            this.logger.error(
              `Rollback del grupo ${groupId} con ${failedIds.length} devoluciones fallidas [${failedIds.join(', ')}].`,
            );
            throw new BadRequestException(
              `No se pudo consolidar el grupo y confirmar el cierre (${updateError.message}). Además quedaron ${failedIds.length} pagos pendientes de reversión para reintento.`,
            );
          }

          throw new BadRequestException(
            `No se pudo consolidar el grupo y confirmar el cierre: ${updateError.message}`,
          );
        }

        if (failedOrderIds.includes(newOrder.id)) {
          throw new BadRequestException(
            'Tu pago pre-autorizado no pudo ser capturado al cerrar el grupo. Verificá tu tarjeta o reintentá.',
          );
        }

        if (successfulOrderIds.includes(newOrder.id)) {
          newOrder.status = 'CONFIRMED';
        }

        if (allCapturesSuccessful) {
          this.emitGroupEvent(groupId, 'buyGroup.consolidated');
        }

        return newOrder;
      }),
    );
  }

  private async emitGroupEvent(groupId: string, eventName: string) {
    try {
      const group = await this.prisma.buy_groups.findUnique({
        where: { id: groupId },
        include: {
          productos: true,
          group_orders: {
            where: { status: { in: ['CONFIRMED', 'FINALIZED'] } },
            include: { profiles: true },
          },
        },
      });

      if (group) {
        const emails = group.group_orders
          .map((o) => o.profiles?.email)
          .filter((e): e is string => Boolean(e));
        if (emails.length > 0) {
          this.eventEmitter.emit(eventName, { emails, groupName: group.productos.name });
        }
      }
    } catch (err) {
      this.logger.error(`Error emitting event ${eventName} for group ${groupId}`, err);
    }
  }

  private async cleanupEmptyGroup(groupId: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM buy_groups WHERE id = ${groupId}::uuid FOR UPDATE
        `;
        if (!locked?.[0]) {
          return;
        }
        const activeOrdersCount = await tx.group_orders.count({
          where: { group_id: groupId },
        });
        if (activeOrdersCount === 0) {
          await tx.buy_groups.delete({ where: { id: groupId } });
          this.logger.log(`Grupo de compra vacío ${groupId} eliminado correctamente.`);
        }
      });
    } catch (cleanupError: any) {
      this.logger.error(`Fallo al limpiar grupo vacío ${groupId}: ${cleanupError.message}`);
    }
  }

  async getMyOrders(userId: string): Promise<any> {
    const orders = await this.prisma.group_orders.findMany({
      where: { profile_id: userId },
      orderBy: { created_at: 'desc' },
      include: {
        buy_groups: {
          include: {
            productos: {
              select: {
                id: true,
                name: true,
                price: true,
                image_url: true,
              },
            },
            nodos: {
              select: {
                id: true,
                name: true,
                address: true,
              },
            },
          },
        },
      },
    });

    return orders.map((order) => ({
      id: order.id,
      group_id: order.group_id,
      profile_id: order.profile_id,
      quantity: order.quantity,
      unit_price: order.unit_price,
      status: order.status,
      created_at: order.created_at,
      group: {
        id: order.buy_groups.id,
        status: order.buy_groups.status,
        target_size: order.buy_groups.target_size,
        product: order.buy_groups.productos,
        node: order.buy_groups.nodos,
      },
    }));
  }

  async findFiltered(filters: { status?: string; nodeId?: string; productId?: string }): Promise<any[]> {
    const where: any = {};
    if (filters.status) {
      where.status = filters.status;
    }
    if (filters.nodeId) {
      where.node_id = filters.nodeId;
    }
    if (filters.productId) {
      where.product_id = filters.productId;
    }

    const groups = await this.prisma.buy_groups.findMany({
      where,
      include: {
        productos: true,
        nodos: true,
        group_orders: {
          select: {
            id: true,
            quantity: true,
            unit_price: true,
            status: true,
            payment_intent_id: true,
            profiles: {
              select: {
                first_name: true,
                last_name: true,
                email: true,
              },
            },
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    return groups.map((group) => {
      const activeOrders = group.group_orders.filter(
        (o) => o.status !== 'CANCELLED' && !(o.status === 'PENDING' && o.payment_intent_id),
      );
      const gathered = activeOrders.reduce((sum, order) => sum + (order.quantity || 0), 0);
      const unitsLeft = Math.max(0, group.target_size - gathered);
      const totalWholesaleAmount =
        Math.round(
          activeOrders.reduce(
            (sum, order) => sum + Number(order.unit_price || 0) * (order.quantity || 0),
            0,
          ) * 100,
        ) / 100;

      return {
        id: group.id,
        productId: group.product_id,
        nodeId: group.node_id,
        status: group.status,
        targetSize: group.target_size,
        createdAt: group.created_at,
        closedAt: group.closed_at,
        expiresAt: group.expires_at,
        product: {
          id: group.productos.id,
          name: group.productos.name,
          description: group.productos.description,
          price: group.productos.price,
          bulk_size: group.productos.bulk_size,
          image_url: group.productos.image_url,
          retail_price: group.productos.retail_price,
        },
        node: {
          id: group.nodos.id,
          name: group.nodos.name,
          address: group.nodos.address,
        },
        unitsBought: gathered,
        unitsLeft,
        totalWholesaleAmount,
        progress: group.target_size > 0 ? (gathered / group.target_size) * 100 : 0,
        orders: activeOrders.map((o) => ({
          id: o.id,
          quantity: o.quantity,
          unitPrice: Number(o.unit_price || 0),
          status: o.status,
          buyerName: `${o.profiles?.first_name || ''} ${o.profiles?.last_name || ''}`.trim() || 'Vecino',
          buyerEmail: o.profiles?.email || '',
        })),
      };
    });
  }

  async getCoordinatorNodeId(userId: string): Promise<string | null> {
    const profile = await this.prisma.profiles.findUnique({
      where: { id: userId },
      select: { default_node_id: true },
    });
    return profile?.default_node_id || null;
  }

  async getGroupNodeId(groupId: string): Promise<string | null> {
    const group = await this.prisma.buy_groups.findUnique({
      where: { id: groupId },
      select: { node_id: true },
    });
    return group?.node_id || null;
  }

  async updateStatus(
    id: string,
    status: string,
    callerRole?: string,
    callerId?: string,
  ): Promise<any> {
    return await this.withGroupLock(id, async () => {
      const group = await this.prisma.buy_groups.findUnique({
        where: { id },
        include: { group_orders: true },
      });

      if (!group) {
        throw new BadRequestException('El grupo de compra especificado no existe.');
      }

      if (callerRole === 'NODO') {
        if (!callerId) {
          throw new ForbiddenException('Identidad de coordinador requerida.');
        }
        const coordinatorNodeId = await this.getCoordinatorNodeId(callerId);
        if (!coordinatorNodeId || group.node_id !== coordinatorNodeId) {
          throw new ForbiddenException('No tiene permisos para modificar grupos de otros nodos.');
        }
        const allowedNodoStatuses = ['READY_FOR_PICKUP', 'FINALIZED'];
        if (!allowedNodoStatuses.includes(status)) {
          throw new ForbiddenException(
            `Un Coordinador de Nodo sólo puede actualizar estados a: ${allowedNodoStatuses.join(', ')}`,
          );
        }
      }

      const allowedNextStatuses = ALLOWED_TRANSITIONS[group.status] ?? [];
      if (!allowedNextStatuses.includes(status)) {
        throw new BadRequestException(
          `Transición de estado inválida: no se puede pasar de ${group.status} a ${status}.`,
        );
      }

      if (status === 'PROCESSING_ORDER') {
        const gathered = group.group_orders
          .filter((o) => o.status === 'CONFIRMED' || o.status === 'PAYMENT_HELD')
          .reduce((sum, o) => sum + (o.quantity || 0), 0);
        if (gathered < group.target_size) {
          throw new BadRequestException(
            `No se puede cambiar el estado a ${status} porque el grupo de compra no ha alcanzado las unidades del bulto (${gathered}/${group.target_size}).`,
          );
        }
      }

      const successfulOrderIds: string[] = [];
      const failedOrderIds: string[] = [];

      if (status === 'CANCELLED') {
        const pendingOrders = group.group_orders.filter(
          (o) => o.status === 'PAYMENT_HELD' && o.payment_intent_id,
        );
        const confirmedOrders = group.group_orders.filter(
          (o) => o.status === 'CONFIRMED' && o.payment_intent_id,
        );
        const strandedPendingOrders = group.group_orders.filter(
          (o) => o.status === 'PENDING' && o.payment_intent_id,
        );

        const [cancelResults, refundResults, strandedResults] = await Promise.all([
          Promise.allSettled(
            pendingOrders.map(async (o) => ({
              orderId: o.id,
              success: await this.mercadoPago.cancelPayment(
                o.payment_intent_id!,
                `admin-cancel-${o.id}`,
              ),
            })),
          ),
          Promise.allSettled(
            confirmedOrders.map(async (o) => ({
              orderId: o.id,
              success: await this.mercadoPago.refundPayment(
                o.payment_intent_id!,
                `admin-refund-${o.id}`,
              ),
            })),
          ),
          Promise.allSettled(
            strandedPendingOrders.map(async (o) => ({
              orderId: o.id,
              success: await reversePaymentByRemoteStatus(
                this.mercadoPago,
                o.payment_intent_id!,
                'admin-pending',
                o.id,
                this.logger,
              ),
            })),
          ),
        ]);

        cancelResults.forEach((result, idx) => {
          if (result.status === 'fulfilled' && result.value.success) {
            successfulOrderIds.push(pendingOrders[idx].id);
          } else {
            failedOrderIds.push(pendingOrders[idx].id);
          }
        });

        refundResults.forEach((result, idx) => {
          if (result.status === 'fulfilled' && result.value.success) {
            successfulOrderIds.push(confirmedOrders[idx].id);
          } else {
            failedOrderIds.push(confirmedOrders[idx].id);
          }
        });

        strandedResults.forEach((result, idx) => {
          if (result.status === 'fulfilled' && result.value.success) {
            successfulOrderIds.push(strandedPendingOrders[idx].id);
          } else {
            failedOrderIds.push(strandedPendingOrders[idx].id);
          }
        });

        if (successfulOrderIds.length > 0 && failedOrderIds.length > 0) {
          await this.prisma.group_orders.updateMany({
            where: { id: { in: successfulOrderIds } },
            data: { status: 'CANCELLED' },
          });
        }

        if (failedOrderIds.length > 0) {
          throw new BadRequestException(
            `No se pudieron liberar o reembolsar ${failedOrderIds.length} pagos en Mercado Pago. El grupo no fue cancelado para permitir reintentos.`,
          );
        }
      }

      const updateData: any = { status };
      if (status === 'FINALIZED' || status === 'CANCELLED') {
        updateData.closed_at = new Date();
      }

      const result = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.buy_groups.updateMany({
          where: { id, status: group.status },
          data: updateData,
        });

        if (updated.count === 0) {
          throw new BadRequestException(
            'El estado del grupo cambió de forma concurrente. Recargá e intentá nuevamente.',
          );
        }

        if (status === 'FINALIZED') {
          await tx.group_orders.updateMany({
            where: { group_id: id, status: 'CONFIRMED' },
            data: { status: 'FINALIZED' },
          });
        }

        if (status === 'CANCELLED') {
          if (group.status === 'COMPLETED' || group.status === 'PROCESSING_ORDER') {
            await tx.productos.update({
              where: { id: group.product_id },
              data: { stock: { increment: 1 } },
            });
          }

          const noIntentOrderIds = group.group_orders
            .filter(
              (o) =>
                (o.status === 'PENDING' || o.status === 'PAYMENT_HELD' || o.status === 'CONFIRMED') &&
                !o.payment_intent_id,
            )
            .map((o) => o.id);

          const ordersToCancel = [...successfulOrderIds, ...noIntentOrderIds];
          if (ordersToCancel.length > 0) {
            await tx.group_orders.updateMany({
              where: { id: { in: ordersToCancel } },
              data: { status: 'CANCELLED' },
            });
          }
        }

        return await tx.buy_groups.findUnique({ where: { id } });
      });

      if (status === 'SHIPPED') this.emitGroupEvent(id, 'buyGroup.shipped');
      if (status === 'READY_FOR_PICKUP') this.emitGroupEvent(id, 'buyGroup.readyForPickup');
      if (status === 'FINALIZED') this.emitGroupEvent(id, 'buyGroup.retrieved');
      if (status === 'CANCELLED') {
        const fullGroup = await this.prisma.buy_groups.findUnique({
          where: { id },
          include: {
            productos: true,
            group_orders: {
              include: { profiles: { select: { email: true } } },
            },
          },
        });
        const emails = (fullGroup?.group_orders || [])
          .map((o) => o.profiles?.email)
          .filter((e): e is string => !!e);
        if (emails.length > 0) {
          this.eventEmitter.emit('buyGroup.cancelled', {
            emails,
            groupName: fullGroup?.productos?.name || 'Compra colectiva',
          });
        }
      }

      return result;
    });
  }

  async consolidateGroups(userId: string, userRole: string, dto: ConsolidateGroupsDto): Promise<any> {
    const { nodeId, groupIds } = dto;

    const node = await this.prisma.nodos.findUnique({
      where: { id: nodeId },
      select: { id: true },
    });
    if (!node) {
      throw new BadRequestException('El nodo de retiro especificado no existe.');
    }

    if (userRole === 'NODO') {
      const coordinatorNodeId = await this.getCoordinatorNodeId(userId);
      if (!coordinatorNodeId || coordinatorNodeId !== nodeId) {
        throw new ForbiddenException('No tiene permisos para consolidar grupos de otros nodos.');
      }
    }

    const whereClause: any = {
      node_id: nodeId,
      status: 'COMPLETED',
    };
    if (groupIds && groupIds.length > 0) {
      whereClause.id = { in: groupIds };
    }

    const { actualGroupIds, groupsToConsolidate } = await this.prisma.$transaction(async (tx) => {
      const groups = await tx.buy_groups.findMany({
        where: whereClause,
        include: {
          productos: true,
          group_orders: {
            where: { status: 'CONFIRMED' },
          },
        },
      });

      if (groups.length === 0) {
        throw new BadRequestException('No se encontraron grupos en estado COMPLETED para consolidar.');
      }

      for (const group of groups) {
        const totalQuantity = group.group_orders.reduce((sum, order) => sum + order.quantity, 0);
        if (totalQuantity < group.target_size) {
          throw new BadRequestException(
            `El grupo de compra para ${group.productos.name} (${group.id.substring(0, 8)}) no puede ser consolidado porque no ha alcanzado las unidades del bulto (${totalQuantity}/${group.target_size}).`,
          );
        }
      }

      const ids = groups.map((g) => g.id);
      const updated = await tx.buy_groups.updateMany({
        where: { id: { in: ids }, status: 'COMPLETED' },
        data: { status: 'PROCESSING_ORDER' },
      });

      if (updated.count !== ids.length) {
        throw new BadRequestException(
          'Uno o más grupos cambiaron de estado simultáneamente. Recargá e intentá nuevamente.',
        );
      }

      return { actualGroupIds: ids, groupsToConsolidate: groups };
    });

    const productSummaryMap = new Map<
      string,
      {
        productId: string;
        productName: string;
        totalQuantity: number;
        bulkSize: number;
        totalBulks: number;
        wholesaleUnitPrice: number;
        totalAmount: number;
      }
    >();

    for (const group of groupsToConsolidate) {
      const totalQuantity = group.group_orders.reduce((sum, order) => sum + order.quantity, 0);
      const fallbackPrice = Number(group.productos.price);
      const amount = group.group_orders.reduce(
        (sum, order) => sum + Number(order.unit_price ?? fallbackPrice) * order.quantity,
        0,
      );
      const wholesaleUnitPrice = totalQuantity > 0 ? amount / totalQuantity : fallbackPrice;

      const existing = productSummaryMap.get(group.product_id);
      if (existing) {
        existing.totalQuantity += totalQuantity;
        existing.totalAmount += amount;
        existing.wholesaleUnitPrice =
          existing.totalQuantity > 0 ? existing.totalAmount / existing.totalQuantity : wholesaleUnitPrice;
        existing.totalBulks = Math.ceil(existing.totalQuantity / existing.bulkSize);
      } else {
        productSummaryMap.set(group.product_id, {
          productId: group.product_id,
          productName: group.productos.name,
          totalQuantity,
          bulkSize: group.productos.bulk_size,
          totalBulks: Math.ceil(totalQuantity / group.productos.bulk_size),
          wholesaleUnitPrice,
          totalAmount: amount,
        });
      }
    }

    const items = Array.from(productSummaryMap.values());
    const totalPurchaseAmount = items.reduce((sum, item) => sum + item.totalAmount, 0);

    return {
      nodeId,
      consolidatedAt: new Date(),
      consolidatedGroupsCount: actualGroupIds.length,
      items,
      totalPurchaseAmount,
    };
  }
}
