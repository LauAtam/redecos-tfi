import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StorageProvider } from './storage-provider.interface';

/**
 * Portable S3-compatible adapter (Cloudflare R2, MinIO, AWS S3, Backblaze B2).
 * Allows replacing external image URLs with owned object storage via STORAGE_DRIVER=s3
 * without coupling to vendor-specific Storage SDKs.
 */
@Injectable()
export class S3CompatibleStorageProvider implements StorageProvider {
  readonly driverName = 's3-compatible';
  private readonly publicBaseUrl: string;
  private readonly endpoint: string;
  private readonly bucket: string;

  constructor(private readonly configService: ConfigService) {
    this.publicBaseUrl = (this.configService.get<string>('STORAGE_PUBLIC_BASE_URL') || '')
      .trim()
      .replace(/\/+$/, '');
    this.endpoint = (this.configService.get<string>('S3_ENDPOINT') || '').trim();
    this.bucket = (this.configService.get<string>('S3_BUCKET') || '').trim();
  }

  validateOrResolveImageUrl(rawUrl?: string | null): string | null {
    if (rawUrl === undefined || rawUrl === null) {
      return null;
    }

    const trimmed = String(rawUrl).trim();
    if (!trimmed) {
      return null;
    }

    if (!trimmed.includes('://') && this.publicBaseUrl) {
      const normalizedKey = trimmed.replace(/^\/+/, '');
      return `${this.publicBaseUrl}/${normalizedKey}`;
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException('La URL o clave de objeto de imagen no es válida.');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException('La URL de imagen debe utilizar protocolo HTTP o HTTPS.');
    }

    return parsed.toString();
  }

  async uploadAsset(_key: string, _buffer: Buffer, _contentType: string): Promise<string> {
    if (!this.endpoint || !this.bucket || !this.publicBaseUrl) {
      throw new InternalServerErrorException(
        'Almacenamiento S3 compatible incompleto: configurá S3_ENDPOINT, S3_BUCKET y STORAGE_PUBLIC_BASE_URL.',
      );
    }
    throw new InternalServerErrorException(
      'Carga directa de binarios S3 pendiente de instalar cliente @aws-sdk/client-s3.',
    );
  }
}
