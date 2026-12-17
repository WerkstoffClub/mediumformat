-- The real buyer of a marketplace order, filled in by staff. DealPOS books those
-- orders to "TikTok" or "Shopee", and its sync rewrites "customerName".
ALTER TABLE "DpInvoice" ADD COLUMN "buyerName" TEXT;
