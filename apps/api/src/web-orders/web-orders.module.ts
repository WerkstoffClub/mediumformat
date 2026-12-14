import { Module } from '@nestjs/common';
import { XenditClient } from '../pos/xendit.client';
import { StorefrontOrdersController, WebOrdersController } from './web-orders.controller';
import { WebOrdersService } from './web-orders.service';

@Module({
  controllers: [StorefrontOrdersController, WebOrdersController],
  providers: [WebOrdersService, XenditClient],
  exports: [WebOrdersService],
})
export class WebOrdersModule {}
