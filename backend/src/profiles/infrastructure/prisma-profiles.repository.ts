import { Injectable, BadRequestException } from '@nestjs/common';
import { ProfilesRepository } from '../interfaces/profiles-repository.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateProfileDto } from '../dto/update-profile.dto';

export const PUBLIC_PROFILE_SELECT = {
  id: true,
  email: true,
  first_name: true,
  last_name: true,
  role: true,
  default_node_id: true,
  created_at: true,
} as const;

@Injectable()
export class PrismaProfilesRepository implements ProfilesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async updateProfile(
    userId: string,
    updateProfileDto: UpdateProfileDto,
  ): Promise<any> {
    try {
      if (updateProfileDto.default_node_id) {
        const node = await this.prisma.nodos.findUnique({
          where: { id: updateProfileDto.default_node_id },
          select: { id: true },
        });
        if (!node) {
          throw new BadRequestException('El nodo de retiro no existe.');
        }
      }

      const data: {
        first_name?: string;
        last_name?: string;
        default_node_id?: string | null;
      } = {};

      if (updateProfileDto.first_name !== undefined) {
        data.first_name = updateProfileDto.first_name;
      }
      if (updateProfileDto.last_name !== undefined) {
        data.last_name = updateProfileDto.last_name;
      }
      if (updateProfileDto.default_node_id !== undefined) {
        data.default_node_id = updateProfileDto.default_node_id;
      }

      return await this.prisma.profiles.update({
        where: { id: userId },
        data,
        select: PUBLIC_PROFILE_SELECT,
      });
    } catch (error: any) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('No se pudo actualizar el perfil de usuario.');
    }
  }

  async updateCustomerId(userId: string, customerId: string): Promise<void> {
    await this.prisma.profiles.update({
      where: { id: userId },
      data: { customer_id: customerId },
      select: { id: true },
    });
  }

  async findProfileById(userId: string): Promise<any> {
    return await this.prisma.profiles.findUnique({
      where: { id: userId },
      select: PUBLIC_PROFILE_SELECT,
    });
  }

  async findProfileInternalById(userId: string): Promise<any> {
    return await this.prisma.profiles.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        first_name: true,
        last_name: true,
        role: true,
        default_node_id: true,
        customer_id: true,
      },
    });
  }

  async canNodeAccessClientProfile(
    coordinatorNodeId: string,
    targetProfileId: string,
  ): Promise<boolean> {
    const profile = await this.prisma.profiles.findUnique({
      where: { id: targetProfileId },
      select: { default_node_id: true },
    });

    if (!profile) {
      return false;
    }

    if (profile.default_node_id === coordinatorNodeId) {
      return true;
    }

    const orderAtNode = await this.prisma.group_orders.findFirst({
      where: {
        profile_id: targetProfileId,
        buy_groups: {
          node_id: coordinatorNodeId,
        },
      },
      select: { id: true },
    });

    return !!orderAtNode;
  }

  async addCard(
    userId: string,
    card: { card_id: string; last_four: string; brand: string; expiration_mo: number; expiration_yr: number },
  ): Promise<any> {
    return await this.prisma.user_cards.create({
      data: {
        profile_id: userId,
        card_id: card.card_id,
        last_four: card.last_four,
        brand: card.brand,
        expiration_mo: card.expiration_mo,
        expiration_yr: card.expiration_yr,
      },
    });
  }

  async listCards(userId: string): Promise<any[]> {
    return await this.prisma.user_cards.findMany({
      where: { profile_id: userId },
      orderBy: { created_at: 'desc' },
    });
  }

  async deleteCard(userId: string, cardId: string): Promise<any> {
    return await this.prisma.user_cards.deleteMany({
      where: {
        id: cardId,
        profile_id: userId,
      },
    });
  }

  async findCardById(cardId: string): Promise<any> {
    return await this.prisma.user_cards.findFirst({
      where: { id: cardId },
    });
  }

  async requestAccountDeletion(userId: string, reason: string | null): Promise<any> {
    const existingPending = await this.prisma.account_deletion_requests.findFirst({
      where: {
        profile_id: userId,
        status: 'PENDING',
      },
    });

    if (existingPending) {
      return existingPending;
    }

    return this.prisma.account_deletion_requests.create({
      data: {
        profile_id: userId,
        reason,
        status: 'PENDING',
      },
    });
  }

  async getSavingsStats(userId: string): Promise<any> {
    const orders = await this.prisma.group_orders.findMany({
      where: {
        profile_id: userId,
      },
      include: {
        buy_groups: {
          include: {
            productos: {
              include: {
                categories: true,
              },
            },
          },
        },
      },
    });

    const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const last6Months: { name: string; year: number; month: number; savings: number }[] = [];
    const today = new Date();

    for (let i = 5; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      last6Months.push({
        name: `${monthNames[d.getMonth()]} ${d.getFullYear().toString().substring(2)}`,
        year: d.getFullYear(),
        month: d.getMonth(),
        savings: 0,
      });
    }

    let totalSavings = 0;
    const categoryExpenses: { [key: string]: number } = {};
    const statusCounts: { [key: string]: number } = {
      PENDING: 0,
      CONFIRMED: 0,
      FINALIZED: 0,
      CANCELLED: 0,
    };

    for (const order of orders) {
      const statusKey = order.status;
      if (statusCounts[statusKey] !== undefined) {
        statusCounts[statusKey]++;
      } else if (statusKey === 'PAYMENT_HELD') {
        statusCounts['PENDING']++;
      }

      if (order.status !== 'CONFIRMED' && order.status !== 'FINALIZED') {
        continue;
      }

      if (!order.buy_groups || !order.buy_groups.productos) continue;

      const retailPrice = Number(order.buy_groups.productos.retail_price || 0);
      const bulkPrice = Number(order.unit_price);
      const savingPerUnit = retailPrice > bulkPrice ? retailPrice - bulkPrice : 0;
      const savingsAmount = Number(order.quantity) * savingPerUnit;
      totalSavings += savingsAmount;

      const orderDate = new Date(order.created_at);
      const bucket = last6Months.find(
        (b) => b.year === orderDate.getFullYear() && b.month === orderDate.getMonth(),
      );
      if (bucket) {
        bucket.savings += savingsAmount;
      }

      const category = order.buy_groups.productos.categories?.name || 'Otros';
      const orderCost = Number(order.quantity) * Number(order.unit_price);
      categoryExpenses[category] = (categoryExpenses[category] || 0) + orderCost;
    }

    return {
      totalSavings,
      charts: {
        savings: {
          labels: last6Months.map((b) => b.name),
          data: last6Months.map((b) => b.savings),
        },
        categories: {
          labels: Object.keys(categoryExpenses),
          data: Object.values(categoryExpenses),
        },
        ordersStatus: {
          labels: ['Pendientes', 'Confirmadas', 'Entregadas', 'Canceladas'],
          data: [
            statusCounts.PENDING,
            statusCounts.CONFIRMED,
            statusCounts.FINALIZED,
            statusCounts.CANCELLED,
          ],
        },
      },
    };
  }
}
