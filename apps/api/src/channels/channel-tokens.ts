import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Channel } from './channel.types';

export interface ChannelToken {
  accessToken: string;
  refreshToken: string;
  /** Milliseconds since epoch. */
  expiresAt: number;
  /** Shopee only. */
  shopId?: number;
}

const REFRESH_EARLY_MS = 5 * 60_000;
/** Outside the repo on purpose: deploys copy the source folder, ignored files included. */
const DEFAULT_FILE = path.join(os.homedir(), '.config', 'mediumformat', 'channel-tokens.json');

/**
 * Shop tokens in one private JSON file (CHANNEL_TOKENS_FILE).
 * ponytail: no lock, so run one check at a time — Shopee refresh tokens work once.
 * Move to the database with a row lock when the sync runs on a schedule.
 */
export class ChannelTokens {
  constructor(private file = process.env.CHANNEL_TOKENS_FILE || DEFAULT_FILE) {}

  private read(): Partial<Record<Channel, ChannelToken>> {
    if (!fs.existsSync(this.file)) return {};
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // The parser's own message quotes the file, tokens included.
      throw new Error(`${this.file} cannot be read: delete it and run "auth" again`);
    }
  }

  save(channel: Channel, token: ChannelToken): void {
    const all = { ...this.read(), [channel]: token };
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  /** A usable token, refreshed and saved first when it is about to expire. */
  async current(channel: Channel, refresh: (t: ChannelToken) => Promise<ChannelToken>): Promise<ChannelToken> {
    const token = this.read()[channel];
    if (!token) throw new Error(`${channel} is not connected yet: run "auth" first`);
    if (Date.now() < token.expiresAt - REFRESH_EARLY_MS) return token;
    const next = await refresh(token);
    this.save(channel, next);
    return next;
  }
}
