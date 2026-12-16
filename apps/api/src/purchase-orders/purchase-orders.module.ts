import { Module } from '@nestjs/common';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchasingTrendsService } from './trends/purchasing-trends.service';

@Module({
  controllers: [PurchaseOrdersController],
  providers: [PurchaseOrdersService, PurchasingTrendsService],
  exports: [PurchaseOrdersService],
})
export class PurchaseOrdersModule {}
