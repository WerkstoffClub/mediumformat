/**
 * CLI entrypoint for the DealPOS clone: `pnpm --filter @mf/api sync:dealpos [entity]`
 * Loads .env (symlinked to the repo root), runs the sync, prints a summary table.
 */
import { PrismaService } from '../src/prisma/prisma.service';
import { DealposClient } from '../src/dealpos/dealpos.client';
import { DealposSyncService, SYNC_ENTITIES, SyncEntity } from '../src/dealpos/dealpos-sync.service';
import { loadEnv } from './load-env';

async function main() {
  loadEnv();
  const entity = process.argv[2] as SyncEntity | undefined;
  if (entity && !SYNC_ENTITIES.includes(entity)) {
    console.error(`Unknown entity "${entity}". Valid: ${SYNC_ENTITIES.join(', ')}`);
    process.exit(2);
  }
  const prisma = new PrismaService();
  await prisma.$connect();
  const sync = new DealposSyncService(prisma, new DealposClient());
  try {
    const results = await sync.syncAll(entity);
    console.table(results.map(r => ({
      entity: r.entity, status: r.status, upserted: r.upserted, skipped: r.skipped,
      message: r.message?.slice(0, 60) ?? '',
    })));
    process.exitCode = results.some(r => r.status === 'error') ? 1 : 0;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
