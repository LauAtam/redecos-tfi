import { Injectable, inject } from '@angular/core';
import { Producto, Categoria, AppError } from '../models/auth.models';
import { AuthService } from './auth.service';
import { apiFetch } from '../utils/api-client.util';

@Injectable({
  providedIn: 'root',
})
export class ProductService {
  private authService = inject(AuthService);

  async getProductos(filters?: {
    search?: string;
    categoryId?: string;
    page?: number;
    limit?: number;
    onlyWithStock?: boolean;
  }): Promise<{ data: Producto[] | null; error: AppError | null }> {
    const queryParams = new URLSearchParams();
    if (filters?.search) queryParams.append('search', filters.search);
    if (filters?.categoryId) queryParams.append('categoryId', filters.categoryId);
    if (filters?.page) queryParams.append('page', filters.page.toString());
    if (filters?.limit) queryParams.append('limit', filters.limit.toString());
    if (filters?.onlyWithStock !== undefined) {
      queryParams.append('onlyWithStock', String(filters.onlyWithStock));
    }

    const path = queryParams.toString() ? `/products?${queryParams.toString()}` : '/products';
    const token = await this.authService.getSessionToken();

    const { data, error } = await apiFetch<Producto[] | { items: Producto[] }>(path, {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener productos.',
    });

    if (error || !data) {
      return { data: null, error };
    }

    const productsList = Array.isArray(data) ? data : data.items || [];
    return { data: productsList, error: null };
  }

  async getCategorias(): Promise<{ data: Categoria[] | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<Categoria[]>('/products/categories', {
      method: 'GET',
      token,
      defaultErrorMessage: 'Error al obtener categorías.',
    });
  }

  async createProducto(producto: Producto): Promise<{ data: Producto | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<Producto>('/products', {
      method: 'POST',
      token,
      body: producto,
      defaultErrorMessage: 'Error al crear el producto.',
    });
  }

  async updateProducto(
    id: string,
    producto: Partial<Producto>,
  ): Promise<{ data: Producto | null; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    return await apiFetch<Producto>(`/products/${id}`, {
      method: 'PATCH',
      token,
      body: producto,
      defaultErrorMessage: 'Error al editar el producto.',
    });
  }

  async deleteProducto(id: string): Promise<{ success: boolean; error: AppError | null }> {
    const token = await this.authService.getSessionToken();
    const { error } = await apiFetch(`/products/${id}`, {
      method: 'DELETE',
      token,
      defaultErrorMessage: 'Error al eliminar el producto.',
    });
    return { success: !error, error };
  }

  async importCatalog(
    file: File,
  ): Promise<{ data: { importedCount: number; categoriesCreated: number } | null; error: AppError | null }> {
    const formData = new FormData();
    formData.append('file', file);
    const token = await this.authService.getSessionToken();

    return await apiFetch<{ importedCount: number; categoriesCreated: number }>('/products/import', {
      method: 'POST',
      token,
      body: formData,
      timeoutMs: 30000,
      defaultErrorMessage: 'Error al importar catálogo.',
    });
  }
}
