-- AlterTable: packed weight per release, for courier quotes (optional, falls back to the per-format weight in config)
ALTER TABLE "Release" ADD COLUMN     "weightG" INTEGER;

-- AlterTable: delivery fee quoted at checkout and the courier chosen (existing orders keep 0 and null)
ALTER TABLE "WebOrder" ADD COLUMN     "shippingCode" TEXT,
ADD COLUMN     "shippingIdr" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shippingLabel" TEXT,
ADD COLUMN     "shippingProvider" TEXT;
