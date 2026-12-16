import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { jwtSecret } from './jwt-secrets';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';

type Tokens = ReturnType<AuthService['issue']>;

/** One-time codes handed to the SPA after Google sign-in (single API container, so memory is enough). */
const GOOGLE_CODE_TTL_MS = 60_000;

@Injectable()
export class AuthService {
  private googleCodes = new Map<string, { tokens: Tokens; expires: number }>();

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    return this.issue(user);
  }

  /**
   * Google sign-in: only an existing, active staff user (any role but CUSTOMER) with this email.
   * Returns a one-time code for the SPA, or null when the account has no back-office access.
   */
  async googleLogin(email: string): Promise<string | null> {
    const user = await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    if (!user || !user.isActive || user.role === 'CUSTOMER') return null;
    const now = Date.now();
    for (const [k, v] of this.googleCodes) if (v.expires < now) this.googleCodes.delete(k);
    const code = randomBytes(24).toString('base64url');
    this.googleCodes.set(code, { tokens: this.issue(user), expires: now + GOOGLE_CODE_TTL_MS });
    return code;
  }

  /** Swaps a one-time Google code for the tokens; each code works once. */
  redeemGoogleCode(code: string): Tokens | null {
    const hit = this.googleCodes.get(code);
    this.googleCodes.delete(code);
    return hit && hit.expires >= Date.now() ? hit.tokens : null;
  }

  private issue(user: { id: string; email: string; name: string; role: string }) {
    const payload = { sub: user.id, email: user.email, role: user.role };
    return {
      accessToken: this.jwt.sign(payload, {
        expiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
      }),
      refreshToken: this.jwt.sign(payload, {
        expiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '30d',
        secret: jwtSecret('JWT_REFRESH_SECRET'),
      }),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }
}
