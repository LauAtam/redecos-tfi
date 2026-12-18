export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

export interface StorageProvider {
  readonly driverName: string;
  validateOrResolveImageUrl(rawUrl?: string | null): string | null;
  uploadAsset?(key: string, buffer: Buffer, contentType: string): Promise<string>;
  deleteAsset?(keyOrUrl: string): Promise<void>;
}
