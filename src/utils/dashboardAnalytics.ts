import type { Issue, Sprint, UserRef } from '../shared/types';

export interface SprintBurndownPoint {
  day: string;
  dateKey: string;
  ideal: number;
  actual: number | null;
}

export interface SprintBurndownResult {
  totalPoints: number;
  completedPoints: number;
  remainingPoints: number;
  sprintPct: number;
  unit: 'pts' | 'issues';
  hasRealSchedule: boolean;
  points: SprintBurndownPoint[];
}

export interface ThroughputPoint {
  day: string;
  dateKey: string;
  created: number;
  resolved: number;
}

export interface SlaBreakdownMetric {
  name: string;
  total: number;
  met: number;
  breached: number;
  compliancePct: number;
  avgElapsedMinutes: number;
  avgGoalMinutes: number;
}

export interface SlaAnalyticsSummary {
  trackedIssueCount: number;
  breachedIssueCount: number;
  compliancePct: number;
  atRiskIssues: Issue[];
  metrics: SlaBreakdownMetric[];
}

export interface WorkloadPoint {
  name: string;
  open: number;
  done: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toUtcDayStartMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function parseTimestampMs(iso?: string): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatDateKey(utcDayMs: number): string {
  return new Date(utcDayMs).toISOString().slice(0, 10);
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildSprintBurndownSeries(
  sprint: Sprint | undefined,
  issues: Issue[],
  nowMs = Date.now()
): SprintBurndownResult {
  const sprintIssues = sprint ? issues.filter((i) => i.sprintId === sprint.id) : [];
  const rawTotalPts = sprintIssues.reduce((sum, i) => sum + (i.storyPoints ?? 0), 0);
  const useIssuesAsUnit = rawTotalPts === 0 && sprintIssues.length > 0;
  const unit: 'pts' | 'issues' = useIssuesAsUnit ? 'issues' : 'pts';

  const weightOf = (iss: Issue): number =>
    useIssuesAsUnit ? 1 : Math.max(iss.storyPoints ?? 0, 0);

  const totalPoints = roundOneDecimal(
    sprintIssues.reduce((sum, iss) => sum + weightOf(iss), 0)
  );
  const completedPoints = roundOneDecimal(
    sprintIssues
      .filter((iss) => iss.status.category === 'done')
      .reduce((sum, iss) => sum + weightOf(iss), 0)
  );
  const remainingPoints = roundOneDecimal(Math.max(totalPoints - completedPoints, 0));
  const sprintPct =
    totalPoints > 0 ? Math.round((completedPoints / totalPoints) * 100) : 0;

  if (!sprint || sprintIssues.length === 0 || totalPoints === 0) {
    return {
      totalPoints,
      completedPoints,
      remainingPoints,
      sprintPct,
      unit,
      hasRealSchedule: Boolean(sprint?.startDate && sprint?.endDate),
      points: [],
    };
  }

  const parsedStart = parseTimestampMs(sprint.startDate);
  const parsedEnd = parseTimestampMs(sprint.endDate);
  const hasRealSchedule =
    parsedStart !== null && parsedEnd !== null && parsedEnd > parsedStart;

  const todayDayMs = toUtcDayStartMs(nowMs);
  let rangeStartDayMs: number;
  let rangeEndDayMs: number;

  if (hasRealSchedule && parsedStart !== null && parsedEnd !== null) {
    rangeStartDayMs = toUtcDayStartMs(parsedStart);
    rangeEndDayMs = toUtcDayStartMs(parsedEnd);
  } else {
    const createdDates = sprintIssues
      .map((i) => parseTimestampMs(i.created))
      .filter((ms): ms is number => ms !== null);
    const earliestCreated =
      createdDates.length > 0 ? Math.min(...createdDates) : nowMs - 6 * DAY_MS;
    rangeStartDayMs = Math.min(toUtcDayStartMs(earliestCreated), todayDayMs - 6 * DAY_MS);
    rangeEndDayMs = todayDayMs;
  }

  if (rangeEndDayMs <= rangeStartDayMs) {
    rangeEndDayMs = rangeStartDayMs + DAY_MS;
  }

  const totalSpanDays = Math.max(
    Math.round((rangeEndDayMs - rangeStartDayMs) / DAY_MS),
    1
  );
  // Keep chart legible even for very long sprints by sampling uniformly if > 30 days
  const stepDays = totalSpanDays > 30 ? Math.ceil(totalSpanDays / 30) : 1;

  const dayTimestamps: number[] = [];
  for (let d = rangeStartDayMs; d < rangeEndDayMs; d += stepDays * DAY_MS) {
    dayTimestamps.push(d);
  }
  if (dayTimestamps[dayTimestamps.length - 1] !== rangeEndDayMs) {
    dayTimestamps.push(rangeEndDayMs);
  }

  const doneEvents = sprintIssues
    .filter((iss) => iss.status.category === 'done')
    .map((iss) => {
      const doneMs =
        parseTimestampMs(iss.resolutionDate) ??
        parseTimestampMs(iss.updated) ??
        parseTimestampMs(iss.created) ??
        todayDayMs;
      return {
        doneMs,
        weight: weightOf(iss),
      };
    });

  const maxStepIndex = Math.max(dayTimestamps.length - 1, 1);
  const points: SprintBurndownPoint[] = dayTimestamps.map((dayMs, index) => {
    const dateKey = formatDateKey(dayMs);
    const ideal = roundOneDecimal(totalPoints * (1 - index / maxStepIndex));
    const dayEndMs = dayMs + DAY_MS - 1;
    const isFutureDay = sprint.state !== 'closed' && dayMs > todayDayMs;

    let actual: number | null = null;
    if (!isFutureDay) {
      const burnedByDay = doneEvents.reduce(
        (sum, ev) => (ev.doneMs <= dayEndMs ? sum + ev.weight : sum),
        0
      );
      actual = roundOneDecimal(Math.max(totalPoints - burnedByDay, 0));
    }

    return {
      day: dateKey.slice(5),
      dateKey,
      ideal,
      actual,
    };
  });

  return {
    totalPoints,
    completedPoints,
    remainingPoints,
    sprintPct,
    unit,
    hasRealSchedule,
    points,
  };
}

export function buildThroughputSeries(
  issues: Issue[],
  days = 14,
  nowMs = Date.now()
): ThroughputPoint[] {
  const safeDays = Math.max(Math.min(days, 90), 1);
  const todayDayMs = toUtcDayStartMs(nowMs);
  const startDayMs = todayDayMs - (safeDays - 1) * DAY_MS;

  const buckets = new Map<string, ThroughputPoint>();
  for (let i = 0; i < safeDays; i += 1) {
    const dateKey = formatDateKey(startDayMs + i * DAY_MS);
    buckets.set(dateKey, {
      day: dateKey.slice(5),
      dateKey,
      created: 0,
      resolved: 0,
    });
  }

  for (const iss of issues) {
    const createdKey = iss.created?.slice(0, 10);
    if (createdKey) {
      const createdBucket = buckets.get(createdKey);
      if (createdBucket) {
        createdBucket.created += 1;
      }
    }

    if (iss.status.category === 'done') {
      const resolvedKey = (iss.resolutionDate ?? iss.updated)?.slice(0, 10);
      if (resolvedKey) {
        const resolvedBucket = buckets.get(resolvedKey);
        if (resolvedBucket) {
          resolvedBucket.resolved += 1;
        }
      }
    }
  }

  return Array.from(buckets.values());
}

export function buildSlaAnalytics(issues: Issue[]): SlaAnalyticsSummary {
  const slaIssues = issues.filter((iss) => iss.slas && iss.slas.length > 0);
  if (slaIssues.length === 0) {
    return {
      trackedIssueCount: 0,
      breachedIssueCount: 0,
      compliancePct: 100,
      atRiskIssues: [],
      metrics: [],
    };
  }

  const metricBuckets = new Map<
    string,
    {
      name: string;
      total: number;
      breached: number;
      elapsedMsSum: number;
      goalMsSum: number;
      cycleCount: number;
    }
  >();

  let breachedIssueCount = 0;

  for (const iss of slaIssues) {
    const slas = iss.slas ?? [];
    let issueBreached = false;

    for (const sla of slas) {
      const latestCompleted =
        sla.completedCycles && sla.completedCycles.length > 0
          ? sla.completedCycles[sla.completedCycles.length - 1]
          : undefined;
      const breached = Boolean(
        sla.ongoingCycle?.breached ||
          sla.completedCycles?.some((cycle) => cycle.breached)
      );
      if (breached) {
        issueBreached = true;
      }

      const elapsedMs =
        sla.ongoingCycle?.elapsedMillis ?? latestCompleted?.elapsedMillis ?? 0;
      const goalMs =
        sla.ongoingCycle?.goalMillis ?? latestCompleted?.goalMillis ?? 0;

      const bucket = metricBuckets.get(sla.name) ?? {
        name: sla.name,
        total: 0,
        breached: 0,
        elapsedMsSum: 0,
        goalMsSum: 0,
        cycleCount: 0,
      };
      bucket.total += 1;
      if (breached) bucket.breached += 1;
      if (goalMs > 0 || elapsedMs > 0) {
        bucket.elapsedMsSum += elapsedMs;
        bucket.goalMsSum += goalMs;
        bucket.cycleCount += 1;
      }
      metricBuckets.set(sla.name, bucket);
    }

    if (issueBreached) {
      breachedIssueCount += 1;
    }
  }

  const atRiskIssues = slaIssues
    .filter((iss) => iss.status.category !== 'done')
    .sort((a, b) => {
      const aBreached = (a.slas ?? []).some((s) => s.ongoingCycle?.breached) ? 0 : 1;
      const bBreached = (b.slas ?? []).some((s) => s.ongoingCycle?.breached) ? 0 : 1;
      if (aBreached !== bBreached) return aBreached - bBreached;

      const minRem = (iss: Issue): number => {
        const rems = (iss.slas ?? [])
          .map((s) => s.ongoingCycle?.remainingMillis)
          .filter((v): v is number => typeof v === 'number');
        return rems.length > 0 ? Math.min(...rems) : Number.MAX_SAFE_INTEGER;
      };
      return minRem(a) - minRem(b);
    });

  const metrics: SlaBreakdownMetric[] = Array.from(metricBuckets.values())
    .map((b) => {
      const met = Math.max(b.total - b.breached, 0);
      return {
        name: b.name,
        total: b.total,
        met,
        breached: b.breached,
        compliancePct: b.total > 0 ? Math.round((met / b.total) * 100) : 100,
        avgElapsedMinutes:
          b.cycleCount > 0 ? Math.round(b.elapsedMsSum / b.cycleCount / 60000) : 0,
        avgGoalMinutes:
          b.cycleCount > 0 ? Math.round(b.goalMsSum / b.cycleCount / 60000) : 0,
      };
    })
    .sort((a, b) => a.compliancePct - b.compliancePct || b.total - a.total);

  return {
    trackedIssueCount: slaIssues.length,
    breachedIssueCount,
    compliancePct: Math.round(
      ((slaIssues.length - breachedIssueCount) / slaIssues.length) * 100
    ),
    atRiskIssues,
    metrics,
  };
}

export function buildWorkloadSeries(
  issues: Issue[],
  users: UserRef[]
): WorkloadPoint[] {
  const userNameById = new Map(
    users.map((u) => [u.accountId, u.displayName])
  );
  const buckets = new Map<string, { name: string; open: number; done: number }>();

  for (const iss of issues) {
    if (!iss.assignee?.accountId) continue;
    const id = iss.assignee.accountId;
    const fullName =
      iss.assignee.displayName || userNameById.get(id) || id;
    const shortName = fullName.split(' ')[0] || fullName;
    const entry = buckets.get(id) ?? { name: shortName, open: 0, done: 0 };
    if (iss.status.category === 'done') {
      entry.done += 1;
    } else {
      entry.open += 1;
    }
    buckets.set(id, entry);
  }

  return Array.from(buckets.values())
    .sort((a, b) => b.open + b.done - (a.open + a.done) || a.name.localeCompare(b.name))
    .slice(0, 12);
}
