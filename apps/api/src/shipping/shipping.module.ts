import { Module } from '@nestjs/common';
import { StorefrontShippingController } from './shipping.controller';
import { ShippingService } from './shipping.service';

@Module({
  controllers: [StorefrontShippingController],
  providers: [ShippingService],
  exports: [ShippingService],
})
export class ShippingModule {}
