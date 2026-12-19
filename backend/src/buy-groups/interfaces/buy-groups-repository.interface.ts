import { JoinGroupDto } from '../dto/join-group.dto';
import { ConsolidateGroupsDto } from '../dto/consolidate-groups.dto';

export abstract class BuyGroupsRepository {
  abstract getActiveGroups(nodeId: string): Promise<any>;
  abstract joinOrCreateGroup(userId: string, dto: JoinGroupDto): Promise<any>;
  abstract getMyOrders(userId: string): Promise<any>;
  abstract findFiltered(filters: { status?: string; nodeId?: string; productId?: string }): Promise<any[]>;
  abstract getCoordinatorNodeId(userId: string): Promise<string | null>;
  abstract getGroupNodeId(groupId: string): Promise<string | null>;
  abstract updateStatus(id: string, status: string, callerRole?: string, callerId?: string): Promise<any>;
  abstract consolidateGroups(userId: string, userRole: string, dto: ConsolidateGroupsDto): Promise<any>;
}
