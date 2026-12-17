import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";

// First-party, cookieless page-view beacon for the storefront.
// No raw IP or user agent is stored: visitorId is a one-way hash that rotates daily.

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pingdom|uptime/i;

function deviceOf(ua: string): string {
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "mobile";
  return "desktop";
}

function hostOf(ref: string | undefined, self: string): string | null {
  if (!ref) return null;
  try {
    const host = new URL(ref).hostname.replace(/^www\./, "").replace(/^l\.|^lm\.|^m\./, "");
    return host && host !== self ? host.slice(0, 120) : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOT_RE.test(ua)) return new NextResponse(null, { status: 204 });

  let body: { path?: unknown; referrer?: unknown; sid?: unknown; utm?: unknown };
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const path = typeof body.path === "string" ? body.path.split("?")[0].slice(0, 300) : "";
  const sid = typeof body.sid === "string" ? body.sid.slice(0, 64) : "";
  if (!path.startsWith("/") || path.startsWith("/admin") || path.startsWith("/api") || !sid) {
    return new NextResponse(null, { status: 204 });
  }

  const ip =
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    "0.0.0.0";
  const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // Jakarta day
  const salt = process.env.AUTH_SECRET ?? "mf";
  const visitorId = createHash("sha256").update(`${salt}|${day}|${ip}|${ua}`).digest("hex").slice(0, 32);
  const self = req.nextUrl.hostname.replace(/^www\./, "");
  const country = req.headers.get("cf-ipcountry") ?? req.headers.get("x-vercel-ip-country");

  await prisma.pageView.create({
    data: {
      visitorId,
      sessionId: sid,
      path,
      referrer: hostOf(typeof body.referrer === "string" ? body.referrer : undefined, self),
      utmSource: typeof body.utm === "string" && body.utm ? body.utm.slice(0, 60).toLowerCase() : null,
      device: deviceOf(ua),
      country: country && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : null,
    },
  });
  return new NextResponse(null, { status: 204 });
}
