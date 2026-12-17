import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role, STAFF_ROLES } from '@mf/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreateBackofficeOrderDto, CreateWebOrderDto, UpdateWebOrderDto, UpdateWebOrderStatusDto, WebOrderFilterDto } from './dto/create-web-order.dto';
import { WebOrdersService } from './web-orders.service';

/** Public checkout endpoint — lives under /storefront like the rest of the shop API. */
@Controller('storefront/orders')
export class StorefrontOrdersController {
  constructor(private svc: WebOrdersService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  create(@Body() body: CreateWebOrderDto) {
    return this.svc.create(body);
  }

  /** Declared before `:number` so "options" is not read as an order number. */
  @Get('options')
  options() {
    return this.svc.checkoutOptions();
  }

  /** Status page after paying: state, totals, lines and the payment link while unpaid. No personal data. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':number')
  status(@Param('number') number: string) {
    return this.svc.findPublic(number);
  }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('web-orders')
export class WebOrdersController {
  constructor(private svc: WebOrdersService) {}

  @Roles(...STAFF_ROLES)
  @Get()
  list(@Query() f: WebOrderFilterDto) {
    return this.svc.findAll(f);
  }

  /** Back-office "New order". */
  @Roles(...STAFF_ROLES)
  @Post()
  create(@Body() body: CreateBackofficeOrderDto) {
    return this.svc.createBackoffice(body);
  }

  /** Admin: correct contact, address, date, prices, discount or delivery fee. */
  @Roles(Role.ADMIN)
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateWebOrderDto) {
    return this.svc.update(id, body);
  }

  @Roles(...STAFF_ROLES)
  @Patch(':id/status')
  setStatus(@Param('id') id: string, @Body() body: UpdateWebOrderStatusDto) {
    return this.svc.setStatus(id, body.status);
  }
}
