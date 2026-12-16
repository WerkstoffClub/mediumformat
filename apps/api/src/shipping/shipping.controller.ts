import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ShippingQuoteDto } from './dto/shipping-quote.dto';
import { ShippingService } from './shipping.service';

/** Public: courier prices for the cart at checkout. */
@Controller('storefront/shipping')
export class StorefrontShippingController {
  constructor(private svc: ShippingService) {}

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('quotes')
  async quotes(@Body() body: ShippingQuoteDto) {
    return { options: await this.svc.quote(body.postalCode, body.lines) };
  }
}
