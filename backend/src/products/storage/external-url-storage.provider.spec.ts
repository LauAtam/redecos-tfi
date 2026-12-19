import { BadRequestException } from '@nestjs/common';
import { ExternalUrlStorageProvider } from './external-url-storage.provider';

describe('ExternalUrlStorageProvider', () => {
  let provider: ExternalUrlStorageProvider;

  beforeEach(() => {
    provider = new ExternalUrlStorageProvider();
  });

  it('exposes external-url driver name', () => {
    expect(provider.driverName).toBe('external-url');
  });

  it('returns null for null, undefined, or blank strings', () => {
    expect(provider.validateOrResolveImageUrl(undefined)).toBeNull();
    expect(provider.validateOrResolveImageUrl(null)).toBeNull();
    expect(provider.validateOrResolveImageUrl('   ')).toBeNull();
  });

  it('returns normalized URL for valid http and https links', () => {
    expect(provider.validateOrResolveImageUrl(' https://cdn.example.com/a.png ')).toBe(
      'https://cdn.example.com/a.png',
    );
    expect(provider.validateOrResolveImageUrl('http://localhost:8080/img.jpg')).toBe(
      'http://localhost:8080/img.jpg',
    );
  });

  it('rejects malformed URLs and non-http protocols', () => {
    expect(() => provider.validateOrResolveImageUrl('not-a-valid-url')).toThrow(
      BadRequestException,
    );
    expect(() => provider.validateOrResolveImageUrl('ftp://cdn.example.com/a.png')).toThrow(
      BadRequestException,
    );
    expect(() => provider.validateOrResolveImageUrl('javascript:alert(1)')).toThrow(
      BadRequestException,
    );
  });
});
