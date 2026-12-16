-- Xendit money on an order staff had already marked paid by hand.
ALTER TABLE "WebOrder" ADD COLUMN "paidTwice" BOOLEAN NOT NULL DEFAULT false;
