import { environment } from '../../../environments/environment';
import { AppError } from '../models/auth.models';

export interface ApiResult<T> {
  data: T | null;
  error: AppError | null;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string;
  timeoutMs?: number;
  defaultErrorMessage?: string;
}

export async function apiFetch<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResult<T>> {
  const {
    method = 'GET',
    body,
    token,
    timeoutMs = 15000,
    defaultErrorMessage = 'Ocurrió un error al comunicarse con el servidor.',
  } = options;

  try {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    const headers: Record<string, string> = {};
    if (!isFormData) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const url = path.startsWith('http') ? path : `${environment.apiUrl}${path}`;
    const signal =
      typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : undefined;

    const response = await fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? (body as FormData)
            : JSON.stringify(body),
      signal,
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const rawMessage = errData?.message;
      const message = Array.isArray(rawMessage)
        ? rawMessage.join(', ')
        : rawMessage || defaultErrorMessage;

      return {
        data: null,
        error: {
          code: `api/${response.status}`,
          message,
          originalError: errData,
        },
      };
    }

    if (response.status === 204) {
      return { data: null, error: null };
    }

    const text = await response.text();
    if (!text) {
      return { data: null, error: null };
    }

    return {
      data: JSON.parse(text) as T,
      error: null,
    };
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      data: null,
      error: {
        code: isTimeout ? 'api/timeout' : 'api/unexpected',
        message: isTimeout
          ? 'El servidor tardó demasiado en responder. Por favor reintentá.'
          : 'Error de red al comunicarse con el servidor.',
        originalError: err,
      },
    };
  }
}
