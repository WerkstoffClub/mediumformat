import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { PurchaseOrdersService } from './purchase-orders.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role, STAFF_ROLES } from '@mf/shared';
import { CreatePoDto } from './dto/create-po.dto';
import { UpdatePoDto } from './dto/update-po.dto';
import { ReceiveLinesDto } from './dto/receive-lines.dto';
import { PoFilterDto } from './dto/po-filter.dto';
import { PurchasingTrendsService } from './trends/purchasing-trends.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(
    private svc: PurchaseOrdersService,
    private trends: PurchasingTrendsService,
  ) {}

  @Roles(...STAFF_ROLES)
  @Get()
  list(@Query() filter: PoFilterDto) {
    return this.svc.findAll(filter);
  }

  @Roles(...STAFF_ROLES)
  @Get('summary')
  summary() {
    return this.svc.summary();
  }

  /** What's trending in Indonesia (doubledeer chart + Google Trends) against our stock. */
  @Roles(...STAFF_ROLES)
  @Get('trends')
  getTrends() {
    return this.trends.getTrends();
  }

  /** AI-drafted PO lines from the trends; the buyer reviews them and adds unit costs. */
  @Roles(Role.ADMIN, Role.MANAGER)
  @Post('trends/suggest')
  @HttpCode(HttpStatus.OK)
  suggestFromTrends() {
    return this.trends.suggest();
  }

  @Roles(...STAFF_ROLES)
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.svc.findOne(id);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post()
  create(@Body() body: CreatePoDto) {
    return this.svc.create(body);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdatePoDto) {
    return this.svc.update(id, body);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.svc.remove(id);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  receive(@Param('id') id: string, @Body() body: ReceiveLinesDto) {
    return this.svc.receive(id, body);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string) {
    return this.svc.cancel(id);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post('sync-from-dealpos')
  @HttpCode(HttpStatus.OK)
  sync() {
    return this.svc.syncFromDealpos();
  }
}
