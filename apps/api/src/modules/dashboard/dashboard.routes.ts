import { Router } from 'express';
import { getIntegrationStatus } from '../../config/env.js';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const dashboardRouter = Router();

// Public landing-page platform stats backed by actual database counts (graceful if DB unconfigured)
dashboardRouter.get('/public-stats', async (_req, res) => {
  const status = getIntegrationStatus();
  if (!status.supabaseConfigured) {
    res.json({
      configured: false,
      stats: {
        totalLostReports: 0,
        totalFoundReports: 0,
        totalMatches: 0,
        successfulRecoveries: 0,
        activeInstitutions: 0,
      },
    });
    return;
  }

  try {
    const supabase = getSupabaseAdmin();
    const [lostRes, foundRes, matchRes, recRes, instRes] = await Promise.all([
      supabase.from('items').select('*', { count: 'exact', head: true }).eq('type', 'lost').eq('is_draft', false).eq('is_removed', false),
      supabase.from('items').select('*', { count: 'exact', head: true }).eq('type', 'found').eq('is_draft', false).eq('is_removed', false),
      supabase.from('matches').select('*', { count: 'exact', head: true }),
      supabase.from('recovery_requests').select('*', { count: 'exact', head: true }).eq('status', 'completed'),
      supabase.from('institutions').select('*', { count: 'exact', head: true }).eq('is_active', true),
    ]);

    res.json({
      configured: true,
      stats: {
        totalLostReports: lostRes.count ?? 0,
        totalFoundReports: foundRes.count ?? 0,
        totalMatches: matchRes.count ?? 0,
        successfulRecoveries: recRes.count ?? 0,
        activeInstitutions: instRes.count ?? 0,
      },
    });
  } catch (err) {
    res.json({
      configured: false,
      error: err instanceof Error ? err.message : 'Database unreachable',
      stats: {
        totalLostReports: 0,
        totalFoundReports: 0,
        totalMatches: 0,
        successfulRecoveries: 0,
        activeInstitutions: 0,
      },
    });
  }
});

dashboardRouter.get('/student', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const uid = req.user!.id;
    const instId = req.user!.institutionId;

    const [{ data: myItems }, { data: verifications }, { data: recoveries }, { data: notifications }] =
      await Promise.all([
        supabase
          .from('items')
          .select('id, type, status, title, category, building, event_date, is_draft, ai_analysis_status, created_at, item_images(public_url, is_primary)')
          .eq('institution_id', instId)
          .eq('reporter_id', uid)
          .eq('is_removed', false)
          .order('created_at', { ascending: false }),
        supabase
          .from('verification_sessions')
          .select('id, match_id, status, attempt_count, max_attempts, created_at')
          .eq('institution_id', instId)
          .eq('claimant_id', uid)
          .order('created_at', { ascending: false }),
        supabase
          .from('recovery_requests')
          .select('id, match_id, status, proposed_time, handover_locations(name), created_at, completed_at')
          .eq('institution_id', instId)
          .or(`claimant_id.eq.${uid},finder_id.eq.${uid}`)
          .order('updated_at', { ascending: false }),
        supabase
          .from('notifications')
          .select('*')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
          .limit(10),
      ]);

    const myItemIds = (myItems ?? []).map((i) => i.id);
    let myMatches: unknown[] = [];
    if (myItemIds.length > 0) {
      const idCsv = myItemIds.join(',');
      const { data: matches } = await supabase
        .from('matches')
        .select(
          `id, status, overall_score, recommendation, created_at,
           lost_item:items!matches_lost_item_id_fkey(id, title, category),
           found_item:items!matches_found_item_id_fkey(id, title, category)`
        )
        .eq('institution_id', instId)
        .or(`lost_item_id.in.(${idCsv}),found_item_id.in.(${idCsv})`)
        .order('overall_score', { ascending: false })
        .limit(20);
      myMatches = matches ?? [];
    }

    const lostReports = (myItems ?? []).filter((i) => i.type === 'lost');
    const foundReports = (myItems ?? []).filter((i) => i.type === 'found');
    const pendingVerifications = (verifications ?? []).filter((v) => v.status === 'pending' || v.status === 'in_progress');
    const activeRecoveries = (recoveries ?? []).filter((r) => r.status !== 'completed' && r.status !== 'cancelled');
    const recoveryHistory = (recoveries ?? []).filter((r) => r.status === 'completed');

    res.json({
      stats: {
        lostCount: lostReports.length,
        foundCount: foundReports.length,
        matchCount: myMatches.length,
        pendingVerificationCount: pendingVerifications.length,
        recoveredCount: recoveryHistory.length,
      },
      lostReports,
      foundReports,
      potentialMatches: myMatches,
      pendingVerifications,
      recoveryRequests: activeRecoveries,
      recoveryHistory,
      recentNotifications: notifications ?? [],
    });
  } catch (err) {
    next(err);
  }
});

