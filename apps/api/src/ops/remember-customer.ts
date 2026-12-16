import { Prisma } from '@prisma/client';

/**
 * DealPOS used to supply new customers. Now a named buyer we have not seen
 * before is added when their sale is recorded. Sales are linked to customers by
 * name, so one name must stay one customer: hence the lock and the name check.
 */
export async function rememberCustomer(
  tx: Prisma.TransactionClient,
  c: { name?: string; email?: string; phone?: string; channel: string },
) {
  const name = c.name?.trim();
  if (!name) return;
  await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(lower(${name})))) l`;
  // Same comparison OpsService uses to link orders to customers.
  const known = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "CustomerProfile" WHERE lower(btrim("name")) = lower(${name})
    UNION ALL
    SELECT 1 FROM "DpCustomer" WHERE lower(btrim("name")) = lower(${name})
    LIMIT 1`;
  if (known.length > 0) return;
  await tx.customerProfile.create({
    data: { name, email: c.email?.trim().toLowerCase() || null, phone: c.phone?.trim() || null, channel: c.channel.trim() },
  });
}
