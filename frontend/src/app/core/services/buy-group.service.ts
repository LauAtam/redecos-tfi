import { Injectable, inject } from '@angular/core';
import { BuyGroup, GroupOrder, AppError } from '../models/auth.models';
import { AuthService } from './auth.service';
import { apiFetch } from '../utils/api-client.util';

@Injectable({
  providedIn: 'root',
})
export class BuyGroupService {
  private authService = inject(AuthService);

  async getActiveBuyGroups(nodeId: string): Promise<{ data: BuyGroup[] | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<BuyGroup[]>(
      `/buy-groups/active?nodeId=${encodeURIComponent(nodeId)}`,
      {
        method: 'GET',
        token,
        defaultErrorMessage: 'Error al obtener los grupos de compra activos.',
      },
    );
  }

  async joinOrCreateBuyGroup(dto: {
    productId: string;
    quantity: number;
    nodeId: string;
    paymentToken: string;
    paymentMethodId: string;
    paymentTypeId?: 'credit_card' | 'debit_card';
    cardholderEmail: string;
    savedCardId?: string;
    deviceId?: string;
  }): Promise<{ data: GroupOrder | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<GroupOrder>('/buy-groups/join', {
      method: 'POST',
      token,
      body: dto,
      timeoutMs: 30000,
      defaultErrorMessage: 'Error al unirse al grupo de compra.',
    });
  }

  async getMyOrders(): Promise<{ data: GroupOrder[] | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<GroupOrder[]>('/buy-groups/my-orders', {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener tus pedidos.',
    });
  }

  async listBuyGroups(filters?: {
    status?: string;
    nodeId?: string;
    productId?: string;
  }): Promise<{ data: BuyGroup[] | null; error: AppError | null }> {
    const queryParams = new URLSearchParams();
    if (filters?.status) queryParams.append('status', filters.status);
    if (filters?.nodeId) queryParams.append('nodeId', filters.nodeId);
    if (filters?.productId) queryParams.append('productId', filters.productId);

    const path = `/buy-groups${queryParams.toString() ? '?' + queryParams.toString() : ''}`;
    const token = await this.authService.getSessionToken();
    return await apiFetch<BuyGroup[]>(path, {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al listar los grupos de compra.',
    });
  }

  async updateBuyGroupStatus(
    id: string,
    status: string,
  ): Promise<{ data: BuyGroup | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<BuyGroup>(`/buy-groups/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      token,
      body: { status },
      defaultErrorMessage: 'Error al actualizar el estado del grupo.',
    });
  }

  async consolidateBuyGroups(dto: {
    nodeId: string;
    groupIds?: string[];
  }): Promise<{ data: any | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch('/buy-groups/consolidate', {
      method: 'POST',
      token,
      body: dto,
      defaultErrorMessage: 'Error al consolidar los grupos de compra.',
    });
  }
}
