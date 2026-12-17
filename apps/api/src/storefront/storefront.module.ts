import { Module } from '@nestjs/common';
import { StorefrontController } from './storefront.controller';
import { StorefrontService } from './storefront.service';
import { ReleasePageController } from './release-page.controller';
import { StorefrontIndex } from './storefront-index';

@Module({
  controllers: [StorefrontController, ReleasePageController],
  providers: [StorefrontService, StorefrontIndex],
})
export class StorefrontModule {}
