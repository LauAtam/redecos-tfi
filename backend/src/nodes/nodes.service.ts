import { Injectable } from '@nestjs/common';
import { NodesRepository } from './interfaces/nodes-repository.interface';
import { CreateNodeDto } from './dto/create-node.dto';
import { UpdateNodeDto } from './dto/update-node.dto';

@Injectable()
export class NodesService {
  constructor(private readonly nodesRepository: NodesRepository) {}

  async findAll() {
    return this.nodesRepository.findAll();
  }

  async findOne(id: string) {
    return this.nodesRepository.findOne(id);
  }

  async create(createNodeDto: CreateNodeDto) {
    return this.nodesRepository.create(createNodeDto);
  }

  async update(id: string, updateNodeDto: UpdateNodeDto) {
    return this.nodesRepository.update(id, updateNodeDto);
  }

  async remove(id: string) {
    return this.nodesRepository.remove(id);
  }

  async getDashboardStats(id: string) {
    return this.nodesRepository.getDashboardStats(id);
  }

  async getCoordinatorNodeId(profileId: string): Promise<string | null> {
    return this.nodesRepository.getCoordinatorNodeId(profileId);
  }

  async generateWithdrawalOtp(profileId: string) {
    return this.nodesRepository.generateWithdrawalOtp(profileId);
  }

  async getClientPendingOrders(profileId: string, nodeId?: string) {
    return this.nodesRepository.getClientPendingOrders(profileId, nodeId);
  }

  async getReadyOrdersForNode(nodeId?: string) {
    return this.nodesRepository.getReadyOrdersForNode(nodeId);
  }

  async confirmDelivery(
    profileId: string,
    otp: string,
    orderIds: string[],
    nodeManagerProfileId: string,
    callerRole?: string,
  ) {
    return this.nodesRepository.confirmDelivery(
      profileId,
      otp,
      orderIds,
      nodeManagerProfileId,
      callerRole,
    );
  }
}
