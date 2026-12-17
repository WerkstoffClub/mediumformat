import { Controller, Get, Logger, Param, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { StorefrontService } from './storefront.service';
import { StorefrontIndex } from './storefront-index';
import { renderReleaseHead } from './release-head';

interface PageResponse {
  set(headers: Record<string, string>): PageResponse;
  status(code: number): PageResponse;
  send(body: string): unknown;
}

/** Release slugs: lowercase alnum + dashes, no length cap (the slug generator has none). Caddy's matcher must agree. */
export const RELEASE_SLUG_RE = /^[a-z0-9-]+$/;

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache',
  'X-Robots-Tag': 'noindex',
};

@Controller('public')
@SkipThrottle()
export class ReleasePageController {
  private readonly log = new Logger(ReleasePageController.name);
  private readonly origin = (process.env.PUBLIC_SITE_ORIGIN ?? 'https://mediumformat.info').replace(/\/+$/, '');

  constructor(private svc: StorefrontService, private index: StorefrontIndex) {}

  @Get('release-page/:slug')
  async page(@Param('slug') slug: string, @Res() res: PageResponse) {
    res.set(HEADERS);
    try {
      const release = RELEASE_SLUG_RE.test(slug) ? await this.svc.releaseForHead(slug) : null;
      if (!release) return res.status(404).send(this.index.read());
      return res.status(200).send(renderReleaseHead(this.index.read(), release, this.origin));
    } catch (e) {
      this.log.warn(`release-page ${slug}: ${e instanceof Error ? e.message : String(e)}`);
      return res.status(200).send(this.index.read());
    }
  }
}
