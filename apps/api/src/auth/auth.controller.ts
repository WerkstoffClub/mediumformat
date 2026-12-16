import { BadRequestException, Body, Controller, Get, Logger, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomBytes, timingSafeEqual } from 'crypto';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import { LoginDto } from './dto/login.dto';
import { backofficeBase, decodeIdToken, googleAuthUrl, googleConfig, readCookie, redirectUri, verifiedEmail } from './google';

/** The parts of Express's request/response used here (express types are not a direct dependency). */
interface Request {
  hostname: string;
  headers: { cookie?: string };
}
interface CookieOptions {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'lax';
  path?: string;
  maxAge?: number;
}
interface Response {
  redirect(url: string): void;
  cookie(name: string, value: string, options: CookieOptions): void;
  clearCookie(name: string, options: CookieOptions): void;
}

const STATE_COOKIE = 'mf_gstate';
const STATE_PATH = '/api/v1/auth/google';

@Controller('auth')
export class AuthController {
  private readonly log = new Logger('GoogleAuth');

  constructor(private auth: AuthService) {}

  /** Brute-force guard: 5 attempts/min per IP. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  login(@Body() body: LoginDto) {
    return this.auth.login(body.email, body.password);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: Express.User) {
    return user;
  }

  /** Step 1: send the browser to Google. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('google')
  googleStart(@Req() req: Request, @Res() res: Response) {
    const cfg = googleConfig();
    const host = req.hostname.toLowerCase();
    const base = backofficeBase(host);
    if (!cfg || !cfg.hosts.includes(host)) return res.redirect(`${base}login?google=unavailable`);
    const state = randomBytes(24).toString('base64url');
    res.cookie(STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: 'lax', path: STATE_PATH, maxAge: 600_000 });
    return res.redirect(googleAuthUrl(cfg.clientId, redirectUri(host), state));
  }

  /** Step 2: Google returns here; check state, swap the code, hand the SPA a one-time code. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('google/callback')
  async googleCallback(@Req() req: Request, @Res() res: Response, @Query('code') code?: string, @Query('state') state?: string) {
    const cfg = googleConfig();
    const host = req.hostname.toLowerCase();
    const base = backofficeBase(host);
    const back = (q: string) => res.redirect(`${base}login?${q}`);
    const cookie = readCookie(req.headers.cookie, STATE_COOKIE);
    res.clearCookie(STATE_COOKIE, { path: STATE_PATH });
    if (!cfg || !cfg.hosts.includes(host)) return back('google=unavailable');
    if (!code || !state || !cookie || state.length !== cookie.length || !timingSafeEqual(Buffer.from(state), Buffer.from(cookie))) {
      return back('google=failed');
    }

    let email: string | null = null;
    try {
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          redirect_uri: redirectUri(host),
          grant_type: 'authorization_code',
        }),
      });
      const body = (await r.json()) as { id_token?: string; error?: string };
      if (!r.ok || !body.id_token) {
        this.log.warn(`token exchange failed: ${r.status} ${body.error ?? ''}`);
        return back('google=failed');
      }
      email = verifiedEmail(decodeIdToken(body.id_token), cfg.clientId, Math.floor(Date.now() / 1000));
    } catch (e) {
      this.log.warn(`token exchange error: ${(e as Error).message}`);
      return back('google=failed');
    }
    if (!email) return back('google=failed');

    const oneTime = await this.auth.googleLogin(email);
    if (!oneTime) return back('google=denied');
    return back(`google_code=${encodeURIComponent(oneTime)}`);
  }

  /** Step 3: the SPA swaps the one-time code for tokens (400, not 401, so the SPA does not bounce). */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('google/exchange')
  googleExchange(@Body('code') code?: string) {
    const tokens = typeof code === 'string' ? this.auth.redeemGoogleCode(code) : null;
    if (!tokens) throw new BadRequestException('Google sign-in expired, try again');
    return tokens;
  }
}
