import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3CompatibleStorageProvider } from './s3-compatible-storage.provider';

const getMockConfig = (values: Record<string, string | undefined> = {}) =>
  ({
    get: jest.fn((key: string) => values[key]),
  }) as unknown as ConfigService;

describe('S3CompatibleStorageProvider', () => {
  it('exposes s3-compatible driver name', () => {
    const provider = new S3CompatibleStorageProvider(getMockConfig());
    expect(provider.driverName).toBe('s3-compatible');
  });

  describe('validateOrResolveImageUrl', () => {
    it('returns null for null, undefined, or whitespace', () => {
      const provider = new S3CompatibleStorageProvider(getMockConfig());
      expect(provider.validateOrResolveImageUrl(undefined)).toBeNull();
      expect(provider.validateOrResolveImageUrl(null)).toBeNull();
      expect(provider.validateOrResolveImageUrl('  ')).toBeNull();
    });

    it('resolves relative object keys against STORAGE_PUBLIC_BASE_URL', () => {
      const provider = new S3CompatibleStorageProvider(
        getMockConfig({ STORAGE_PUBLIC_BASE_URL: 'https://cdn.redeco.test///' }),
      );
      expect(provider.validateOrResolveImageUrl('/products/yerba.webp')).toBe(
        'https://cdn.redeco.test/products/yerba.webp',
      );
    });

    it('rejects relative keys when STORAGE_PUBLIC_BASE_URL is missing', () => {
      const provider = new S3CompatibleStorageProvider(getMockConfig());
      expect(() => provider.validateOrResolveImageUrl('products/yerba.webp')).toThrow(
        BadRequestException,
      );
    });

    it('accepts full http/https URLs and rejects unsupported protocols', () => {
      const provider = new S3CompatibleStorageProvider(getMockConfig());
      expect(provider.validateOrResolveImageUrl('https://bucket.example.com/item.png')).toBe(
        'https://bucket.example.com/item.png',
      );
      expect(() => provider.validateOrResolveImageUrl('file:///etc/passwd')).toThrow(
        BadRequestException,
      );
    });
  });

  describe('uploadAsset', () => {
    it('throws InternalServerErrorException when S3 config is incomplete', async () => {
      const provider = new S3CompatibleStorageProvider(
        getMockConfig({ S3_ENDPOINT: 'https://s3.example.com' }),
      );
      await expect(
        provider.uploadAsset('k.png', Buffer.from('x'), 'image/png'),
      ).rejects.toThrow(InternalServerErrorException);
    });

    it('throws pending SDK InternalServerErrorException when S3 config is complete', async () => {
      const provider = new S3CompatibleStorageProvider(
        getMockConfig({
          S3_ENDPOINT: 'https://s3.example.com',
          S3_BUCKET: 'redeco-assets',
          STORAGE_PUBLIC_BASE_URL: 'https://cdn.redeco.test',
        }),
      );
      await expect(
        provider.uploadAsset('k.png', Buffer.from('x'), 'image/png'),
      ).rejects.toThrow(/aws-sdk\/client-s3/);
    });
  });
});
