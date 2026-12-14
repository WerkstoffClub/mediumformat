import { Module } from '@nestjs/common';
import { XenditClient } from '../pos/xendit.client';
import { ShippingModule } from '../shipping/shipping.module';
import { StorefrontOrdersController, WebOrdersController } from './web-orders.controller';
import { WebOrdersService } from './web-orders.service';

@Module({
  imports: [ShippingModule],
  controllers: [StorefrontOrdersController, WebOrdersController],
  providers: [WebOrdersService, XenditClient],
  exports: [WebOrdersService],
})
export class WebOrdersModule {}
