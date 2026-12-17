-- Visitor analytics: first-party page views.
--
-- Apply, easiest first:
--   npx prisma db push
-- or:  npx prisma db execute --file prisma/sql/add_page_views.sql --schema prisma/schema.prisma
-- or:  psql "$DATABASE_URL" -f prisma/sql/add_page_views.sql
--
-- Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS "PageView" (
  "id"        TEXT PRIMARY KEY,
  "visitorId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "path"      TEXT NOT NULL,
  "referrer"  TEXT,
  "utmSource" TEXT,
  "device"    TEXT NOT NULL,
  "country"   TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "PageView_createdAt_idx" ON "PageView" ("createdAt");
CREATE INDEX IF NOT EXISTS "PageView_path_createdAt_idx" ON "PageView" ("path", "createdAt");
CREATE INDEX IF NOT EXISTS "PageView_visitorId_createdAt_idx" ON "PageView" ("visitorId", "createdAt");
