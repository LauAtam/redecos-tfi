import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { ProductsRepository } from './interfaces/products-repository.interface';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { STORAGE_PROVIDER } from './storage/storage-provider.interface';
import type { StorageProvider } from './storage/storage-provider.interface';
import { ExternalUrlStorageProvider } from './storage/external-url-storage.provider';

@Injectable()
export class ProductsService {
  private readonly effectiveStorage: StorageProvider;

  constructor(
    private readonly productsRepository: ProductsRepository,
    @Optional()
    @Inject(STORAGE_PROVIDER)
    storageProvider?: StorageProvider,
  ) {
    this.effectiveStorage = storageProvider ?? new ExternalUrlStorageProvider();
  }

  async findAll(filters?: {
    search?: string;
    categoryId?: string;
    page?: number;
    limit?: number;
    onlyWithStock?: boolean;
  }) {
    return this.productsRepository.findAll(filters);
  }

  async findOne(id: string) {
    return this.productsRepository.findOne(id);
  }

  async create(createProductDto: CreateProductDto) {
    if (createProductDto.image_url !== undefined) {
      const normalizedUrl = this.effectiveStorage.validateOrResolveImageUrl(
        createProductDto.image_url,
      );
      return this.productsRepository.create({
        ...createProductDto,
        image_url: normalizedUrl,
      });
    }
    return this.productsRepository.create(createProductDto);
  }

  async update(id: string, updateProductDto: UpdateProductDto) {
    if (updateProductDto.image_url !== undefined) {
      const normalizedUrl = this.effectiveStorage.validateOrResolveImageUrl(
        updateProductDto.image_url,
      );
      return this.productsRepository.update(id, {
        ...updateProductDto,
        image_url: normalizedUrl,
      });
    }
    return this.productsRepository.update(id, updateProductDto);
  }

  async remove(id: string) {
    return this.productsRepository.remove(id);
  }

  async findCategories() {
    return this.productsRepository.findCategories();
  }

  async importFromCsv(fileBuffer: Buffer) {
    const csvContent = fileBuffer.toString('utf-8').replace(/^\uFEFF/, '');
    const products = this.parseCsv(csvContent);
    return this.productsRepository.bulkUpsert(products);
  }

  private parseCsv(csvText: string): any[] {
    const lines: string[][] = [];
    let row: string[] = [];
    let inQuotes = false;
    let currentValue = '';

    for (let i = 0; i < csvText.length; i++) {
      const char = csvText[i];
      const nextChar = csvText[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          currentValue += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        row.push(currentValue);
        currentValue = '';
      } else if ((char === '\r' || char === '\n') && !inQuotes) {
        if (char === '\r' && nextChar === '\n') {
          i++;
        }
        row.push(currentValue);
        lines.push(row);
        row = [];
        currentValue = '';
      } else {
        currentValue += char;
      }
    }
    if (row.length > 0 || currentValue) {
      row.push(currentValue);
      lines.push(row);
    }

    if (lines.length === 0) {
      throw new BadRequestException('El archivo CSV está vacío.');
    }

    const headers = lines[0].map((h) => h.trim());

    const categoryIdx = headers.indexOf('Categoria');
    const nameIdx = headers.indexOf('Nombre_Producto');
    const descIdx = headers.indexOf('Descripcion');
    const priceIdx = headers.indexOf('Precio_Mayorista');
    const bulkIdx = headers.indexOf('Tamano_Bulto');
    const imgIdx = headers.indexOf('URL_Imagen');
    const retailIdx = headers.indexOf('Precio_Minorista');
    const stockIdx = headers.indexOf('Stock');

    if (nameIdx === -1 || priceIdx === -1 || bulkIdx === -1) {
      throw new BadRequestException(
        'El CSV debe incluir las columnas obligatorias: Nombre_Producto, Precio_Mayorista y Tamano_Bulto.',
      );
    }

    const result: any[] = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.length <= 1 && !line[0]?.trim()) continue;

      const name = (line[nameIdx] || '').trim();
      if (!name) continue;

      const rowNumber = i + 1;
      const category = (categoryIdx !== -1 ? line[categoryIdx] : '')?.trim() || 'General';
      const description = descIdx !== -1 && line[descIdx]?.trim() ? line[descIdx].trim() : null;
      const priceRaw = (line[priceIdx] || '').trim();
      const bulkRaw = (line[bulkIdx] || '').trim();
      const rawImageUrl = imgIdx !== -1 && line[imgIdx]?.trim() ? line[imgIdx].trim() : null;
      const retailRaw = retailIdx !== -1 ? line[retailIdx]?.trim() : '';
      const stockRaw = stockIdx !== -1 && line[stockIdx]?.trim() ? line[stockIdx].trim() : '0';

      const price = Number(priceRaw);
      if (!priceRaw || !Number.isFinite(price) || price < 0) {
        throw new BadRequestException(
          `Fila ${rowNumber} (${name}): Precio_Mayorista inválido ("${priceRaw}").`,
        );
      }

      const bulk_size = Number(bulkRaw);
      if (!bulkRaw || !Number.isInteger(bulk_size) || bulk_size < 1) {
        throw new BadRequestException(
          `Fila ${rowNumber} (${name}): Tamano_Bulto debe ser un entero >= 1 ("${bulkRaw}").`,
        );
      }

      let retail_price: number | null = null;
      if (retailRaw) {
        retail_price = Number(retailRaw);
        if (!Number.isFinite(retail_price) || retail_price < 0) {
          throw new BadRequestException(
            `Fila ${rowNumber} (${name}): Precio_Minorista inválido ("${retailRaw}").`,
          );
        }
      }

      const stock = Number(stockRaw);
      if (!Number.isInteger(stock) || stock < 0) {
        throw new BadRequestException(
          `Fila ${rowNumber} (${name}): Stock debe ser un entero >= 0 ("${stockRaw}").`,
        );
      }

      const validatedImageUrl = this.effectiveStorage.validateOrResolveImageUrl(rawImageUrl);

      result.push({
        category,
        name,
        description,
        price,
        bulk_size,
        image_url: validatedImageUrl,
        retail_price,
        stock,
      });
    }

    if (result.length === 0) {
      throw new BadRequestException('El archivo CSV no contiene productos válidos para importar.');
    }

    return result;
  }
}
