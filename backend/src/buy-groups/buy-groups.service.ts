import { Injectable } from '@nestjs/common';
import { BuyGroupsRepository } from './interfaces/buy-groups-repository.interface';
import { JoinGroupDto } from './dto/join-group.dto';
import { ConsolidateGroupsDto } from './dto/consolidate-groups.dto';

@Injectable()
export class BuyGroupsService {
  constructor(private readonly buyGroupsRepository: BuyGroupsRepository) {}

  async getActiveGroups(nodeId: string) {
    return await this.buyGroupsRepository.getActiveGroups(nodeId);
  }

  async joinOrCreateGroup(userId: string, dto: JoinGroupDto) {
    return await this.buyGroupsRepository.joinOrCreateGroup(userId, dto);
  }

  async getMyOrders(userId: string) {
    return await this.buyGroupsRepository.getMyOrders(userId);
  }

  async findFiltered(filters: { status?: string; nodeId?: string; productId?: string }) {
    return await this.buyGroupsRepository.findFiltered(filters);
  }

  async getCoordinatorNodeId(userId: string): Promise<string | null> {
    return await this.buyGroupsRepository.getCoordinatorNodeId(userId);
  }

  async getGroupNodeId(groupId: string): Promise<string | null> {
    return await this.buyGroupsRepository.getGroupNodeId(groupId);
  }

  async updateStatus(id: string, status: string, callerRole?: string, callerId?: string) {
    return await this.buyGroupsRepository.updateStatus(id, status, callerRole, callerId);
  }

  async consolidateGroups(userId: string, userRole: string, dto: ConsolidateGroupsDto) {
    return await this.buyGroupsRepository.consolidateGroups(userId, userRole, dto);
  }
}
