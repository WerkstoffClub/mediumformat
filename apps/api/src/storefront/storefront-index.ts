import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';

export const FALLBACK_INDEX =
  '<!doctype html><html><head><meta charset="UTF-8"><title>Medium Format</title></head><body><div id="root"></div></body></html>';

/** Serves the built storefront index.html, reloading when the file changes on disk. */
@Injectable()
export class StorefrontIndex {
  private readonly log = new Logger(StorefrontIndex.name);
  private cached: { mtimeMs: number; size: number; html: string } | null = null;
  private warnedMissing = false;

  read(): string {
    const file = process.env.STOREFRONT_INDEX_PATH ?? '/srv/index.html';
    try {
      const { mtimeMs, size } = fs.statSync(file);
      if (!this.cached || this.cached.mtimeMs !== mtimeMs || this.cached.size !== size) {
        this.cached = { mtimeMs, size, html: fs.readFileSync(file, 'utf8') };
      }
      return this.cached.html;
    } catch {
      if (!this.warnedMissing) {
        this.warnedMissing = true;
        this.log.warn(`${file} unreadable: serving the fallback shell (mount the built storefront at /srv)`);
      }
      return FALLBACK_INDEX;
    }
  }
}