async function computeAdminMetrics(institutionId: string) {
  const supabase = getSupabaseAdmin();

  const [
    { data: items },
    { data: matches },
    { data: recoveries },
    { data: agentRuns },
    { data: agentEvents },
  ] = await Promise.all([
    supabase
      .from('items')
      .select('id, type, status, category, building, created_at')
      .eq('institution_id', institutionId)
      .eq('is_draft', false)
      .eq('is_removed', false),
    supabase.from('matches').select('id, status, overall_score').eq('institution_id', institutionId),
    supabase
      .from('recovery_requests')
      .select('id, status, created_at, completed_at')
      .eq('institution_id', institutionId),
    supabase
      .from('agent_runs')
      .select('id, status, workflow_type, started_at, completed_at, is_simulated')
      .eq('institution_id', institutionId),
    supabase
      .from('agent_events')
      .select('agent_name, status, duration_ms')
      .eq('institution_id', institutionId),
  ]);

  const itemList = items ?? [];
  const matchList = matches ?? [];
  const recoveryList = recoveries ?? [];
  const runList = agentRuns ?? [];
  const eventList = agentEvents ?? [];

  const totalLost = itemList.filter((i) => i.type === 'lost').length;
  const totalFound = itemList.filter((i) => i.type === 'found').length;
  const unresolved = itemList.filter((i) => !['recovered', 'closed', 'archived'].includes(i.status)).length;

  const potentialMatches = matchList.filter((m) => ['candidate', 'investigating', 'verification_pending'].includes(m.status)).length;
  const confirmedMatches = matchList.filter((m) => ['verified', 'completed'].includes(m.status)).length;
  const rejectedMatches = matchList.filter((m) => m.status === 'rejected').length;

  const completedRecoveries = recoveryList.filter((r) => r.status === 'completed');
  const recoveryRate = totalLost > 0 ? Number(((completedRecoveries.length / totalLost) * 100).toFixed(1)) : 0;

  const recoveryDurationsHours = completedRecoveries
    .filter((r) => r.completed_at && r.created_at)
    .map((r) => (new Date(r.completed_at!).getTime() - new Date(r.created_at).getTime()) / 3_600_000)
    .filter((h) => h >= 0);

  const avgRecoveryHours =
    recoveryDurationsHours.length > 0
      ? Number((recoveryDurationsHours.reduce((a, b) => a + b, 0) / recoveryDurationsHours.length).toFixed(1))
      : 0;

  const categoryCounts: Record<string, number> = {};
  const locationCounts: Record<string, number> = {};
  for (const item of itemList) {
    categoryCounts[item.category] = (categoryCounts[item.category] ?? 0) + 1;
    const loc = item.building || 'Unspecified';
    locationCounts[loc] = (locationCounts[loc] ?? 0) + 1;
  }

  const completedRuns = runList.filter((r) => r.status === 'completed');
  const failedRuns = runList.filter((r) => r.status === 'failed');
  const runDurationsMs = completedRuns
    .filter((r) => r.completed_at && r.started_at)
    .map((r) => new Date(r.completed_at!).getTime() - new Date(r.started_at).getTime())
    .filter((ms) => ms >= 0);
  const avgRunDurationMs =
    runDurationsMs.length > 0 ? Math.round(runDurationsMs.reduce((a, b) => a + b, 0) / runDurationsMs.length) : 0;

  const agentStatsMap: Record<string, { agent: string; total: number; completed: number; failed: number; totalDurationMs: number; timedCount: number }> = {};
  for (const ev of eventList) {
    if (!agentStatsMap[ev.agent_name]) {
      agentStatsMap[ev.agent_name] = {
        agent: ev.agent_name,
        total: 0,
        completed: 0,
        failed: 0,
        totalDurationMs: 0,
        timedCount: 0,
      };
    }
    const entry = agentStatsMap[ev.agent_name];
    entry.total += 1;
    if (ev.status === 'completed') entry.completed += 1;
    if (ev.status === 'failed') entry.failed += 1;
    if (typeof ev.duration_ms === 'number') {
      entry.totalDurationMs += ev.duration_ms;
      entry.timedCount += 1;
    }
  }

  return {
    summary: {
      totalLostReports: totalLost,
      totalFoundReports: totalFound,
      potentialMatches,
      confirmedMatches,
      rejectedMatches,
      successfulRecoveries: completedRecoveries.length,
      unresolvedCases: unresolved,
      recoveryRatePercent: recoveryRate,
      averageRecoveryHours: avgRecoveryHours,
      falsePositiveRatePercent:
        matchList.length > 0 ? Number(((rejectedMatches / matchList.length) * 100).toFixed(1)) : 0,
    },
    categoryDistribution: Object.entries(categoryCounts).map(([category, count]) => ({ category, count })),
    locationDistribution: Object.entries(locationCounts).map(([location, count]) => ({ location, count })),
    agentObservability: {
      totalRuns: runList.length,
      completedRuns: completedRuns.length,
      failedRuns: failedRuns.length,
      averagePipelineLatencyMs: avgRunDurationMs,
      byAgent: Object.values(agentStatsMap).map((a) => ({
        agent: a.agent,
        total: a.total,
        completed: a.completed,
        failed: a.failed,
        avgDurationMs: a.timedCount > 0 ? Math.round(a.totalDurationMs / a.timedCount) : 0,
      })),
    },
  };
}

