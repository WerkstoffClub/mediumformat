import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CampaignsService } from './campaigns.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role, STAFF_ROLES } from '@mf/shared';
import { AudienceQueryDto, CreateCampaignDto, TestSendDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { CampaignFilterDto } from './dto/filter.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('newsletter/campaigns')
export class CampaignsController {
  constructor(private svc: CampaignsService) {}

  @Roles(...STAFF_ROLES)
  @Get()
  list(@Query() f: CampaignFilterDto) {
    return this.svc.findAll(f);
  }

  /** Which delivery channels are configured on this server. */
  @Roles(...STAFF_ROLES)
  @Get('channels')
  channels() {
    return this.svc.channels();
  }

  @Roles(...STAFF_ROLES)
  @Get('audience')
  audience(@Query() q: AudienceQueryDto) {
    const tags = (q.tags ?? '').split(',').map(t => t.trim()).filter(Boolean);
    return this.svc.audience(q.channel ?? 'EMAIL', tags);
  }

  @Roles(...STAFF_ROLES)
  @Get(':id/deliveries')
  deliveries(@Param('id') id: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.svc.deliveries(id, Number(page) || 1, Number(limit) || 50);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post(':id/send')
  send(@Param('id') id: string) {
    return this.svc.sendNow(id);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post(':id/cancel')
  cancel(@Param('id') id: string) {
    return this.svc.cancel(id);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post(':id/test')
  test(@Param('id') id: string, @Body() body: TestSendDto, @CurrentUser() user?: { name?: string }) {
    return this.svc.testSend(id, body.to, user?.name);
  }

  @Roles(...STAFF_ROLES)
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.svc.findOne(id);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post()
  create(@Body() body: CreateCampaignDto) {
    return this.svc.create(body);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateCampaignDto) {
    return this.svc.update(id, body);
  }

  @Roles(Role.ADMIN, Role.MANAGER)
  @Post(':id/duplicate')
  duplicate(@Param('id') id: string) {
    return this.svc.duplicate(id);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.svc.remove(id);
  }
}
