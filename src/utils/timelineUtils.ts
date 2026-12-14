import type { Issue } from '../shared/types';

export interface TimelineMonthTick {
  label: string;
  startMs: number;
  leftPct: number;
}

export interface TimelineWindow {
  startMs: number;
  endMs: number;
  spanMs: number;
  spanMonths: number;
  months: TimelineMonthTick[];
}

export interface TimelineBarGeometry {
  leftPct: number;
  widthPct: number;
  visible: boolean;
  clippedLeft: boolean;
  clippedRight: boolean;
  hasExplicitDates: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function parseDateMs(value?: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function startOfUtcMonthMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

export function addUtcMonthsMs(ms: number, deltaMonths: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + deltaMonths, 1);
}

export function createTimelineWindow(
  anchorMs: number,
  spanMonths = 3
): TimelineWindow {
  const safeSpan = Math.max(Math.min(Math.round(spanMonths), 12), 1);
  const startMs = startOfUtcMonthMs(anchorMs);
  const endMs = addUtcMonthsMs(startMs, safeSpan);
  const spanMs = Math.max(endMs - startMs, DAY_MS);

  const months: TimelineMonthTick[] = [];
  for (let i = 0; i < safeSpan; i += 1) {
    const tickMs = addUtcMonthsMs(startMs, i);
    const tickDate = new Date(tickMs);
    months.push({
      label: `${MONTH_LABELS[tickDate.getUTCMonth()]} ${tickDate.getUTCFullYear()}`,
      startMs: tickMs,
      leftPct: ((tickMs - startMs) / spanMs) * 100,
    });
  }

  return {
    startMs,
    endMs,
    spanMs,
    spanMonths: safeSpan,
    months,
  };
}

export function computeAutoTimelineWindow(
  issues: Issue[],
  spanMonths = 3,
  nowMs = Date.now()
): TimelineWindow {
  const dates: number[] = [];
  for (const iss of issues) {
    const start = parseDateMs(iss.startDate);
    const due = parseDateMs(iss.dueDate);
    if (start !== null) dates.push(start);
    if (due !== null) dates.push(due);
  }

  if (dates.length === 0) {
    return jumpTimelineToToday(spanMonths, nowMs);
  }

  const earliest = Math.min(...dates);
  return createTimelineWindow(earliest, spanMonths);
}

export function shiftTimelineWindow(
  win: TimelineWindow,
  deltaMonths: number
): TimelineWindow {
  return createTimelineWindow(addUtcMonthsMs(win.startMs, deltaMonths), win.spanMonths);
}

export function jumpTimelineToToday(
  spanMonths = 3,
  nowMs = Date.now()
): TimelineWindow {
  return createTimelineWindow(addUtcMonthsMs(startOfUtcMonthMs(nowMs), -1), spanMonths);
}

export function getTodayMarkerPct(
  win: TimelineWindow,
  nowMs = Date.now()
): number | null {
  if (nowMs < win.startMs || nowMs > win.endMs) {
    return null;
  }
  return ((nowMs - win.startMs) / win.spanMs) * 100;
}

export function computeBarGeometry(
  issue: Issue,
  win: TimelineWindow,
  nowMs = Date.now()
): TimelineBarGeometry {
  const parsedStart = parseDateMs(issue.startDate);
  const parsedDue = parseDateMs(issue.dueDate);
  const hasExplicitDates = parsedStart !== null || parsedDue !== null;
  const defaultSpanDays = issue.issueType === 'Epic' ? 21 : 7;

  let startMs: number;
  let endMs: number;

  if (parsedStart !== null && parsedDue !== null) {
    startMs = parsedStart;
    endMs = Math.max(parsedDue, parsedStart + DAY_MS);
  } else if (parsedStart !== null) {
    startMs = parsedStart;
    endMs = parsedStart + defaultSpanDays * DAY_MS;
  } else if (parsedDue !== null) {
    endMs = parsedDue;
    startMs = parsedDue - defaultSpanDays * DAY_MS;
  } else {
    startMs = parseDateMs(issue.created) ?? nowMs;
    endMs = startMs + defaultSpanDays * DAY_MS;
  }

  if (endMs < win.startMs || startMs > win.endMs) {
    return {
      leftPct: 0,
      widthPct: 0,
      visible: false,
      clippedLeft: startMs < win.startMs,
      clippedRight: endMs > win.endMs,
      hasExplicitDates,
    };
  }

  const clampedStart = Math.max(startMs, win.startMs);
  const clampedEnd = Math.min(endMs, win.endMs);
  const rawLeft = ((clampedStart - win.startMs) / win.spanMs) * 100;
  const rawWidth = Math.max(((clampedEnd - clampedStart) / win.spanMs) * 100, 2.5);
  const leftPct = Math.min(rawLeft, 100 - rawWidth);

  return {
    leftPct: Math.max(leftPct, 0),
    widthPct: Math.min(rawWidth, 100),
    visible: true,
    clippedLeft: startMs < win.startMs,
    clippedRight: endMs > win.endMs,
    hasExplicitDates,
  };
}
