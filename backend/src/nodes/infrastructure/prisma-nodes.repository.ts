import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as crypto from 'crypto';
import { NodesRepository } from '../interfaces/nodes-repository.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateNodeDto } from '../dto/create-node.dto';
import { UpdateNodeDto } from '../dto/update-node.dto';

const MAX_OTP_ATTEMPTS = 5;

@Injectable()
export class PrismaNodesRepository implements NodesRepository {
  private readonly failedOtpAttempts = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private getOtpSecret(): string {
    const secret = process.env.OTP_HASH_SECRET || process.env.SUPABASE_JWT_SECRET;
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new InternalServerErrorException('OTP_HASH_SECRET no está configurado en producción.');
    }
    return secret || 'redeco-local-otp-dev-secret';
  }

  private hashOtp(profileId: string, otp: string): string {
    return crypto
      .createHmac('sha256', this.getOtpSecret())
      .update(`${profileId}:${otp}`)
      .digest('hex');
  }

  private verifyOtpHash(profileId: string, otp: string, storedHash: string): boolean {
    const candidateHash = this.hashOtp(profileId, otp);
    const candidateBuf = Buffer.from(candidateHash, 'utf8');
    const storedBuf = Buffer.from(storedHash, 'utf8');
    if (candidateBuf.length !== storedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(candidateBuf, storedBuf);
  }

  async findAll(): Promise<any[]> {
    const nodes = await this.prisma.nodos.findMany({
      include: {
        _count: {
          select: { profiles: true },
        },
      },
    });

    return nodes.map((node) => {
      const { _count, ...rest } = node;
      return {
        ...rest,
        participants_count: _count.profiles,
      };
    });
  }

  async findOne(id: string): Promise<any> {
    const node = await this.prisma.nodos.findUnique({
      where: { id },
    });
    if (!node) throw new NotFoundException(`Node with ID ${id} not found`);
    return node;
  }

  async create(createNodeDto: CreateNodeDto): Promise<any> {
    return await this.prisma.nodos.create({
      data: {
        name: createNodeDto.name,
        address: createNodeDto.address,
        manager_name: createNodeDto.manager_name,
        ...(createNodeDto.latitude !== undefined ? { latitude: createNodeDto.latitude } : {}),
        ...(createNodeDto.longitude !== undefined ? { longitude: createNodeDto.longitude } : {}),
      },
    });
  }

  async update(id: string, updateNodeDto: UpdateNodeDto): Promise<any> {
    try {
      const data: {
        name?: string;
        address?: string;
        manager_name?: string;
        latitude?: number | null;
        longitude?: number | null;
      } = {};

      if (updateNodeDto.name !== undefined) data.name = updateNodeDto.name;
      if (updateNodeDto.address !== undefined) data.address = updateNodeDto.address;
      if (updateNodeDto.manager_name !== undefined) data.manager_name = updateNodeDto.manager_name;
      if (updateNodeDto.latitude !== undefined) data.latitude = updateNodeDto.latitude;
      if (updateNodeDto.longitude !== undefined) data.longitude = updateNodeDto.longitude;

      return await this.prisma.nodos.update({
        where: { id },
        data,
      });
    } catch (error: any) {
      if (error.code === 'P2025') {
        throw new NotFoundException(`Node with ID ${id} not found`);
      }
      throw error;
    }
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    try {
      await this.prisma.nodos.delete({
        where: { id },
      });
      return { deleted: true };
    } catch (error: any) {
      if (error.code === 'P2025') {
        return { deleted: true };
      }
      throw error;
    }
  }

  async getCoordinatorNodeId(profileId: string): Promise<string | null> {
    const profile = await this.prisma.profiles.findUnique({
      where: { id: profileId },
      select: { default_node_id: true },
    });
    return profile?.default_node_id ?? null;
  }

  async getDashboardStats(id: string): Promise<any> {
    const node = await this.findOne(id);

    const [
      processingOrderCount,
      shippedCount,
      readyForPickupCount,
      completedCount,
      finalizedCount,
    ] = await Promise.all([
      this.prisma.buy_groups.count({ where: { node_id: id, status: 'PROCESSING_ORDER' } }),
      this.prisma.buy_groups.count({ where: { node_id: id, status: 'SHIPPED' } }),
      this.prisma.buy_groups.count({ where: { node_id: id, status: 'READY_FOR_PICKUP' } }),
      this.prisma.buy_groups.count({ where: { node_id: id, status: 'COMPLETED' } }),
      this.prisma.buy_groups.count({ where: { node_id: id, status: 'FINALIZED' } }),
    ]);

    const orders = await this.prisma.group_orders.findMany({
      where: {
        status: { in: ['CONFIRMED', 'FINALIZED'] },
        buy_groups: {
          node_id: id,
        },
      },
      include: {
        buy_groups: {
          include: {
            productos: true,
          },
        },
      },
    });

    const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const last6Months: { name: string; year: number; month: number; sales: number; commission: number }[] = [];
    const today = new Date();

    for (let i = 5; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      last6Months.push({
        name: `${monthNames[d.getMonth()]} ${d.getFullYear().toString().substring(2)}`,
        year: d.getFullYear(),
        month: d.getMonth(),
        sales: 0,
        commission: 0,
      });
    }

    let totalSales = 0;
    const productQuantities: { [key: string]: { name: string; qty: number } } = {};

    for (const order of orders) {
      const salesAmount = Number(order.quantity) * Number(order.unit_price);
      totalSales += salesAmount;

      const orderDate = new Date(order.created_at);
      const bucket = last6Months.find(
        (b) => b.year === orderDate.getFullYear() && b.month === orderDate.getMonth(),
      );
      if (bucket) {
        bucket.sales += salesAmount;
        bucket.commission += salesAmount * 0.1;
      }

      const prod = order.buy_groups?.productos;
      if (prod) {
        if (!productQuantities[prod.id]) {
          productQuantities[prod.id] = { name: prod.name, qty: 0 };
        }
        productQuantities[prod.id].qty += order.quantity;
      }
    }

    const sortedProducts = Object.values(productQuantities)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    return {
      node: {
        id: node.id,
        name: node.name,
        address: node.address,
        manager_name: node.manager_name,
      },
      stats: {
        processingOrderCount,
        shippedCount,
        readyForPickupCount,
        completedCount,
        finalizedCount,
        totalSales,
        totalEarnings: totalSales * 0.1,
      },
      charts: {
        earnings: {
          labels: last6Months.map((b) => b.name),
          salesData: last6Months.map((b) => b.sales),
          commissionData: last6Months.map((b) => b.commission),
        },
        logistics: {
          labels: ['En Preparación', 'En Camino', 'Para Retirar', 'Finalizados'],
          data: [processingOrderCount, shippedCount, readyForPickupCount, finalizedCount],
        },
        topProducts: {
          labels: sortedProducts.map((p) => p.name),
          data: sortedProducts.map((p) => p.qty),
        },
      },
    };
  }

  async generateWithdrawalOtp(profileId: string): Promise<any> {
    const activeOrders = await this.prisma.group_orders.findMany({
      where: {
        profile_id: profileId,
        status: 'CONFIRMED',
        buy_groups: {
          status: 'READY_FOR_PICKUP',
        },
      },
      include: {
        buy_groups: {
          include: {
            productos: true,
            nodos: true,
          },
        },
      },
    });

    if (activeOrders.length === 0) {
      throw new BadRequestException('No tenés pedidos listos para retirar.');
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = this.hashOtp(profileId, otp);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    try {
      await this.prisma.profiles.update({
        where: { id: profileId },
        data: {
          withdrawal_otp: otpHash,
          withdrawal_otp_exp: expiresAt,
        },
        select: { id: true },
      });
    } catch (error: any) {
      if (error?.code === 'P2000') {
        throw new InternalServerErrorException(
          'La columna profiles.withdrawal_otp requiere migración a VARCHAR(64) (ver supabase/migrations/20261218000000_security_rls_indexes_hardening.sql).',
        );
      }
      throw error;
    }

    this.failedOtpAttempts.delete(profileId);

    return {
      otp,
      expiresAt: expiresAt.toISOString(),
      orders: activeOrders.map((o) => ({
        id: o.id,
        productName: o.buy_groups.productos.name,
        quantity: o.quantity,
        nodeName: o.buy_groups.nodos.name,
        nodeId: o.buy_groups.node_id,
      })),
    };
  }

  async getClientPendingOrders(profileId: string, nodeId?: string): Promise<any[]> {
    const orders = await this.prisma.group_orders.findMany({
      where: {
        profile_id: profileId,
        status: 'CONFIRMED',
        buy_groups: {
          ...(nodeId ? { node_id: nodeId } : {}),
          status: 'READY_FOR_PICKUP',
        },
      },
      include: {
        buy_groups: {
          include: {
            productos: true,
            nodos: true,
          },
        },
      },
    });

    return orders.map((o) => ({
      id: o.id,
      productName: o.buy_groups.productos.name,
      quantity: o.quantity,
      unitPrice: Number(o.unit_price),
      status: o.status,
      nodeId: o.buy_groups.node_id,
      nodeName: o.buy_groups.nodos?.name,
    }));
  }

  async getReadyOrdersForNode(nodeId?: string): Promise<any[]> {
    const orders = await this.prisma.group_orders.findMany({
      where: {
        status: 'CONFIRMED',
        buy_groups: {
          ...(nodeId ? { node_id: nodeId } : {}),
          status: 'READY_FOR_PICKUP',
        },
      },
      include: {
        profiles: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
          },
        },
        buy_groups: {
          include: {
            productos: true,
            nodos: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    const grouped = new Map<string, any>();
    for (const order of orders) {
      if (!order.profiles) continue;
      const existing = grouped.get(order.profile_id);
      const item = {
        id: order.id,
        productName: order.buy_groups.productos.name,
        quantity: order.quantity,
        unitPrice: Number(order.unit_price),
        status: order.status,
        nodeId: order.buy_groups.node_id,
        nodeName: order.buy_groups.nodos?.name,
      };
      if (existing) {
        existing.orders.push(item);
      } else {
        grouped.set(order.profile_id, {
          profileId: order.profiles.id,
          fullName: `${order.profiles.first_name || ''} ${order.profiles.last_name || ''}`.trim() || 'Vecino',
          email: order.profiles.email,
          orders: [item],
        });
      }
    }

    return Array.from(grouped.values());
  }

  async confirmDelivery(
    profileId: string,
    otp: string,
    orderIds: string[],
    nodeManagerProfileId: string,
    callerRole: string = 'NODO',
  ): Promise<any> {
    if (!orderIds || orderIds.length === 0) {
      throw new BadRequestException('Debés seleccionar al menos una orden para entregar.');
    }

    const client = await this.prisma.profiles.findUnique({
      where: { id: profileId },
      select: {
        id: true,
        email: true,
        withdrawal_otp: true,
        withdrawal_otp_exp: true,
      },
    });

    if (!client) {
      throw new NotFoundException('Cliente no encontrado.');
    }

    if (!client.withdrawal_otp || !client.withdrawal_otp_exp) {
      throw new UnauthorizedException('No hay un código PIN activo. Solicitá uno nuevo.');
    }

    if (new Date() > new Date(client.withdrawal_otp_exp)) {
      await this.prisma.profiles.update({
        where: { id: profileId },
        data: { withdrawal_otp: null, withdrawal_otp_exp: null },
        select: { id: true },
      });
      this.failedOtpAttempts.delete(profileId);
      throw new UnauthorizedException('Código PIN expirado.');
    }

    if (!this.verifyOtpHash(profileId, otp, client.withdrawal_otp)) {
      const attempts = (this.failedOtpAttempts.get(profileId) ?? 0) + 1;
      if (attempts >= MAX_OTP_ATTEMPTS) {
        await this.prisma.profiles.update({
          where: { id: profileId },
          data: { withdrawal_otp: null, withdrawal_otp_exp: null },
          select: { id: true },
        });
        this.failedOtpAttempts.delete(profileId);
        throw new BadRequestException(
          'Demasiados intentos fallidos. Solicitá un nuevo PIN de retiro.',
        );
      }
      this.failedOtpAttempts.set(profileId, attempts);
      throw new UnauthorizedException('Código PIN inválido.');
    }

    let coordinatorNodeId: string | undefined;
    if (callerRole === 'NODO') {
      const resolvedNodeId = await this.getCoordinatorNodeId(nodeManagerProfileId);
      if (!resolvedNodeId) {
        throw new ForbiddenException(
          'El Coordinador de Nodo no posee un nodo asignado en su perfil.',
        );
      }
      coordinatorNodeId = resolvedNodeId;
    }

    const uniqueOrderIds = [...new Set(orderIds)];

    const affectedOrders = await this.prisma.$transaction(async (tx) => {
      const validOrders = await tx.group_orders.findMany({
        where: {
          id: { in: uniqueOrderIds },
          profile_id: profileId,
          status: 'CONFIRMED',
          buy_groups: {
            status: 'READY_FOR_PICKUP',
            ...(coordinatorNodeId ? { node_id: coordinatorNodeId } : {}),
          },
        },
        include: {
          buy_groups: {
            include: {
              productos: true,
            },
          },
        },
      });

      if (validOrders.length !== uniqueOrderIds.length) {
        throw new ForbiddenException(
          'Una o más órdenes no son válidas, no pertenecen al cliente o nodo, o no están listas para retiro.',
        );
      }

      const consumedOtp = await tx.profiles.updateMany({
        where: {
          id: profileId,
          withdrawal_otp: client.withdrawal_otp,
        },
        data: {
          withdrawal_otp: null,
          withdrawal_otp_exp: null,
        },
      });

      if (consumedOtp.count !== 1) {
        throw new UnauthorizedException('El código PIN ya fue utilizado o expiró.');
      }

      const updatedOrders = await tx.group_orders.updateMany({
        where: {
          id: { in: uniqueOrderIds },
          profile_id: profileId,
          status: 'CONFIRMED',
        },
        data: { status: 'FINALIZED' },
      });

      if (updatedOrders.count !== uniqueOrderIds.length) {
        throw new BadRequestException(
          'Una o más órdenes ya fueron entregadas o modificadas simultáneamente.',
        );
      }

      const uniqueGroupIds = [...new Set(validOrders.map((o) => o.group_id))];
      for (const groupId of uniqueGroupIds) {
        const activeOrders = await tx.group_orders.findMany({
          where: {
            group_id: groupId,
            status: { not: 'CANCELLED' },
          },
          select: { status: true },
        });

        const allFinalized =
          activeOrders.length > 0 && activeOrders.every((o) => o.status === 'FINALIZED');

        if (allFinalized) {
          await tx.buy_groups.update({
            where: { id: groupId },
            data: {
              status: 'FINALIZED',
              closed_at: new Date(),
            },
          });
        }
      }

      return validOrders;
    });

    this.failedOtpAttempts.delete(profileId);

    const uniqueProducts = [
      ...new Set(affectedOrders.map((o) => o.buy_groups?.productos?.name).filter(Boolean)),
    ];
    for (const productName of uniqueProducts) {
      if (client.email) {
        this.eventEmitter.emit('buyGroup.retrieved', {
          email: client.email,
          groupName: productName,
        });
      }
    }

    return { success: true, message: 'Entrega confirmada exitosamente.' };
  }
}
