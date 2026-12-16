-- Cost snapshot on native sales, so margins survive later cost changes.
ALTER TABLE "PosSaleLine" ADD COLUMN "unitCostIdr" INTEGER;
ALTER TABLE "WebOrderLine" ADD COLUMN "unitCostIdr" INTEGER;
