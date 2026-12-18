import { Injectable, inject } from '@angular/core';
import { AppError } from '../models/auth.models';
import { AuthService } from './auth.service';
import { apiFetch } from '../utils/api-client.util';

@Injectable({
  providedIn: 'root',
})
export class StatsService {
  private authService = inject(AuthService);

  async getNodeDashboardStats(nodeId: string): Promise<{ data: any | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch(`/nodes/${encodeURIComponent(nodeId)}/dashboard-stats`, {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener estadísticas del nodo.',
    });
  }

  async getAdminDashboardStats(): Promise<{ data: any | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch('/admin/dashboard-stats', {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener estadísticas del administrador.',
    });
  }

  async getClientSavingsStats(): Promise<{ data: any | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch('/profiles/me/savings-stats', {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener estadísticas de ahorro.',
    });
  }
}
