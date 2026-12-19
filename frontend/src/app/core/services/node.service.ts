import { Injectable, inject } from '@angular/core';
import { Nodo, AppError } from '../models/auth.models';
import { AuthService } from './auth.service';
import { apiFetch } from '../utils/api-client.util';

@Injectable({
  providedIn: 'root',
})
export class NodeService {
  private authService = inject(AuthService);

  async getNodos(): Promise<{ data: Nodo[] | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<Nodo[]>('/nodes', {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener nodos.',
    });
  }

  async createNodo(nodo: Nodo): Promise<{ data: Nodo | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<Nodo>('/nodes', {
      method: 'POST',
      token,
      body: nodo,
      defaultErrorMessage: 'Error al crear el nodo.',
    });
  }

  async updateNodo(id: string, nodo: Partial<Nodo>): Promise<{ data: Nodo | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<Nodo>(`/nodes/${id}`, {
      method: 'PATCH',
      token,
      body: nodo,
      defaultErrorMessage: 'Error al actualizar el nodo.',
    });
  }

  async deleteNodo(id: string): Promise<{ success: boolean; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    const { error } = await apiFetch(`/nodes/${id}`, {
      method: 'DELETE',
      token,
      defaultErrorMessage: 'Error al eliminar el nodo.',
    });
    return { success: !error, error };
  }

  async generateWithdrawalOtp(): Promise<{ data: any | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch('/nodes/generate-withdrawal-otp', {
      method: 'POST',
      token,
      defaultErrorMessage: 'Error al generar código de retiro.',
    });
  }

  async getClientPendingOrders(
    profileId: string,
    nodeId?: string,
  ): Promise<{ data: any[] | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    const query = nodeId ? `?nodeId=${encodeURIComponent(nodeId)}` : '';
    return await apiFetch<any[]>(`/nodes/client-orders/${encodeURIComponent(profileId)}${query}`, {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener pedidos del cliente.',
    });
  }

  async getReadyOrders(nodeId?: string): Promise<{ data: any[] | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    const query = nodeId ? `?nodeId=${encodeURIComponent(nodeId)}` : '';
    return await apiFetch<any[]>(`/nodes/ready-orders${query}`, {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener los pedidos listos para retirar.',
    });
  }

  async confirmDelivery(dto: {
    profileId: string;
    otp: string;
    orderIds: string[];
  }): Promise<{ data: any | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch('/nodes/confirm-delivery', {
      method: 'POST',
      token,
      body: dto,
      defaultErrorMessage: 'Error al confirmar entrega.',
    });
  }
}
