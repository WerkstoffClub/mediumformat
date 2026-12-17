import { Module } from '@nestjs/common';
import { SubscribersController } from './subscribers.controller';
import { SubscribersService } from './subscribers.service';
import { CampaignsController } from './campaigns.controller';
import { CampaignsService } from './campaigns.service';
import { NewsletterPublicController } from './newsletter-public.controller';
import { NewsletterSenderService } from './newsletter-sender.service';
import { EmailClient } from './sending/email.client';
import { WhatsAppClient } from './sending/whatsapp.client';

@Module({
  controllers: [SubscribersController, CampaignsController, NewsletterPublicController],
  providers: [SubscribersService, CampaignsService, NewsletterSenderService, EmailClient, WhatsAppClient],
  exports: [SubscribersService, CampaignsService],
})
export class NewsletterModule {}
