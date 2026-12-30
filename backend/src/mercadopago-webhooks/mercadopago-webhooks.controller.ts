import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { MercadoPagoWebhooksService } from './mercadopago-webhooks.service';

type WebhookQuery = Record<string, unknown>;

@Controller('webhooks')
export class MercadoPagoWebhooksController {
  constructor(private readonly service: MercadoPagoWebhooksService) {}

  @Post('mercadopago')
  @HttpCode(HttpStatus.OK)
  async handle(
    @Query() query: WebhookQuery,
    @Headers('x-signature') signature: string | undefined,
    @Headers('x-request-id') requestId: string | undefined,
    @Body() body: unknown,
  ): Promise<{ received: true }> {
    const dataId = this.extractDataId(query);

    if (!this.service.verifySignature(dataId, requestId, signature)) {
      throw new UnauthorizedException('Invalid Mercado Pago webhook signature');
    }

    if (this.service.registerNotification(requestId as string, body)) {
      await this.service.reconcileOrder(dataId as string);
    }

    return { received: true };
  }

  private extractDataId(query: WebhookQuery): string | undefined {
    const direct = query['data.id'];
    if (typeof direct === 'string') {
      return direct;
    }

    const nested = query['data'];
    if (
      nested &&
      typeof nested === 'object' &&
      'id' in nested &&
      typeof nested.id === 'string'
    ) {
      return nested.id;
    }

    return undefined;
  }
}
