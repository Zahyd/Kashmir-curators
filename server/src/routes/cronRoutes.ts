import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { cronService } from '../services/cronService';

const router = Router();
const runSchema = z
  .object({
    job: z.enum(['all', 'holds', 'reminders', 'hotel-reminders', 'review-invites', 'sessions']).default('all'),
  })
  .strict();

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * POST /api/internal/cron/run
 * Protected wake-safety endpoint for external free schedulers (e.g. GitHub Actions cron)
 * so Render free-tier sleep never stalls hold expiration, reminders, or review invites.
 * Fail-closed: returns 503 if CRON_SECRET is unconfigured, 401 if header does not match.
 */
router.post('/run', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const expected = process.env.CRON_SECRET?.trim() || '';
  if (!expected || expected.length < 16) {
    return res.status(503).json({
      error: 'External cron trigger is disabled (CRON_SECRET not configured).',
      code: 'CRON_DISABLED',
    });
  }
  const provided = String(req.get('x-cron-secret') || '').trim();
  if (!provided || !safeCompareSecret(provided, expected)) {
    return res.status(401).json({ error: 'Unauthorized cron trigger.' });
  }
  const parsed = runSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid cron job selector.', issues: parsed.error.issues });
  }
  try {
    const results = await cronService.runSweep(parsed.data.job);
    return res.json({
      ok: true,
      job: parsed.data.job,
      results,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[CronRoute] External sweep failed:', err?.message || err);
    return res.status(500).json({ error: 'Scheduled sweep failed.' });
  }
});

export default router;
