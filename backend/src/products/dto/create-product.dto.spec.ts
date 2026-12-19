import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateProductDto } from './create-product.dto';
import { UpdateProductDto } from './update-product.dto';

const getMockProductInput = (overrides: Record<string, any> = {}) => ({
  name: '  Yerba Mate  ',
  description: '  ',
  price: '2500.50',
  bulk_size: '10',
  image_url: '',
  category_id: '',
  retail_price: '',
  stock: '',
  ...overrides,
});

describe('CreateProductDto and UpdateProductDto', () => {
  it('trims name, normalizes empty optional strings to null, and leaves blank stock undefined', async () => {
    const dto = plainToInstance(CreateProductDto, getMockProductInput());
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('Yerba Mate');
    expect(dto.description).toBeNull();
    expect(dto.image_url).toBeNull();
    expect(dto.category_id).toBeNull();
    expect(dto.retail_price).toBeNull();
    expect(dto.stock).toBeUndefined();
    expect(dto.price).toBe(2500.5);
    expect(dto.bulk_size).toBe(10);
  });

  it('accepts valid UUID category_id, retail_price, and stock numbers', async () => {
    const dto = plainToInstance(
      CreateProductDto,
      getMockProductInput({
        description: 'Paquete',
        image_url: 'https://cdn.example.com/p.jpg',
        category_id: '550e8400-e29b-41d4-a716-446655440000',
        retail_price: '3200',
        stock: '15',
      }),
    );

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.retail_price).toBe(3200);
    expect(dto.stock).toBe(15);
  });

  it('handles non-string name and invalid numeric/UUID values', async () => {
    const dto = plainToInstance(
      CreateProductDto,
      getMockProductInput({
        name: 123,
        price: -5,
        bulk_size: 0,
        category_id: 'not-a-uuid',
        retail_price: -1,
        stock: -2,
      }),
    );

    const errors = await validate(dto);
    const props = errors.map((e) => e.property);
    expect(props).toEqual(
      expect.arrayContaining(['name', 'price', 'bulk_size', 'category_id', 'retail_price', 'stock']),
    );
  });

  it('allows partial updates via UpdateProductDto', async () => {
    const dto = plainToInstance(UpdateProductDto, { price: 1999 });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });
});