dashboardRouter.get('/admin', requireAuth, requireRole('moderator', 'admin'), async (req, res, next) => {
  try {
    const metrics = await computeAdminMetrics(req.user!.institutionId);
    res.json(metrics);
  } catch (err) {
    next(new AppError(err instanceof Error ? err.message : 'Admin metrics failed', 500, 'ADMIN_METRICS_FAILED'));
  }
});

dashboardRouter.get('/overview', requireAuth, async (req, res, next) => {
  try {
    const metrics = await computeAdminMetrics(req.user!.institutionId);
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

// Feature 6: Campus Lost-Item Hotspot Analytics
dashboardRouter.get('/hotspots', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: items, error } = await supabase
      .from('items')
      .select('id, type, category, building, campus_id, latitude, longitude, event_timestamp, created_at, status')
      .eq('institution_id', req.user!.institutionId)
      .eq('is_draft', false)
      .eq('is_removed', false);

    if (error) throw new AppError(error.message, 500, 'HOTSPOTS_FETCH_FAILED');

    const byBuilding: Record<
      string,
      {
        building: string;
        lostCount: number;
        foundCount: number;
        totalCount: number;
        topCategories: Record<string, number>;
        latSum: number;
        lngSum: number;
        coordCount: number;
      }
    > = {};

    const hourBuckets: Record<number, number> = {};

    for (const item of items ?? []) {
      const bld = (item.building || 'Unspecified Area').trim();
      if (!byBuilding[bld]) {
        byBuilding[bld] = {
          building: bld,
          lostCount: 0,
          foundCount: 0,
          totalCount: 0,
          topCategories: {},
          latSum: 0,
          lngSum: 0,
          coordCount: 0,
        };
      }
      const entry = byBuilding[bld];
      entry.totalCount += 1;
      if (item.type === 'lost') entry.lostCount += 1;
      else entry.foundCount += 1;
      entry.topCategories[item.category] = (entry.topCategories[item.category] ?? 0) + 1;
      if (typeof item.latitude === 'number' && typeof item.longitude === 'number') {
        entry.latSum += item.latitude;
        entry.lngSum += item.longitude;
        entry.coordCount += 1;
      }

      const ts = item.event_timestamp || item.created_at;
      if (ts) {
        const h = new Date(ts).getHours();
        hourBuckets[h] = (hourBuckets[h] ?? 0) + 1;
      }
    }

    const hotspots = Object.values(byBuilding)
      .map((b) => {
        const sortedCats = Object.entries(b.topCategories).sort((a, z) => z[1] - a[1]);
        return {
          building: b.building,
          lostCount: b.lostCount,
          foundCount: b.foundCount,
          totalCount: b.totalCount,
          topCategory: sortedCats[0]?.[0] ?? 'Other',
          latitude: b.coordCount > 0 ? Number((b.latSum / b.coordCount).toFixed(5)) : null,
          longitude: b.coordCount > 0 ? Number((b.lngSum / b.coordCount).toFixed(5)) : null,
        };
      })
      .sort((a, b) => b.lostCount - a.lostCount || b.totalCount - a.totalCount);

    const hourlyTrend = Array.from({ length: 24 }, (_, hour) => ({
      hour: `${String(hour).padStart(2, '0')}:00`,
      reports: hourBuckets[hour] ?? 0,
    }));

    res.json({ hotspots, hourlyTrend });
  } catch (err) {
    next(err);
  }
});
