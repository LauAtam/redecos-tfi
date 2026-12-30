import { Module } from '@nestjs/common';
import { BuyGroupsModule } from '../buy-groups/buy-groups.module';
import { MercadoPagoWebhooksController } from './mercadopago-webhooks.controller';
import { MercadoPagoWebhooksService } from './mercadopago-webhooks.service';

@Module({
  imports: [BuyGroupsModule],
  controllers: [MercadoPagoWebhooksController],
  providers: [MercadoPagoWebhooksService],
})
export class MercadoPagoWebhooksModule {}
