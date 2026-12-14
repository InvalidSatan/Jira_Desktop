import { describe, expect, it } from 'vitest';
import type { Issue, UserRef } from '../shared/types';
import {
  computeAutoTimelineWindow,
  computeBarGeometry,
  createTimelineWindow,
  getTodayMarkerPct,
  jumpTimelineToToday,
  shiftTimelineWindow,
} from './timelineUtils';

const USER_1: UserRef = { accountId: 'u-1', displayName: 'Jordan Lee' };

function makeIssue(overrides: Partial<Issue>): Issue {
  return {
    id: overrides.id ?? '1',
    key: overrides.key ?? 'PLAT-1',
    projectKey: overrides.projectKey ?? 'PLAT',
    summary: overrides.summary ?? 'Epic item',
    descriptionText: '',
    status: overrides.status ?? { id: '2', name: 'In Progress', category: 'indeterminate' },
    priority: 'High',
    issueType: overrides.issueType ?? 'Epic',
    reporter: USER_1,
    labels: [],
    created: overrides.created ?? '2026-06-01T00:00:00Z',
    updated: overrides.updated ?? '2026-06-01T00:00:00Z',
    linkedAssetIds: [],
    comments: [],
    worklogs: [],
    subtasks: [],
    issueLinks: [],
    history: [],
    ...overrides,
  };
}

describe('timelineUtils', () => {
  it('creates aligned UTC month ticks and shifts cleanly across years', () => {
    const win = createTimelineWindow(Date.parse('2026-11-18T12:00:00Z'), 3);
    expect(win.months.map((m) => m.label)).toEqual(['Nov 2026', 'Dec 2026', 'Jan 2027']);

    const shifted = shiftTimelineWindow(win, 2);
    expect(shifted.months.map((m) => m.label)).toEqual(['Jan 2027', 'Feb 2027', 'Mar 2027']);
  });

  it('auto-fits window to earliest epic date or centers near today when dates are missing', () => {
    const epicIssues = [
      makeIssue({ key: 'PLAT-10', startDate: '2027-03-10', dueDate: '2027-04-20' }),
    ];
    const auto = computeAutoTimelineWindow(epicIssues, 3, Date.parse('2026-12-14T00:00:00Z'));
    expect(auto.months[0].label).toBe('Mar 2027');

    const undated = [makeIssue({ key: 'PLAT-11' })];
    const fallback = computeAutoTimelineWindow(undated, 3, Date.parse('2026-12-14T00:00:00Z'));
    expect(fallback.months[0].label).toBe('Nov 2026');
  });

  it('computes today marker visibility and bar clipping accurately', () => {
    const nowMs = Date.parse('2026-12-15T00:00:00Z');
    const win = jumpTimelineToToday(3, nowMs);
    expect(win.months.map((m) => m.label)).toEqual(['Nov 2026', 'Dec 2026', 'Jan 2027']);

    const todayPct = getTodayMarkerPct(win, nowMs);
    expect(todayPct).not.toBeNull();
    expect(todayPct!).toBeGreaterThan(30);
    expect(todayPct!).toBeLessThan(65);

    const outOfRangeToday = getTodayMarkerPct(shiftTimelineWindow(win, 6), nowMs);
    expect(outOfRangeToday).toBeNull();

    const spanning = computeBarGeometry(
      makeIssue({ startDate: '2026-10-15', dueDate: '2026-12-20' }),
      win,
      nowMs
    );
    expect(spanning.visible).toBe(true);
    expect(spanning.clippedLeft).toBe(true);
    expect(spanning.clippedRight).toBe(false);
    expect(spanning.leftPct).toBe(0);

    const offscreen = computeBarGeometry(
      makeIssue({ startDate: '2027-05-01', dueDate: '2027-06-01' }),
      win,
      nowMs
    );
    expect(offscreen.visible).toBe(false);
  });
});
