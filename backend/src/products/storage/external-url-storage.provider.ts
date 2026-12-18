import { BadRequestException, Injectable } from '@nestjs/common';
import { StorageProvider } from './storage-provider.interface';

@Injectable()
export class ExternalUrlStorageProvider implements StorageProvider {
  readonly driverName = 'external-url';

  validateOrResolveImageUrl(rawUrl?: string | null): string | null {
    if (rawUrl === undefined || rawUrl === null) {
      return null;
    }

    const trimmed = String(rawUrl).trim();
    if (!trimmed) {
      return null;
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException('La URL de imagen no tiene un formato válido.');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException('La URL de imagen debe utilizar protocolo HTTP o HTTPS.');
    }

    return parsed.toString();
  }
}
