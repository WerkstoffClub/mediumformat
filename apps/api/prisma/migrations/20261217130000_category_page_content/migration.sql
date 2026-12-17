-- CMS content pages: two more hero types, a CONTENT_PAGE kind, and a markdown body.
ALTER TYPE "CategoryPageTemplate" ADD VALUE IF NOT EXISTS 'TEXT_HERO';
ALTER TYPE "CategoryPageTemplate" ADD VALUE IF NOT EXISTS 'NO_HERO';
ALTER TYPE "CategoryPageKind" ADD VALUE IF NOT EXISTS 'CONTENT_PAGE';
ALTER TABLE "CategoryPage" ADD COLUMN IF NOT EXISTS "body" TEXT;
