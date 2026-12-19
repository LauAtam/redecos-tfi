import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DeleteAccountRequestDto {
  @ApiPropertyOptional({ example: 'Quiero eliminar mis datos por motivos de privacidad.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
