import 'dotenv/config';
import prisma from '../lib/prisma';
import { backfillTenantSpine } from '../lib/tenantBackfill';

async function main() {
  const startedAt = Date.now();
  const summary = await backfillTenantSpine(prisma);
  console.log('[BackfillTenantSpine] Completed in', `${Date.now() - startedAt}ms`, JSON.stringify(summary));
}

main()
  .catch((err) => {
    console.error('[BackfillTenantSpine] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => null);
  });
