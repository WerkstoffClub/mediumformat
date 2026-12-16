-- AlterTable: Xendit payment details on storefront orders (all optional, no backfill)
ALTER TABLE "WebOrder" ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "paymentExpiresAt" TIMESTAMP(3),
ADD COLUMN     "xenditExternalId" TEXT,
ADD COLUMN     "xenditInvoiceId" TEXT,
ADD COLUMN     "xenditInvoiceUrl" TEXT,
ADD COLUMN     "xenditPaidMethod" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "WebOrder_xenditExternalId_key" ON "WebOrder"("xenditExternalId");

-- CreateIndex
CREATE UNIQUE INDEX "WebOrder_xenditInvoiceId_key" ON "WebOrder"("xenditInvoiceId");
