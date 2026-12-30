import {
  IsUUID,
  IsInt,
  Min,
  IsString,
  IsEmail,
  IsOptional,
  IsIn,
  Matches,
  MaxLength,
} from 'class-validator';

export class JoinGroupDto {
  @IsUUID('4', { message: 'El ID del producto debe ser un UUID válido.' })
  productId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad mínima es 1 unidad.' })
  quantity: number;

  @IsUUID('4', { message: 'El ID del nodo debe ser un UUID válido.' })
  nodeId: string;

  @IsString({ message: 'El token de pago debe ser una cadena.' })
  paymentToken: string;

  @IsString({ message: 'El ID del método de pago debe ser una cadena.' })
  paymentMethodId: string;

  @IsOptional()
  @IsIn(['credit_card', 'debit_card'], {
    message: 'El tipo de método de pago debe ser credit_card o debit_card.',
  })
  paymentTypeId?: 'credit_card' | 'debit_card';

  @IsEmail(
    {},
    { message: 'El email del pagador debe ser un correo electrónico válido.' },
  )
  cardholderEmail: string;

  @IsOptional()
  @IsUUID('4', {
    message: 'El ID de la tarjeta guardada debe ser un UUID válido.',
  })
  savedCardId?: string;

  @IsOptional()
  @IsString({ message: 'El ID de sesión del dispositivo debe ser una cadena.' })
  @MaxLength(1024, {
    message: 'El ID de sesión del dispositivo es demasiado largo.',
  })
  @Matches(/^[\x21-\x7e]+$/, {
    message: 'El ID de sesión del dispositivo tiene un formato inválido.',
  })
  deviceId?: string;
}
