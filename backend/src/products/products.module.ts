import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { ProductsRepository } from './interfaces/products-repository.interface';
import { PrismaProductsRepository } from './infrastructure/prisma-products.repository';
import { STORAGE_PROVIDER } from './storage/storage-provider.interface';
import { ExternalUrlStorageProvider } from './storage/external-url-storage.provider';
import { S3CompatibleStorageProvider } from './storage/s3-compatible-storage.provider';

@Module({
  controllers: [ProductsController],
  providers: [
    ProductsService,
    {
      provide: ProductsRepository,
      useClass: PrismaProductsRepository,
    },
    {
      provide: STORAGE_PROVIDER,
      useFactory: (configService: ConfigService) => {
        const driver = (configService.get<string>('STORAGE_DRIVER') || 'external-url').toLowerCase();
        if (driver === 's3') {
          return new S3CompatibleStorageProvider(configService);
        }
        return new ExternalUrlStorageProvider();
      },
      inject: [ConfigService],
    },
  ],
  exports: [STORAGE_PROVIDER],
})
export class ProductsModule {}
