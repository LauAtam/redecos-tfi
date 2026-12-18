import {
  IsNotEmpty,
  IsString,
  IsNumber,
  IsOptional,
  IsInt,
  Min,
  IsUUID,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;

  @Transform(emptyToNull)
  @IsString()
  @IsOptional()
  description?: string | null;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  bulk_size: number;

  @Transform(emptyToNull)
  @IsString()
  @IsOptional()
  image_url?: string | null;

  @Transform(emptyToNull)
  @IsUUID()
  @IsOptional()
  category_id?: string | null;

  @Transform(({ value }) => {
    if (value === '' || value === null || value === undefined) return null;
    return Number(value);
  })
  @IsNumber()
  @Min(0)
  @IsOptional()
  retail_price?: number | null;

  @Transform(({ value }) => {
    if (value === '' || value === null || value === undefined) return undefined;
    return Number(value);
  })
  @IsInt()
  @Min(0)
  @IsOptional()
  stock?: number;
}
