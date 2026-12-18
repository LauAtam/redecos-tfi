import { IsNotEmpty, IsString, IsArray, ArrayNotEmpty, Matches } from 'class-validator';

export class ConfirmDeliveryDto {
  @IsString()
  @IsNotEmpty()
  profileId: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{6}$/, { message: 'El código PIN debe tener exactamente 6 dígitos numéricos.' })
  otp: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  orderIds: string[];
}
