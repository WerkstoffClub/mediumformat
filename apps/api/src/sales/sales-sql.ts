import { Prisma } from '@prisma/client';
import { invoiceChannelSql } from '../ops/dealpos-channels';

/** Shop name DealPOS puts on every invoice; native sales without a location use it too. */
const SHOP = Prisma.sql`'MF Store'::text`;

/** DealPOS dates are Jakarta calendar days stored at 00:00. Native sales are UTC
 *  instants: shift them to Jakarta wall time so both fall on the same day. */
const wib = (col: Prisma.Sql) => Prisma.sql`(${col} + interval '7 hours')`;

/** Calendar-day bounds on the `sale` CTE aliased `s`, independent of the DB session time zone. */
export const saleDateFrom = (d: Date) => Prisma.sql`s."date" >= ${d}::timestamptz AT TIME ZONE 'UTC'`;
export const saleDateTo = (d: Date) => Prisma.sql`s."date" <= ${d}::timestamptz AT TIME ZONE 'UTC'`;

/**
 * Every completed sale in one shape: DealPOS history, the register (PosSale) and
 * web/back-office orders (WebOrder). Finance and Channels read this, so figures
 * run on unbroken when DealPOS stops. Use after WITH:
 *   sale(id, outlet, tag, channel, date, amount)
 *   sale_line(saleId, name, variantId, code, releaseId, quantity, net, cost)
 *   sale_payment(saleId, method, amount)
 */
export const salesCtes = Prisma.sql`
  sale AS (
    SELECT i."id", i."outlet", i."tag", ${invoiceChannelSql('i')} AS channel, i."date", i."amount"::numeric AS amount
    FROM "DpInvoice" i
    WHERE i."isVoid" = false
    UNION ALL
    -- The main store is the same shop DealPOS calls "MF Store".
    SELECT s."id", CASE WHEN loc."id" IS NULL OR loc."storeLocation" = 'MAIN_STORE' THEN ${SHOP} ELSE loc."name" END, loc."matchKey", 'POS',
           ${wib(Prisma.sql`COALESCE(s."paidAt", s."createdAt")`)}, s."totalIdr"::numeric
    FROM "PosSale" s LEFT JOIN "Location" loc ON loc."id" = s."locationId"
    WHERE s."status" = 'PAID'
    UNION ALL
    SELECT w."id", ${SHOP}, NULL, w."channel", ${wib(Prisma.sql`w."createdAt"`)}, w."totalIdr"::numeric
    FROM "WebOrder" w
    WHERE w."status" NOT IN ('PENDING', 'CANCELLED')
  ),
  sale_line AS (
    SELECT l."invoiceId" AS "saleId", l."name", l."variantId", l."code", NULL::text AS "releaseId",
           l."quantity"::numeric AS quantity, COALESCE(l."sales", l."price" * l."quantity")::numeric AS net,
           l."cost"::numeric AS cost
    FROM "DpInvoiceLine" l
    UNION ALL
    SELECT l."saleId", l."artist" || ' - ' || l."title", NULL, NULL, l."releaseId", l."qty",
           l."unitPriceIdr" * l."qty" * (1 - s."discountIdr"::numeric / NULLIF(s."subtotalIdr", 0)),
           COALESCE(l."unitCostIdr", r."costIdr")
    FROM "PosSaleLine" l JOIN "PosSale" s ON s."id" = l."saleId" LEFT JOIN "Release" r ON r."id" = l."releaseId"
    UNION ALL
    SELECT l."orderId", l."artist" || ' - ' || l."title", NULL, NULL, l."releaseId", l."qty",
           l."unitPriceIdr" * l."qty" * (1 - w."discountIdr"::numeric / NULLIF(w."subtotalIdr", 0)),
           COALESCE(l."unitCostIdr", r."costIdr")
    FROM "WebOrderLine" l JOIN "WebOrder" w ON w."id" = l."orderId" LEFT JOIN "Release" r ON r."id" = l."releaseId"
  ),
  sale_payment AS (
    SELECT p."invoiceId" AS "saleId", p."method", p."amount"::numeric AS amount
    FROM "DpInvoicePayment" p
    UNION ALL
    SELECT p."saleId",
           CASE p."method"
             WHEN 'CASH'   THEN 'Cash'
             WHEN 'EDC'    THEN 'EDC ' || COALESCE(p."edcBank", '')
             WHEN 'XENDIT' THEN 'Xendit ' || COALESCE(p."xenditPaidMethod", p."xenditChannel", '')
             ELSE COALESCE(p."otherMethodName", 'Other') END,
           p."amountIdr"::numeric
    FROM "PosPayment" p
    WHERE p."status" = 'PAID'
    UNION ALL
    -- Only orders paid online record how; the rest just record that they were paid.
    SELECT w."id", COALESCE('Xendit ' || w."xenditPaidMethod", w."channel" || ' order'), w."totalIdr"::numeric
    FROM "WebOrder" w
    WHERE w."status" NOT IN ('PENDING', 'CANCELLED')
  )`;
