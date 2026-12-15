import { adfToPlainText, textToAdf } from '../src/shared/adf';
import {
  extractIssueDetailFields,
  formatJiraWorklogStarted,
  parseJiraFieldMetadata,
} from '../src/shared/issueFieldUtils';
import {
  buildDeltaPollJql,
  buildPersonalDeltaJql,
  buildProjectDeltaJql,
  buildQueueDeltaJql,
} from '../src/shared/liveWatchConfig';
import type {
  AdfDocument,
  ApprovalItem,
  AssetAttachment,
  AssetAttributeKind,
  AssetAttributeValue,
  AssetHistoryEntry,
  AssetObject,
  AssetObjectType,
  AssetReference,
  AssetReferenceOption,
  AssetReferenceSearchRequest,
  AssetReferenceSearchResponse,
  AssetSchema,
  AssetSearchResponse,
  AssetStatus,
  AssetStatusOption,
  AssetTypeAttributeDef,
  AttachmentUploadInput,
  Board,
  ConnectionTestResult,
  CreateAssetInput,
  CreateIssueInput,
  CreateMetaIssueType,
  DashboardStatBucket,
  DashboardTwoDimData,
  GadgetKind,
  ImportedDashboard,
  ImportedDashboardGadget,
  Issue,
  IssueAttachment,
  IssueComment,
  IssueDetailField,
  IssueHistoryItem,
  IssueLink,
  IssueLinkTypeOption,
  IssueStatus,
  IssueTransitionOption,
  IssueTypeName,
  IssueWatchersInfo,
  JiraAuthType,
  JiraDashboardSummary,
  JsmRequestTypeOption,
  LiveWatchPollRequest,
  LiveWorkspaceSyncResult,
  PriorityName,
  Project,
  SavedFilter,
  ServiceDesk,
  ServiceQueue,
  SlaMetric,
  Sprint,
  StatusCategory,
  SubtaskRef,
  UserRef,
  WorklogEntry,
} from '../src/shared/types';

export interface JiraClientCredentials {
  authType?: JiraAuthType;
  siteUrl: string;
  email: string;
  apiToken: string;
  assetsWorkspaceId?: string;
  cloudId?: string;
  fetchImpl?: typeof fetch;
}

const AVATAR_PALETTE = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'];

function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function normalizeSiteUrl(raw: string, preservePath = false): string {
  let trimmed = raw.trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (preservePath) {
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      return cleanPath ? `${parsed.origin}${cleanPath}` : parsed.origin;
    }
    return parsed.origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function ensureBoundedJql(jql: string, fallbackProjectKeys?: string[]): string {
  const trimmed = jql.trim();
  const orderOnlyMatch = /^(ORDER\s+BY\s+.+)$/i.exec(trimmed);
  if (!trimmed || orderOnlyMatch) {
    const orderClause = orderOnlyMatch ? orderOnlyMatch[1] : 'ORDER BY updated DESC';
    if (fallbackProjectKeys && fallbackProjectKeys.length > 0) {
      const quoted = fallbackProjectKeys
        .slice(0, 25)
        .map((k) => `"${k.replace(/"/g, '')}"`)
        .join(', ');
      return `project IN (${quoted}) AND updated >= -180d ${orderClause}`;
    }
    return `updated >= -180d ${orderClause}`;
  }
  return trimmed;
}

function mapStatusCategory(key?: string): StatusCategory {
  if (key === 'done') return 'done';
  if (key === 'indeterminate') return 'indeterminate';
  return 'todo';
}

function mapPriority(name?: string): PriorityName {
  if (name === 'Highest' || name === 'High' || name === 'Medium' || name === 'Low' || name === 'Lowest') {
    return name;
  }
  if (name === 'Critical' || name === 'Blocker') return 'Highest';
  if (name === 'Major') return 'High';
  if (name === 'Minor') return 'Low';
  if (name === 'Trivial') return 'Lowest';
  return 'Medium';
}

export function mapJiraAttachment(att: any): IssueAttachment {
  return {
    id: String(att?.id ?? ''),
    filename: String(att?.filename ?? 'attachment'),
    size: Number(att?.size ?? 0),
    mimeType: att?.mimeType ? String(att.mimeType) : undefined,
    created: String(att?.created ?? ''),
    authorName: att?.author?.displayName ? String(att.author.displayName) : undefined,
    contentUrl: att?.content ? String(att.content) : undefined,
    thumbnailUrl: att?.thumbnail ? String(att.thumbnail) : undefined,
  };
}

export function isAllowedJiraAttachmentUrl(targetUrl: string, siteUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    const site = new URL(normalizeSiteUrl(siteUrl));
    if (parsed.protocol !== 'https:' && parsed.origin !== site.origin) {
      return false;
    }
    return parsed.origin === site.origin || parsed.origin === 'https://api.atlassian.com';
  } catch {
    return false;
  }
}

export function shouldSendAuthOnRedirect(nextUrl: string, siteUrl: string): boolean {
  try {
    const parsed = new URL(nextUrl);
    const site = new URL(normalizeSiteUrl(siteUrl));
    return parsed.origin === site.origin;
  } catch {
    return false;
  }
}

export async function pMapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const concurrency = Math.max(1, Math.min(limit, items.length));
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  const runWorker = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
  return results;
}

export function computeRetryDelayMs(
  attempt: number,
  retryAfterHeader?: string | null
): number {
  if (retryAfterHeader) {
    const trimmed = retryAfterHeader.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const secs = Number(trimmed);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(Math.max(Math.round(secs * 1000), 250), 15_000);
      }
    }
    const dateMs = Date.parse(trimmed);
    if (!Number.isNaN(dateMs)) {
      const delta = dateMs - Date.now();
      if (delta > 0) {
        return Math.min(Math.max(delta, 250), 15_000);
      }
    }
  }
  return Math.min(400 * Math.pow(2, attempt), 8_000);
}

export interface DiscoveredJiraFields {
  sprintFieldId: string;
  storyPointsFieldId: string;
  storyPointsFieldIds: string[];
  startDateFieldId: string;
  epicLinkFieldId: string;
  requestTypeFieldId: string;
  assetFieldIds: string[];
}

const DEFAULT_DISCOVERED_FIELDS: DiscoveredJiraFields = {
  sprintFieldId: 'customfield_10020',
  storyPointsFieldId: 'customfield_10016',
  storyPointsFieldIds: ['customfield_10016'],
  startDateFieldId: 'customfield_10015',
  epicLinkFieldId: 'customfield_10014',
  requestTypeFieldId: 'customfield_10010',
  assetFieldIds: [],
};

export function discoverFieldsFromCatalog(rawFields: any[]): DiscoveredJiraFields {
  const fields = Array.isArray(rawFields) ? rawFields : [];

  let sprintFieldId = DEFAULT_DISCOVERED_FIELDS.sprintFieldId;
  let startDateFieldId = DEFAULT_DISCOVERED_FIELDS.startDateFieldId;
  let epicLinkFieldId = DEFAULT_DISCOVERED_FIELDS.epicLinkFieldId;
  let requestTypeFieldId = DEFAULT_DISCOVERED_FIELDS.requestTypeFieldId;

  const spCandidates: Array<{ id: string; rank: number }> = [];
  const assetFieldIds: string[] = [];
  const seenAssets = new Set<string>();
  let foundSprint = false;
  let foundBaselineStart = false;
  let foundStartByName = false;
  let foundEpicLink = false;
  let foundRequestType = false;

  for (const f of fields) {
    if (!f || !f.id) continue;
    const id = String(f.id);
    const name = String(f.name ?? '').trim();
    const lowerName = name.toLowerCase();
    const schemaType = String(f.schema?.type ?? '').toLowerCase();
    const schemaCustom = String(f.schema?.custom ?? '').toLowerCase();

    if (!foundSprint && schemaCustom.includes('gh-sprint')) {
      sprintFieldId = id;
      foundSprint = true;
    }

    if (schemaType === 'number' && /story\s*points?/i.test(name)) {
      const rank =
        lowerName === 'story points'
          ? 0
          : lowerName === 'story point estimate'
          ? 1
          : 2;
      spCandidates.push({ id, rank });
    }

    if (schemaCustom.includes('jpo-custom-field-baseline-start')) {
      startDateFieldId = id;
      foundBaselineStart = true;
    } else if (!foundBaselineStart && !foundStartByName && schemaType === 'date' && lowerName === 'start date') {
      startDateFieldId = id;
      foundStartByName = true;
    }

    if (!foundEpicLink && schemaCustom.includes('gh-epic-link')) {
      epicLinkFieldId = id;
      foundEpicLink = true;
    }

    if (
      !foundRequestType &&
      (schemaCustom.includes('vp-origin') || schemaCustom.includes('sd-customerrequesttype'))
    ) {
      requestTypeFieldId = id;
      foundRequestType = true;
    }

    if (/cmdb|insight|assets/i.test(schemaCustom) && !/sla|organization/i.test(schemaCustom)) {
      if (!seenAssets.has(id)) {
        seenAssets.add(id);
        assetFieldIds.push(id);
      }
    }
  }

  spCandidates.sort((a, b) => a.rank - b.rank);
  const storyPointsFieldIds: string[] = [];
  const seenSp = new Set<string>();
  for (const c of spCandidates) {
    if (!seenSp.has(c.id)) {
      seenSp.add(c.id);
      storyPointsFieldIds.push(c.id);
    }
  }
  if (!seenSp.has('customfield_10016')) {
    storyPointsFieldIds.push('customfield_10016');
  }

  return {
    sprintFieldId,
    storyPointsFieldId: storyPointsFieldIds[0],
    storyPointsFieldIds,
    startDateFieldId,
    epicLinkFieldId,
    requestTypeFieldId,
    assetFieldIds,
  };
}

export function buildAssetCreateAttributesPayload(
  input: CreateAssetInput,
  defs: AssetTypeAttributeDef[]
): Array<{ objectTypeAttributeId: string; objectAttributeValues: Array<{ value: string }> }> {
  const byAttrId = new Map<string, string[]>();
  const defById = new Map(defs.map((d) => [d.id, d]));

  const pushValues = (attrId: string, values: string[], multiValue: boolean) => {
    const clean = values.map((v) => v.trim()).filter(Boolean);
    if (clean.length === 0) return;
    if (!multiValue) {
      byAttrId.set(attrId, [clean[0]]);
      return;
    }
    const existing = byAttrId.get(attrId) ?? [];
    for (const v of clean) {
      if (!existing.includes(v)) existing.push(v);
    }
    byAttrId.set(attrId, existing);
  };

  const nameDef =
    defs.find((d) => d.name.toLowerCase() === 'name') ??
    defs.find((d) => d.required && d.kind === 'text');
  if (nameDef && input.label.trim()) {
    pushValues(nameDef.id, [input.label.trim()], false);
  }

  if (input.status) {
    const statusDef =
      defs.find((d) => d.name.toLowerCase() === 'status') ??
      defs.find((d) => d.kind === 'status');
    if (statusDef) {
      const statusLower = input.status.trim().toLowerCase();
      const matchedStatus = statusDef.statusOptions?.find(
        (st) => st.id === input.status || st.name.toLowerCase() === statusLower
      );
      pushValues(statusDef.id, [matchedStatus ? matchedStatus.id : input.status], false);
    }
  }

  if (input.ownerAccountId) {
    const ownerDef = defs.find(
      (d) => d.kind === 'user' || /owner|assigned.?user/i.test(d.name)
    );
    if (ownerDef) {
      pushValues(ownerDef.id, [input.ownerAccountId], ownerDef.multiValue);
    }
  }

  for (const item of input.attributes ?? []) {
    const def =
      (item.attributeId ? defById.get(item.attributeId) : undefined) ??
      defs.find((d) => d.name.toLowerCase() === item.name.toLowerCase());
    if (!def || !def.editable) continue;
    const rawList =
      item.rawValues && item.rawValues.length > 0
        ? item.rawValues
        : [item.rawValue ?? item.value];
    pushValues(def.id, rawList, def.multiValue);
  }

  for (const ref of input.references ?? []) {
    if (!ref.targetObjectId) continue;
    const def = defs.find(
      (d) =>
        d.kind === 'reference' &&
        d.editable &&
        d.name.toLowerCase() === ref.label.toLowerCase()
    );
    if (def) {
      pushValues(def.id, [ref.targetObjectId], def.multiValue);
    }
  }

  return Array.from(byAttrId.entries()).map(([objectTypeAttributeId, vals]) => ({
    objectTypeAttributeId,
    objectAttributeValues: vals.map((value) => ({ value })),
  }));
}

export function mapIssueType(name?: string): IssueTypeName {
  const trimmed = name?.trim() ?? '';
  if (!trimmed) return 'Task';

  const valid: IssueTypeName[] = [
    'Epic',
    'Story',
    'Task',
    'Bug',
    'Incident',
    'Service Request',
    'Change',
    'Subtask',
  ];
  const lower = trimmed.toLowerCase();
  const exact = valid.find((v) => v.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.includes('epic')) return 'Epic';
  if (lower === 'sub-task' || lower.startsWith('sub-') || lower.includes('subtask')) {
    return 'Subtask';
  }
  return trimmed;
}

function mapUser(raw: any): UserRef | undefined {
  const resolvedId = raw?.accountId ?? raw?.name ?? raw?.key;
  if (!raw || !resolvedId) return undefined;
  const accountId = String(resolvedId);
  return {
    accountId,
    displayName: String(raw.displayName ?? raw.name ?? raw.emailAddress ?? 'Unknown User'),
    emailAddress: raw.emailAddress ? String(raw.emailAddress) : undefined,
    avatarUrl: raw.avatarUrls?.['48x48'] ?? raw.avatarUrls?.['32x32'],
    avatarColor: pickAvatarColor(accountId),
  };
}

function extractErrorMessage(status: number, bodyText: string, endpointLabel?: string): string {
  const ctx = endpointLabel ? ` (${endpointLabel})` : '';
  try {
    const parsed = JSON.parse(bodyText);
    if (Array.isArray(parsed.errorMessages) && parsed.errorMessages.length > 0) {
      return `HTTP ${status}${ctx}: ${parsed.errorMessages.join('; ')}`;
    }
    if (parsed.message) {
      return `HTTP ${status}${ctx}: ${parsed.message}`;
    }
    if (parsed.errors && typeof parsed.errors === 'object') {
      const vals = Object.entries(parsed.errors).map(([k, v]) => `${k}: ${v}`);
      if (vals.length > 0) return `HTTP ${status}${ctx}: ${vals.join('; ')}`;
    }
  } catch {
    // ignore JSON parse failure
  }
  const plainDetail = bodyText.trim().replace(/\s+/g, ' ').slice(0, 160);
  const hasPlainDetail = plainDetail.length > 0 && !plainDetail.startsWith('<');
  if (status === 401) {
    return hasPlainDetail
      ? `Authentication failed (HTTP 401${ctx}): ${plainDetail}`
      : `Authentication failed (HTTP 401${ctx}). Verify your credentials (email + API token for Cloud, or Personal Access Token for Data Center).`;
  }
  if (status === 403) {
    return hasPlainDetail
      ? `Access denied (HTTP 403${ctx}): ${plainDetail}`
      : `Access denied (HTTP 403${ctx}). Your account lacks permission for this Jira resource.`;
  }
  if (status === 404) {
    return hasPlainDetail
      ? `Endpoint or resource not found (HTTP 404${ctx}): ${plainDetail}`
      : `Endpoint or resource not found (HTTP 404${ctx}). Check your Jira site URL.`;
  }
  if (status === 429) {
    return hasPlainDetail
      ? `Jira API rate limit reached (HTTP 429${ctx}): ${plainDetail}`
      : `Jira API rate limit reached (HTTP 429${ctx}). Please retry in a moment.`;
  }
  return `Jira API request failed (HTTP ${status}${ctx}): ${bodyText.slice(0, 200)}`;
}

const SERIAL_ATTR_REGEX = /serial|service.?tag|svc.?tag|s\/n|\bsn\b|asset.?tag|imei|barcode/i;

export function buildSerialAqlCandidates(
  query: string,
  discoveredAttrNames: string[],
  schemaId?: string
): string[] {
  const safe = query.trim().replace(/"/g, '\\"');
  if (!safe) return [];

  const prefix = schemaId ? `objectSchemaId = ${schemaId} AND ` : '';
  const candidates: string[] = [];
  const seen = new Set<string>();

  const push = (ql: string) => {
    if (!seen.has(ql)) {
      seen.add(ql);
      candidates.push(ql);
    }
  };

  for (const attrName of discoveredAttrNames) {
    const cleanAttr = attrName.replace(/"/g, '\\"');
    push(`${prefix}"${cleanAttr}" LIKE "${safe}"`);
  }

  for (const common of ['Serial Number', 'Serial', 'SerialNumber', 'Service Tag', 'Asset Tag']) {
    if (!discoveredAttrNames.some((n) => n.toLowerCase() === common.toLowerCase())) {
      push(`${prefix}"${common}" LIKE "${safe}"`);
    }
  }

  if (/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(safe)) {
    push(`${prefix}Key = "${safe.toUpperCase()}"`);
  }

  push(`${prefix}Name LIKE "${safe}"`);
  push(`${prefix}anyAttribute LIKE "${safe}"`);

  return candidates;
}

export function pickNonEmptyConfigString(...values: unknown[]): string {
  for (const val of values) {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed.length > 0) return trimmed;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return '';
}

export function applyGadgetConfigToJql(
  jql: string,
  config: Record<string, unknown>,
  kind: GadgetKind
): string {
  const trimmed = jql.trim();
  const isStatKind =
    kind === 'issue-stats' || kind === 'pie-chart' || kind === 'two-dimensional';
  const rawIncludeResolved = config?.includeResolvedIssues;
  const excludeResolved =
    rawIncludeResolved === false ||
    String(rawIncludeResolved ?? '').trim().toLowerCase() === 'false';

  if (!isStatKind || !excludeResolved || /\bresolution\b/i.test(trimmed)) {
    return trimmed;
  }

  if (!trimmed) {
    return 'resolution = Unresolved';
  }

  const orderMatch = /\s+(ORDER\s+BY\s+[\s\S]+)$/i.exec(trimmed);
  if (orderMatch) {
    const predicate = trimmed.slice(0, orderMatch.index).trim();
    const orderClause = orderMatch[1].trim();
    if (!predicate) {
      return `resolution = Unresolved ${orderClause}`;
    }
    return `(${predicate}) AND resolution = Unresolved ${orderClause}`;
  }

  return `(${trimmed}) AND resolution = Unresolved`;
}

function formatCustomStatValue(val: unknown): string[] {
  if (val === null || val === undefined || val === '') return ['None'];
  if (Array.isArray(val)) {
    const out = val
      .map((item) => {
        if (item === null || item === undefined) return '';
        if (typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          return String(obj.value ?? obj.name ?? obj.displayName ?? obj.label ?? '').trim();
        }
        return String(item).trim();
      })
      .filter(Boolean);
    return out.length > 0 ? out : ['None'];
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const str = String(obj.value ?? obj.name ?? obj.displayName ?? obj.label ?? '').trim();
    return [str || 'None'];
  }
  const str = String(val).trim();
  return [str || 'None'];
}

export function extractRawStatLabels(rawIssue: any, statType?: string): string[] {
  const fields = rawIssue?.fields ?? {};
  const rawKey = (statType ?? 'statuses').trim();
  const key = rawKey.toLowerCase();

  if (key.includes('assignee')) {
    return [
      fields.assignee?.displayName
        ? String(fields.assignee.displayName)
        : 'Unassigned',
    ];
  }
  if (key.includes('reporter')) {
    return [
      fields.reporter?.displayName ? String(fields.reporter.displayName) : 'Unknown',
    ];
  }
  if (key.includes('creator')) {
    return [
      fields.creator?.displayName
        ? String(fields.creator.displayName)
        : fields.reporter?.displayName
          ? String(fields.reporter.displayName)
          : 'Unknown',
    ];
  }
  if (key.includes('priorit')) {
    return [String(fields.priority?.name ?? 'Medium')];
  }
  if (key.includes('type')) {
    return [String(fields.issuetype?.name ?? 'Task')];
  }
  if (key.includes('project')) {
    return [String(fields.project?.key ?? fields.project?.name ?? 'Project')];
  }
  if (key.includes('resolution')) {
    return [String(fields.resolution?.name ?? 'Unresolved')];
  }
  if (key.includes('component')) {
    const comps: string[] = Array.isArray(fields.components)
      ? fields.components
          .map((c: any) => String(c?.name ?? '').trim())
          .filter(Boolean)
      : [];
    return comps.length > 0 ? comps : ['None'];
  }
  if (key.includes('label')) {
    const labels: string[] = Array.isArray(fields.labels)
      ? fields.labels.map((l: unknown) => String(l ?? '').trim()).filter(Boolean)
      : [];
    return labels.length > 0 ? labels : ['None'];
  }
  if (key.includes('fixfor') || key.includes('fixversion')) {
    const versions: string[] = Array.isArray(fields.fixVersions)
      ? fields.fixVersions
          .map((v: any) => String(v?.name ?? '').trim())
          .filter(Boolean)
      : [];
    return versions.length > 0 ? versions : ['None'];
  }
  if (key.includes('version')) {
    const versions: string[] = Array.isArray(fields.versions)
      ? fields.versions
          .map((v: any) => String(v?.name ?? '').trim())
          .filter(Boolean)
      : [];
    return versions.length > 0 ? versions : ['None'];
  }
  if (/^customfield_\d+$/i.test(rawKey)) {
    return formatCustomStatValue(fields[rawKey]);
  }
  return [String(fields.status?.name ?? 'To Do')];
}

export function aggregateRawIssuesByStat(
  rawIssues: any[],
  statType?: string
): DashboardStatBucket[] {
  const counts = new Map<string, number>();
  for (const raw of rawIssues) {
    const labels = extractRawStatLabels(raw, statType);
    for (const label of labels) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, value]) => ({ name, value }));
}

export function aggregateRawIssuesTwoDim(
  rawIssues: any[],
  xStatType?: string,
  yStatType?: string
): DashboardTwoDimData {
  const xTotalsMap = new Map<string, number>();
  const yTotalsMap = new Map<string, number>();
  const cells: Record<string, number> = {};

  for (const raw of rawIssues) {
    const xLabels = extractRawStatLabels(raw, xStatType ?? 'priorities');
    const yLabels = extractRawStatLabels(raw, yStatType ?? 'statuses');
    for (const xVal of xLabels) {
      xTotalsMap.set(xVal, (xTotalsMap.get(xVal) ?? 0) + 1);
    }
    for (const yVal of yLabels) {
      yTotalsMap.set(yVal, (yTotalsMap.get(yVal) ?? 0) + 1);
    }
    for (const yVal of yLabels) {
      for (const xVal of xLabels) {
        const key = `${yVal}|||${xVal}`;
        cells[key] = (cells[key] ?? 0) + 1;
      }
    }
  }

  const xKeys = Array.from(xTotalsMap.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([k]) => k);
  const yKeys = Array.from(yTotalsMap.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 25)
    .map(([k]) => k);

  return {
    xKeys,
    yKeys,
    xTotals: Object.fromEntries(xTotalsMap.entries()),
    yTotals: Object.fromEntries(yTotalsMap.entries()),
    cells,
  };
}

export function classifyGadgetKind(
  moduleKey?: string,
  uri?: string,
  title?: string,
  config?: Record<string, unknown>
): GadgetKind {
  const hay = `${moduleKey ?? ''} ${uri ?? ''} ${title ?? ''}`.toLowerCase();
  if (
    hay.includes('two-dimensional') ||
    hay.includes('2d') ||
    config?.xstattype ||
    config?.ystattype ||
    config?.xStatType ||
    config?.yStatType
  ) {
    return 'two-dimensional';
  }
  if (hay.includes('pie-chart') || hay.includes('piechart') || hay.includes('pie chart')) {
    return 'pie-chart';
  }
  if (hay.includes('created-vs-resolved') || hay.includes('createdvsresolved')) {
    return 'created-vs-resolved';
  }
  if (hay.includes('assigned-to-me') || hay.includes('assignedtome') || hay.includes('assigned to me')) {
    return 'assigned-to-me';
  }
  if (hay.includes('in-progress') || hay.includes('inprogress')) {
    return 'in-progress';
  }
  if (
    hay.includes('issue-statistics') ||
    hay.includes('stats-gadget') ||
    hay.includes('statistics') ||
    config?.statType ||
    config?.stattype
  ) {
    return 'issue-stats';
  }
  if (
    hay.includes('filter-results') ||
    hay.includes('filterresults') ||
    Boolean(pickNonEmptyConfigString(config?.filterId, config?.projectOrFilterId, config?.filter))
  ) {
    return 'filter-results';
  }
  if (hay.includes('text') || hay.includes('rich-text') || hay.includes('introduction')) {
    return 'text';
  }
  return 'generic';
}

function adfContainsMention(node: unknown, accountId?: string): boolean {
  if (!accountId || !node || typeof node !== 'object') return false;
  const candidate = node as { type?: unknown; attrs?: { id?: unknown }; content?: unknown[] };
  if (candidate.type === 'mention' && String(candidate.attrs?.id ?? '') === accountId) {
    return true;
  }
  if (Array.isArray(candidate.content)) {
    return candidate.content.some((child) => adfContainsMention(child, accountId));
  }
  return false;
}

export function mergeDeduplicatedIssues(groups: Issue[][]): Issue[] {
  const byKey = new Map<string, Issue>();
  for (const group of groups) {
    for (const issue of group) {
      const existing = byKey.get(issue.key);
      if (!existing) {
        byKey.set(issue.key, issue);
      } else {
        const mergedQueueIds = Array.from(
          new Set([...(existing.queueIds ?? []), ...(issue.queueIds ?? [])])
        );
        byKey.set(issue.key, {
          ...existing,
          watching: Boolean(existing.watching || issue.watching),
          mentionedMe: Boolean(existing.mentionedMe || issue.mentionedMe),
          queueIds: mergedQueueIds.length > 0 ? mergedQueueIds : undefined,
        });
      }
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(b.updated).getTime() - new Date(a.updated).getTime()
  );
}

function normalizeAssetId(val: unknown): string | undefined {
  if (val == null) return undefined;
  const trimmed = String(val).trim();
  if (!trimmed || trimmed === '0') return undefined;
  return trimmed;
}

export function buildReferenceAqlCandidates(
  req: AssetReferenceSearchRequest
): Array<{ qlQuery: string; fallbackOnEmpty?: boolean }> {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const isNumericId = (id?: string): id is string => Boolean(id && /^\d+$/.test(id.trim()));

  const refId = normalizeAssetId(req.referenceObjectTypeId);
  const refName = req.referenceObjectTypeName?.trim() || undefined;
  const refSchemaId = normalizeAssetId(req.referenceSchemaId);
  const fallbackSchemaId = normalizeAssetId(req.fallbackSchemaId);

  const descendantIds = Array.from(
    new Set(
      [refId, ...(req.descendantObjectTypeIds ?? [])]
        .map((id) => normalizeAssetId(id))
        .filter((id): id is string => Boolean(id))
    )
  );
  const allDescendantsNumeric =
    descendantIds.length > 1 && descendantIds.every((id) => isNumericId(id));

  const baseScopes: Array<{ scope: string; fallbackOnEmpty?: boolean }> = [];

  if (refId) {
    if (req.includeChildObjectTypes) {
      if (allDescendantsNumeric) {
        baseScopes.push({ scope: `objectTypeId IN (${descendantIds.join(', ')})` });
      }
      if (isNumericId(refId)) {
        baseScopes.push({ scope: `objectType IN objectTypeAndChildren(${refId.trim()})` });
      }
      if (refName) {
        if (isNumericId(refSchemaId)) {
          baseScopes.push({
            scope: `objectSchemaId = ${refSchemaId.trim()} AND objectType IN objectTypeAndChildren("${esc(refName)}")`,
          });
        } else {
          baseScopes.push({
            scope: `objectType IN objectTypeAndChildren("${esc(refName)}")`,
          });
        }
      }
      if (isNumericId(refId)) {
        baseScopes.push({ scope: `objectTypeId = ${refId.trim()}` });
      }
    } else {
      if (isNumericId(refId)) {
        baseScopes.push({ scope: `objectTypeId = ${refId.trim()}` });
      }
      if (refName) {
        if (isNumericId(refSchemaId)) {
          baseScopes.push({
            scope: `objectSchemaId = ${refSchemaId.trim()} AND objectType = "${esc(refName)}"`,
          });
        } else {
          baseScopes.push({ scope: `objectType = "${esc(refName)}"` });
        }
      }
      if (allDescendantsNumeric) {
        baseScopes.push({
          scope: `objectTypeId IN (${descendantIds.join(', ')})`,
          fallbackOnEmpty: true,
        });
      }
    }
  } else if (refName) {
    if (isNumericId(refSchemaId)) {
      baseScopes.push({
        scope: `objectSchemaId = ${refSchemaId.trim()} AND objectType = "${esc(refName)}"`,
      });
    }
    baseScopes.push({ scope: `objectType = "${esc(refName)}"` });
  } else if (isNumericId(refSchemaId)) {
    baseScopes.push({ scope: `objectSchemaId = ${refSchemaId.trim()}` });
  } else if (isNumericId(fallbackSchemaId)) {
    baseScopes.push({ scope: `objectSchemaId = ${fallbackSchemaId.trim()}` });
  } else {
    baseScopes.push({ scope: 'objectId > 0' });
  }

  if (baseScopes.length === 0) {
    if (isNumericId(refSchemaId)) {
      baseScopes.push({ scope: `objectSchemaId = ${refSchemaId.trim()}` });
    } else if (isNumericId(fallbackSchemaId)) {
      baseScopes.push({ scope: `objectSchemaId = ${fallbackSchemaId.trim()}` });
    } else {
      baseScopes.push({ scope: 'objectId > 0' });
    }
  }

  const rawFilter = req.referenceAql?.trim() ?? '';
  const usableFilter = rawFilter.length > 0 && !rawFilter.includes('${') ? rawFilter : '';

  const expandedScopes: Array<{
    scope: string;
    fallbackOnEmpty?: boolean;
    isErrorFallback?: boolean;
  }> = [];

  if (usableFilter) {
    for (const entry of baseScopes) {
      expandedScopes.push({
        scope: `(${entry.scope}) AND (${usableFilter})`,
        fallbackOnEmpty: entry.fallbackOnEmpty,
      });
    }
    for (const entry of baseScopes) {
      expandedScopes.push({
        scope: entry.scope,
        isErrorFallback: true,
      });
    }
  } else {
    expandedScopes.push(...baseScopes);
  }

  const q = req.searchQuery?.trim() ?? '';
  const candidates: Array<{ qlQuery: string; fallbackOnEmpty?: boolean }> = [];
  const seen = new Set<string>();

  const push = (qlQuery: string, fallbackOnEmpty?: boolean) => {
    if (!seen.has(qlQuery)) {
      seen.add(qlQuery);
      candidates.push(fallbackOnEmpty ? { qlQuery, fallbackOnEmpty: true } : { qlQuery });
    }
  };

  if (q) {
    const isKey = /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(q);
    for (const entry of expandedScopes) {
      if (isKey) {
        push(
          `(${entry.scope}) AND (Key = "${q.toUpperCase()}" OR label LIKE "${esc(q)}")`,
          entry.fallbackOnEmpty
        );
        push(`(${entry.scope}) AND Key = "${q.toUpperCase()}"`, entry.fallbackOnEmpty);
      }
      push(`(${entry.scope}) AND label LIKE "${esc(q)}"`, entry.fallbackOnEmpty);
      push(`(${entry.scope}) AND Name LIKE "${esc(q)}"`, entry.fallbackOnEmpty);
      push(
        `(${entry.scope}) AND anyAttribute LIKE "${esc(q)}"`,
        entry.isErrorFallback ? false : true
      );
    }
  } else {
    for (const entry of expandedScopes) {
      push(entry.scope, entry.fallbackOnEmpty);
    }
  }

  return candidates;
}

export function extractStatusTypesFromResponse(resp: any): AssetStatusOption[] {
  const list: any[] = Array.isArray(resp)
    ? resp
    : Array.isArray(resp?.values)
    ? resp.values
    : Array.isArray(resp?.statusTypes)
    ? resp.statusTypes
    : [];
  const out: AssetStatusOption[] = [];
  for (const s of list) {
    if (!s || s.id === undefined || s.id === null) continue;
    const id = String(s.id).trim();
    const name = String(s.name ?? s.displayName ?? '').trim();
    if (!id || !name) continue;
    const rawCat = s.category;
    const parsedCat =
      rawCat !== undefined && rawCat !== null && rawCat !== '' && Number.isFinite(Number(rawCat))
        ? Number(rawCat)
        : undefined;
    const objectSchemaId = normalizeAssetId(s.objectSchemaId);
    out.push({
      id,
      name,
      ...(parsedCat !== undefined ? { category: parsedCat } : {}),
      ...(objectSchemaId ? { objectSchemaId } : {}),
    });
  }
  return out;
}

export function parseAllowedStatusIds(raw: any): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (val: unknown) => {
    if (val === undefined || val === null) return;
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      add(obj.id ?? obj.value ?? obj.name);
      return;
    }
    const str = String(val).trim();
    if (!str) return;
    if (str.includes(',')) {
      for (const part of str.split(',')) {
        const clean = part.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
      return;
    }
    if (!seen.has(str)) {
      seen.add(str);
      out.push(str);
    }
  };

  if (Array.isArray(raw?.typeValueMulti)) {
    for (const item of raw.typeValueMulti) add(item);
  }
  if (out.length === 0 && raw?.typeValue !== undefined && raw?.typeValue !== null) {
    add(raw.typeValue);
  }
  return out;
}

export function mergeStatusTypeCatalogs(
  globalTypes: AssetStatusOption[],
  schemaTypes: AssetStatusOption[],
  observedTypes: AssetStatusOption[] = [],
  schemaId?: string
): AssetStatusOption[] {
  const byId = new Map<string, AssetStatusOption>();
  for (const st of globalTypes) {
    if (!st.objectSchemaId || (schemaId && st.objectSchemaId === schemaId)) {
      byId.set(st.id, st);
    }
  }
  for (const st of schemaTypes) {
    byId.set(st.id, st);
  }
  for (const st of observedTypes) {
    if (!byId.has(st.id)) {
      byId.set(st.id, st);
    }
  }
  return Array.from(byId.values());
}

export function mapJiraAttributeDef(
  raw: any,
  objectTypeId: string,
  statusTypes: AssetStatusOption[] = []
): AssetTypeAttributeDef {
  const name = String(raw.name ?? `Attribute ${raw.id ?? ''}`);
  const rawType = Number(raw.type ?? 0);
  const rawTypeStr = String(raw.type ?? '').trim().toLowerCase();
  const defaultTypeId = Number(raw.defaultType?.id ?? raw.defaultTypeId ?? 0);
  const defaultTypeName = String(raw.defaultType?.name ?? '').trim().toLowerCase();
  const explicitRefTypeId =
    normalizeAssetId(raw.referenceObjectTypeId) ?? normalizeAssetId(raw.referenceObjectType?.id);

  let kind: AssetAttributeKind = 'text';
  if (
    rawType === 1 ||
    rawTypeStr === 'object' ||
    Boolean(explicitRefTypeId)
  ) {
    kind = 'reference';
  } else if (rawType === 2) kind = 'user';
  else if (rawType === 7 || rawTypeStr === 'status') kind = 'status';
  else if (rawType === 0) {
    if (defaultTypeId === 1 || defaultTypeId === 3) kind = 'number';
    else if (defaultTypeId === 2) kind = 'boolean';
    else if (
      defaultTypeId === 6 ||
      defaultTypeName === 'date_time' ||
      defaultTypeName === 'datetime' ||
      defaultTypeName === 'date time'
    ) {
      kind = 'datetime';
    } else if (defaultTypeId === 4 || defaultTypeName === 'date') {
      kind = 'date';
    } else if (defaultTypeId === 5) {
      kind = defaultTypeName.includes('date') ? 'datetime' : 'text';
    } else if (defaultTypeId === 7) kind = 'url';
    else if (defaultTypeId === 8) kind = 'email';
    else if (defaultTypeId === 9) kind = 'textarea';
    else if (defaultTypeId === 10) kind = 'select';
  }

  const systemReadOnlyNames = ['key', 'created', 'updated'];
  const isSystemReadOnlyName = systemReadOnlyNames.includes(name.toLowerCase());
  const isLabelAttr = name.toLowerCase() === 'name' || raw.label === true;
  const isInheritedAttr = raw.inherited === true;
  const editable =
    !isSystemReadOnlyName &&
    (isLabelAttr ||
      (raw.system !== true && (raw.editable !== false || isInheritedAttr)));

  const options =
    typeof raw.options === 'string' && raw.options.trim().length > 0
      ? raw.options
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean)
      : Array.isArray(raw.options)
      ? raw.options.map(String)
      : undefined;

  let statusOptions: AssetStatusOption[] | undefined;
  if (kind === 'status' && statusTypes.length > 0) {
    const allowedIds = parseAllowedStatusIds(raw);
    if (allowedIds.length > 0) {
      const byId = new Map(statusTypes.map((st) => [st.id, st]));
      const resolvedById = allowedIds
        .map((id) => byId.get(id))
        .filter((st): st is AssetStatusOption => Boolean(st));
      if (resolvedById.length > 0) {
        statusOptions = resolvedById;
      } else {
        const allowedLower = allowedIds.map((id) => id.toLowerCase());
        const byName = statusTypes.filter((st) => allowedLower.includes(st.name.toLowerCase()));
        statusOptions = byName.length > 0 ? byName : statusTypes;
      }
    } else {
      statusOptions = statusTypes;
    }
  }

  const maxCardinality = Number(raw.maximumCardinality ?? 1);
  const referenceObjectTypeId =
    kind === 'reference' ? explicitRefTypeId ?? normalizeAssetId(raw.typeValue) : undefined;
  const referenceObjectTypeName =
    kind === 'reference' && raw.referenceObjectType?.name
      ? String(raw.referenceObjectType.name)
      : undefined;
  const referenceSchemaId =
    kind === 'reference' ? normalizeAssetId(raw.referenceObjectType?.objectSchemaId) : undefined;
  const includeChildObjectTypes =
    kind === 'reference' && raw.includeChildObjectTypes === true ? true : undefined;
  const rawAql = kind === 'reference' ? raw.qlQuery ?? raw.iql : undefined;
  const referenceAql =
    typeof rawAql === 'string' && rawAql.trim().length > 0 ? rawAql.trim() : undefined;

  return {
    id: String(raw.id),
    objectTypeId: String(raw.objectType?.id ?? objectTypeId),
    name,
    description: raw.description ? String(raw.description) : undefined,
    kind,
    editable,
    required: Number(raw.minimumCardinality ?? 0) >= 1,
    multiValue: maxCardinality === -1 || maxCardinality > 1,
    options,
    statusOptions,
    referenceObjectTypeId,
    referenceObjectTypeName,
    referenceSchemaId,
    includeChildObjectTypes,
    referenceAql,
  };
}

export class JiraCloudClient {
  private readonly authType: JiraAuthType;
  private readonly siteUrl: string;
  private readonly authHeader: string;
  private readonly fetchFn: typeof fetch;
  private cloudId?: string;
  private assetsWorkspaceId?: string;
  private attributeNameById = new Map<string, string>();
  private attributeKindById = new Map<string, AssetAttributeKind>();
  private serialAttrNamesBySchema = new Map<string, string[]>();
  private allSerialAttrNames = new Set<string>();
  private globalStatusTypesCache: AssetStatusOption[] | null = null;
  private schemaStatusTypesCache = new Map<string, AssetStatusOption[]>();
  private statusTypeById = new Map<string, AssetStatusOption>();
  private missingStatusTypeIds = new Set<string>();
  private observedStatusTypesBySchema = new Map<string, Map<string, AssetStatusOption>>();
  private objectTypeSchemaById = new Map<string, string>();
  private objectTypeAttrsCache = new Map<string, AssetTypeAttributeDef[]>();
  private issueLinkTypesCache: IssueLinkTypeOption[] | null = null;
  private createMetaIssueTypesCache = new Map<string, CreateMetaIssueType[]>();
  private createMetaFieldsCache = new Map<string, IssueDetailField[]>();
  private serviceDeskRequestTypesCache = new Map<string, JsmRequestTypeOption[]>();
  private cachedAccountId?: string;
  private discoveredFields: DiscoveredJiraFields | null = null;
  private discoveredFieldsPromise: Promise<DiscoveredJiraFields> | null = null;

  constructor(creds: JiraClientCredentials) {
    this.authType = creds.authType === 'datacenter-pat' ? 'datacenter-pat' : 'cloud-basic';
    this.siteUrl = normalizeSiteUrl(creds.siteUrl, this.authType === 'datacenter-pat');
    this.fetchFn = creds.fetchImpl ?? fetch;
    if (this.authType === 'datacenter-pat') {
      this.authHeader = `Bearer ${creds.apiToken.trim()}`;
    } else {
      const tokenB64 = Buffer.from(`${creds.email.trim()}:${creds.apiToken}`, 'utf8').toString('base64');
      this.authHeader = `Basic ${tokenB64}`;
    }
    this.cloudId = creds.cloudId;
    this.assetsWorkspaceId = creds.assetsWorkspaceId;
  }

  private get isDataCenter(): boolean {
    return this.authType === 'datacenter-pat';
  }

  private resolveRestPath(apiPath: string): string {
    if (this.isDataCenter && apiPath.startsWith('/rest/api/3/')) {
      return `/rest/api/2/${apiPath.slice('/rest/api/3/'.length)}`;
    }
    return apiPath;
  }

  private formatRichTextPayload(text: string, adf?: AdfDocument): unknown {
    if (this.isDataCenter) return text;
    return adf ?? textToAdf(text);
  }

  private userRefPayload(id: string): Record<string, string> {
    return this.isDataCenter ? { name: id } : { accountId: id };
  }

  private async requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
    let endpointLabel = url;
    try {
      endpointLabel = new URL(url).pathname;
    } catch {
      // keep raw
    }

    const method = (init.method ?? 'GET').toUpperCase();
    const isIdempotent =
      method === 'GET' ||
      (method === 'POST' &&
        (endpointLabel.endsWith('/search/jql') ||
          endpointLabel.endsWith('/rest/api/2/search') ||
          endpointLabel.includes('/object/aql')));

    for (let attempt = 0; attempt <= 3; attempt++) {
      const res = await this.fetchFn(url, {
        ...init,
        credentials: 'omit',
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: this.authHeader,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Atlassian-Token': 'no-check',
          'User-Agent': 'JIRA-Desktop/1.0',
          ...(init.headers ?? {}),
        },
      });

      const shouldRetry =
        attempt < 3 &&
        (res.status === 429 ||
          (isIdempotent && (res.status === 502 || res.status === 503 || res.status === 504)));

      if (shouldRetry) {
        const retryAfter =
          typeof res.headers?.get === 'function' ? res.headers.get('retry-after') : null;
        await res.text().catch(() => '');
        const delayMs = computeRetryDelayMs(attempt, retryAfter);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      const text = await res.text();
      if (!res.ok) {
        throw new Error(extractErrorMessage(res.status, text, endpointLabel));
      }
      if (!text) return {} as T;
      return JSON.parse(text) as T;
    }

    throw new Error(`Jira API request failed (${endpointLabel})`);
  }

  async ensureDiscoveredFields(): Promise<DiscoveredJiraFields> {
    if (this.discoveredFields) return this.discoveredFields;
    if (this.discoveredFieldsPromise) return this.discoveredFieldsPromise;

    this.discoveredFieldsPromise = (async () => {
      try {
        const rawFields = await this.requestSite<any[]>('/rest/api/3/field');
        const discovered = discoverFieldsFromCatalog(rawFields);
        this.discoveredFields = discovered;
        return discovered;
      } catch {
        const fallback = { ...DEFAULT_DISCOVERED_FIELDS };
        this.discoveredFields = fallback;
        return fallback;
      } finally {
        this.discoveredFieldsPromise = null;
      }
    })();

    return this.discoveredFieldsPromise;
  }

  private async requestSite<T>(path: string, init: RequestInit = {}): Promise<T> {
    const resolved = this.resolveRestPath(path);
    return this.requestJson<T>(`${this.siteUrl}${resolved}`, init);
  }

  getDiscoveredMetadata(): { cloudId?: string; assetsWorkspaceId?: string } {
    return {
      cloudId: this.cloudId,
      assetsWorkspaceId: this.assetsWorkspaceId,
    };
  }

  private async discoverMetadata(): Promise<{ cloudId?: string; assetsWorkspaceId?: string }> {
    if (this.isDataCenter) {
      return {
        cloudId: this.cloudId,
        assetsWorkspaceId: this.assetsWorkspaceId,
      };
    }

    if (!this.cloudId) {
      try {
        const tenant = await this.requestSite<{ cloudId?: string }>('/_edge/tenant_info');
        if (tenant?.cloudId) this.cloudId = tenant.cloudId;
      } catch {
        // Optional endpoint
      }
    }

    if (!this.assetsWorkspaceId) {
      try {
        const wsResp = await this.requestSite<{ values?: Array<{ workspaceId: string }> }>(
          '/rest/servicedeskapi/assets/workspace'
        );
        const firstId = wsResp?.values?.[0]?.workspaceId;
        if (firstId) this.assetsWorkspaceId = firstId;
      } catch {
        // JSM Assets may not be enabled on all sites
      }
    }

    return { cloudId: this.cloudId, assetsWorkspaceId: this.assetsWorkspaceId };
  }

  private async requestAssets<T>(workspaceId: string, path: string, init: RequestInit = {}): Promise<T> {
    const primaryUrl = `https://api.atlassian.com/jsm/assets/workspace/${workspaceId}/v1${path}`;
    try {
      return await this.requestJson<T>(primaryUrl, init);
    } catch (err) {
      if (this.cloudId) {
        const fallbackUrl = `https://api.atlassian.com/ex/jira/${this.cloudId}/jsm/assets/workspace/${workspaceId}/v1${path}`;
        return await this.requestJson<T>(fallbackUrl, init);
      }
      throw err;
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const warnings: string[] = [];
    try {
      const meRaw = await this.requestSite<any>('/rest/api/3/myself');
      const user = mapUser(meRaw);
      if (user?.accountId) {
        this.cachedAccountId = user.accountId;
      }
      const meta = await this.discoverMetadata();

      let projectCount = 0;
      let boardCount = 0;
      let serviceDeskCount = 0;
      let assetSchemaCount = 0;

      try {
        if (this.isDataCenter) {
          const proj = await this.requestSite<any[]>('/rest/api/2/project');
          projectCount = Array.isArray(proj) ? proj.length : 0;
        } else {
          const proj = await this.requestSite<any>('/rest/api/3/project/search?maxResults=50');
          projectCount = Array.isArray(proj.values) ? proj.values.length : 0;
        }
      } catch (e: any) {
        warnings.push(`Projects check: ${e.message}`);
      }

      try {
        const boards = await this.requestSite<any>('/rest/agile/1.0/board?maxResults=50');
        boardCount = Array.isArray(boards.values) ? boards.values.length : 0;
      } catch {
        warnings.push('Jira Software Agile API unavailable or no boards found.');
      }

      try {
        const desks = await this.requestSite<any>('/rest/servicedeskapi/servicedesk');
        serviceDeskCount = Array.isArray(desks.values) ? desks.values.length : 0;
      } catch {
        warnings.push('JSM Service Desk API unavailable on this site.');
      }

      if (meta.assetsWorkspaceId) {
        try {
          const schemas = await this.requestAssets<any>(meta.assetsWorkspaceId, '/objectschema/list');
          assetSchemaCount = Array.isArray(schemas.values) ? schemas.values.length : 0;
        } catch (e: any) {
          warnings.push(`Assets schema discovery warning: ${e.message}`);
        }
      } else {
        warnings.push('No JSM Assets workspace detected (Assets module optional).');
      }

      return {
        ok: true,
        user,
        cloudId: meta.cloudId,
        assetsWorkspaceId: meta.assetsWorkspaceId,
        projectCount,
        boardCount,
        serviceDeskCount,
        assetSchemaCount,
        warnings,
      };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message ?? 'Failed to connect to Jira Cloud.',
      };
    }
  }

  private normalizeIssue(raw: any, currentAccountId?: string): Issue {
    const fields = raw.fields ?? {};
    const statusRaw = fields.status ?? {};
    const status: IssueStatus = {
      id: String(statusRaw.id ?? '1'),
      name: String(statusRaw.name ?? 'To Do'),
      category: mapStatusCategory(statusRaw.statusCategory?.key),
    };

    const reporter = mapUser(fields.reporter) ?? {
      accountId: 'unknown',
      displayName: 'System',
      avatarColor: '#64748B',
    };

    const commentsRaw: any[] = fields.comment?.comments ?? [];
    const comments: IssueComment[] = commentsRaw.map((c) => ({
      id: String(c.id),
      author: mapUser(c.author) ?? reporter,
      bodyAdf: typeof c.body === 'object' && c.body !== null ? c.body : undefined,
      bodyText: adfToPlainText(c.body),
      created: String(c.created ?? new Date().toISOString()),
      isInternal:
        c.jsdPublic === false ||
        c.public === false ||
        (Array.isArray(c.properties) &&
          c.properties.some(
            (p: any) => p?.key === 'sd.public.comment' && p?.value?.internal === true
          )),
    }));

    const worklogsRaw: any[] = fields.worklog?.worklogs ?? [];
    const worklogs: WorklogEntry[] = worklogsRaw.map((w) => ({
      id: String(w.id),
      author: mapUser(w.author) ?? reporter,
      timeSpentSeconds: Number(w.timeSpentSeconds ?? 0),
      timeSpentLabel: String(w.timeSpent ?? `${Math.round((w.timeSpentSeconds ?? 0) / 60)}m`),
      started: String(w.started ?? w.created ?? new Date().toISOString()),
      comment: adfToPlainText(w.comment) || 'Logged time',
    }));

    const subtasksRaw: any[] = fields.subtasks ?? [];
    const subtasks: SubtaskRef[] = subtasksRaw.map((s) => ({
      id: String(s.id),
      key: String(s.key),
      summary: String(s.fields?.summary ?? ''),
      status: {
        id: String(s.fields?.status?.id ?? '1'),
        name: String(s.fields?.status?.name ?? 'To Do'),
        category: mapStatusCategory(s.fields?.status?.statusCategory?.key),
      },
      assignee: mapUser(s.fields?.assignee),
    }));

    const issueLinksRaw: any[] = fields.issuelinks ?? [];
    const issueLinks: IssueLink[] = issueLinksRaw
      .map((link) => {
        const isOutward = Boolean(link.outwardIssue);
        const target = isOutward ? link.outwardIssue : link.inwardIssue;
        if (!target) return null;
        return {
          id: String(link.id),
          type: String(isOutward ? link.type?.outward ?? 'relates to' : link.type?.inward ?? 'relates to'),
          direction: isOutward ? 'outward' : 'inward',
          issueKey: String(target.key),
          summary: String(target.fields?.summary ?? ''),
          status: {
            id: String(target.fields?.status?.id ?? '1'),
            name: String(target.fields?.status?.name ?? 'To Do'),
            category: mapStatusCategory(target.fields?.status?.statusCategory?.key),
          },
        } satisfies IssueLink;
      })
      .filter((x): x is IssueLink => x !== null);

    const df = this.discoveredFields ?? DEFAULT_DISCOVERED_FIELDS;
    const rawSprintVal = fields[df.sprintFieldId] ?? fields.customfield_10020;
    const activeSprintRaw = Array.isArray(rawSprintVal)
      ? rawSprintVal.find((sp: any) => sp.state === 'active') ?? rawSprintVal[0]
      : rawSprintVal && typeof rawSprintVal === 'object'
      ? rawSprintVal
      : undefined;

    const legacyEpicField = fields[df.epicLinkFieldId] ?? fields.customfield_10014;
    const epicKey =
      typeof fields.parent?.key === 'string' &&
      (fields.parent?.fields?.issuetype?.hierarchyLevel === 1 ||
        String(fields.parent?.fields?.issuetype?.name ?? '')
          .toLowerCase()
          .includes('epic'))
        ? fields.parent.key
        : typeof legacyEpicField === 'string'
        ? legacyEpicField
        : undefined;

    const mentionedMe = currentAccountId
      ? adfContainsMention(fields.description, currentAccountId) ||
        commentsRaw.some((c) => adfContainsMention(c.body, currentAccountId))
      : false;

    const components = Array.isArray(fields.components)
      ? fields.components.map((c: any) => String(c.name ?? c.id)).filter(Boolean)
      : undefined;

    const resolution = fields.resolution?.name ? String(fields.resolution.name) : undefined;
    const resolutionDate = fields.resolutiondate ? String(fields.resolutiondate) : undefined;
    const environment = fields.environment
      ? adfToPlainText(fields.environment) ||
        (typeof fields.environment === 'string' ? fields.environment : undefined)
      : undefined;

    const attachments: IssueAttachment[] | undefined = Array.isArray(fields.attachment)
      ? fields.attachment.map((att: any) => mapJiraAttachment(att))
      : undefined;

    let requestType: string | undefined;
    let serviceDeskId: string | undefined;
    const candidateReqField = fields[df.requestTypeFieldId] ?? fields.customfield_10010;
    const jsmReq = candidateReqField?.requestType
      ? candidateReqField
      : Object.values(fields).find(
          (v: any) => v && typeof v === 'object' && v.requestType?.name
        );
    if (jsmReq && typeof jsmReq === 'object') {
      if ((jsmReq as any).requestType?.name) {
        requestType = String((jsmReq as any).requestType.name);
      }
      if ((jsmReq as any).requestType?.serviceDeskId) {
        serviceDeskId = String((jsmReq as any).requestType.serviceDeskId);
      } else if ((jsmReq as any).serviceDeskId) {
        serviceDeskId = String((jsmReq as any).serviceDeskId);
      }
    }

    let storyPoints: number | undefined;
    for (const spFieldId of df.storyPointsFieldIds) {
      if (typeof fields[spFieldId] === 'number') {
        storyPoints = fields[spFieldId];
        break;
      }
    }

    const rawStartDate = fields[df.startDateFieldId] ?? fields.customfield_10015;

    const linkedAssetIdsSet = new Set<string>();
    let assetFieldKey: string | undefined;
    const extractIdsFromArray = (fieldKey: string, val: unknown) => {
      if (!Array.isArray(val)) return;
      let matched = false;
      for (const item of val) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, any>;
        const rawId =
          obj.objectId !== undefined
            ? String(obj.objectId)
            : typeof obj.id === 'string' && obj.id.includes(':')
            ? obj.id.split(':').pop() ?? ''
            : obj.objectKey && obj.id !== undefined
            ? String(obj.id)
            : '';
        if (rawId.trim()) {
          linkedAssetIdsSet.add(rawId.trim());
          matched = true;
        }
      }
      if (matched && !assetFieldKey) {
        assetFieldKey = fieldKey;
      }
    };

    for (const key of df.assetFieldIds) {
      if (key in fields) {
        if (!assetFieldKey) assetFieldKey = key;
        extractIdsFromArray(key, fields[key]);
      }
    }
    for (const [key, val] of Object.entries(fields)) {
      if (!key.startsWith('customfield_')) continue;
      if (Array.isArray(val) && val.some((x: any) => x && typeof x === 'object' && (x.objectId !== undefined || (x.objectKey && x.id !== undefined)))) {
        extractIdsFromArray(key, val);
      }
    }

    const originalEstimateSeconds =
      typeof fields.timetracking?.originalEstimateSeconds === 'number'
        ? fields.timetracking.originalEstimateSeconds
        : undefined;
    const remainingEstimateSeconds =
      typeof fields.timetracking?.remainingEstimateSeconds === 'number'
        ? fields.timetracking.remainingEstimateSeconds
        : undefined;

    return {
      id: String(raw.id),
      key: String(raw.key),
      projectKey: String(fields.project?.key ?? String(raw.key).split('-')[0]),
      summary: String(fields.summary ?? ''),
      descriptionAdf:
        typeof fields.description === 'object' && fields.description !== null
          ? fields.description
          : undefined,
      descriptionText: adfToPlainText(fields.description),
      status,
      priority: mapPriority(fields.priority?.name),
      issueType: mapIssueType(fields.issuetype?.name),
      assignee: mapUser(fields.assignee),
      reporter,
      labels: Array.isArray(fields.labels) ? fields.labels.map(String) : [],
      created: String(fields.created ?? new Date().toISOString()),
      updated: String(fields.updated ?? new Date().toISOString()),
      startDate: rawStartDate ? String(rawStartDate) : undefined,
      dueDate: fields.duedate ? String(fields.duedate) : undefined,
      storyPoints,
      sprintId: activeSprintRaw?.id ? String(activeSprintRaw.id) : undefined,
      epicKey,
      linkedAssetIds: Array.from(linkedAssetIdsSet),
      assetFieldKey,
      comments,
      worklogs,
      subtasks,
      issueLinks,
      history: [],
      serviceDeskId,
      requestType,
      components: components && components.length > 0 ? components : undefined,
      resolution,
      resolutionDate,
      environment: environment || undefined,
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
      originalEstimateSeconds,
      remainingEstimateSeconds,
      watching: Boolean(fields.watches?.isWatching),
      watchersCount:
        typeof fields.watches?.watchCount === 'number' ? fields.watches.watchCount : undefined,
      mentionedMe,
    };
  }

  private getDefaultIssueFields(df: DiscoveredJiraFields): string[] {
    return Array.from(
      new Set([
        'summary',
        'description',
        'status',
        'priority',
        'issuetype',
        'assignee',
        'reporter',
        'project',
        'labels',
        'created',
        'updated',
        'duedate',
        'comment',
        'worklog',
        'subtasks',
        'issuelinks',
        'parent',
        'watches',
        'components',
        'resolution',
        'resolutiondate',
        'attachment',
        'timetracking',
        'environment',
        df.requestTypeFieldId,
        df.epicLinkFieldId,
        df.startDateFieldId,
        ...df.storyPointsFieldIds,
        df.sprintFieldId,
        ...df.assetFieldIds,
      ])
    );
  }

  async searchIssuesPage(
    jql: string,
    maxResults = 100,
    currentAccountId?: string,
    initialPageToken?: string
  ): Promise<{ issues: Issue[]; nextPageToken?: string; isLast: boolean }> {
    const df = await this.ensureDiscoveredFields();
    const collected: Issue[] = [];
    let nextPageToken: string | undefined = initialPageToken;
    let isLast = true;
    let guard = 0;
    const boundedJql = ensureBoundedJql(jql);
    const dynamicFields = this.getDefaultIssueFields(df);

    if (this.isDataCenter) {
      let startAt = initialPageToken ? Math.max(Number(initialPageToken) || 0, 0) : 0;
      let total = 0;

      do {
        const batchSize = Math.min(maxResults - collected.length, 100);
        const resp = await this.requestSite<{
          issues?: any[];
          total?: number;
          startAt?: number;
          maxResults?: number;
        }>('/rest/api/2/search', {
          method: 'POST',
          body: JSON.stringify({
            jql: boundedJql,
            startAt,
            maxResults: batchSize,
            fields: dynamicFields,
          }),
        });

        const batch = Array.isArray(resp.issues)
          ? resp.issues.map((item) => this.normalizeIssue(item, currentAccountId))
          : [];
        collected.push(...batch);
        total = Number(resp.total ?? collected.length);
        startAt += batch.length;
        isLast = batch.length === 0 || startAt >= total;
        guard++;
      } while (!isLast && collected.length < maxResults && guard < 6);

      return {
        issues: collected,
        nextPageToken: isLast ? undefined : String(startAt),
        isLast,
      };
    }

    do {
      const body: Record<string, unknown> = {
        jql: boundedJql,
        maxResults: Math.min(maxResults - collected.length, 100),
        fields: dynamicFields,
      };
      if (nextPageToken) body.nextPageToken = nextPageToken;

      const resp = await this.requestSite<{
        issues?: any[];
        nextPageToken?: string;
        isLast?: boolean;
      }>('/rest/api/3/search/jql', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      const batch = Array.isArray(resp.issues)
        ? resp.issues.map((item) => this.normalizeIssue(item, currentAccountId))
        : [];
      collected.push(...batch);
      isLast = Boolean(resp.isLast) || !resp.nextPageToken;
      nextPageToken = isLast ? undefined : resp.nextPageToken;
      guard++;
    } while (nextPageToken && collected.length < maxResults && guard < 6);

    return {
      issues: collected,
      nextPageToken,
      isLast: isLast || !nextPageToken,
    };
  }

  async searchIssues(jql: string, maxResults = 100, currentAccountId?: string): Promise<Issue[]> {
    const res = await this.searchIssuesPage(jql, maxResults, currentAccountId);
    return res.issues;
  }

  async getTransitions(issueKey: string): Promise<IssueTransitionOption[]> {
    const resp = await this.requestSite<{ transitions?: any[] }>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions?expand=transitions.fields`
    );
    return (resp.transitions ?? []).map((t) => {
      const rawFields = t.fields && typeof t.fields === 'object' ? t.fields : {};
      const parsedFields: IssueDetailField[] = Object.entries(rawFields)
        .filter(([key]) => key !== 'comment')
        .map(([key, meta]) => parseJiraFieldMetadata(key, meta as Record<string, any>))
        .sort((a, b) => {
          if (a.required !== b.required) return a.required ? -1 : 1;
          if (a.key === 'resolution') return -1;
          if (b.key === 'resolution') return 1;
          return a.name.localeCompare(b.name);
        });

      return {
        id: String(t.id),
        name: String(t.name),
        toStatus: {
          id: String(t.to?.id ?? t.id),
          name: String(t.to?.name ?? t.name),
          category: mapStatusCategory(t.to?.statusCategory?.key),
        },
        hasScreen: Boolean(t.hasScreen) || parsedFields.length > 0,
        fields: parsedFields.length > 0 ? parsedFields : undefined,
      };
    });
  }

  async transitionIssue(
    issueKey: string,
    transitionId: string,
    fields?: Record<string, unknown>,
    comment?: string
  ): Promise<void> {
    const payload: Record<string, unknown> = {
      transition: { id: transitionId },
    };
    if (fields && Object.keys(fields).length > 0) {
      payload.fields = fields;
    }
    if (comment && comment.trim()) {
      payload.update = {
        comment: [{ add: { body: this.formatRichTextPayload(comment.trim()) } }],
      };
    }

    await this.requestSite(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async createIssue(input: CreateIssueInput): Promise<Issue> {
    const df = await this.ensureDiscoveredFields();
    const fields: Record<string, unknown> = {
      project: { key: input.projectKey },
      issuetype: input.issueTypeId ? { id: input.issueTypeId } : { name: input.issueType },
      summary: input.summary,
      description: this.formatRichTextPayload(input.descriptionText),
      priority: { name: input.priority },
      labels: input.labels,
    };
    if (input.assigneeAccountId) {
      fields.assignee = this.userRefPayload(input.assigneeAccountId);
    }
    if (input.dueDate) {
      fields.duedate = input.dueDate;
    }
    if (input.epicKey) {
      fields.parent = { key: input.epicKey };
    }

    const optionalKeys: string[] = [];
    if (input.reporterAccountId) {
      fields.reporter = this.userRefPayload(input.reporterAccountId);
      optionalKeys.push('reporter');
    }
    if (input.requestTypeId && df.requestTypeFieldId) {
      fields[df.requestTypeFieldId] = input.requestTypeId;
      optionalKeys.push(df.requestTypeFieldId);
    }
    if (input.storyPoints !== undefined && Number.isFinite(input.storyPoints)) {
      fields[df.storyPointsFieldId] = input.storyPoints;
      optionalKeys.push(df.storyPointsFieldId);
    }
    if (input.linkedAssetIds.length > 0 && df.assetFieldIds[0]) {
      const assetKey = df.assetFieldIds[0];
      fields[assetKey] = input.linkedAssetIds.map((id) =>
        this.assetsWorkspaceId
          ? {
              workspaceId: this.assetsWorkspaceId,
              id: `${this.assetsWorkspaceId}:${id}`,
              objectId: id,
            }
          : { objectId: id }
      );
      optionalKeys.push(assetKey);
    }
    if (input.customFields && typeof input.customFields === 'object') {
      for (const [k, v] of Object.entries(input.customFields)) {
        if (
          !k ||
          k === 'project' ||
          k === 'issuetype' ||
          k === 'summary' ||
          v === undefined ||
          v === null ||
          v === ''
        ) {
          continue;
        }
        fields[k] = v;
      }
    }

    let created: { id: string; key: string };
    try {
      created = await this.requestSite<{ id: string; key: string }>('/rest/api/3/issue', {
        method: 'POST',
        body: JSON.stringify({ fields }),
      });
    } catch (err: any) {
      if (optionalKeys.length > 0 && String(err?.message ?? '').includes('HTTP 400')) {
        for (const key of optionalKeys) {
          delete fields[key];
        }
        created = await this.requestSite<{ id: string; key: string }>('/rest/api/3/issue', {
          method: 'POST',
          body: JSON.stringify({ fields }),
        });
      } else {
        throw err;
      }
    }

    if (input.sprintId) {
      await this.moveIssuesToSprint(input.sprintId, [created.key]).catch(() => {});
    }

    const fetched = await this.searchIssues(`key = "${created.key}"`, 1);
    if (fetched.length > 0) return fetched[0];

    throw new Error(`Issue ${created.key} created but could not be reloaded.`);
  }

  async updateIssue(issueKey: string, patch: Partial<Issue>): Promise<void> {
    const df = await this.ensureDiscoveredFields();
    const fields: Record<string, unknown> = {};
    if (patch.summary !== undefined) fields.summary = patch.summary;
    if (patch.descriptionAdf !== undefined) {
      fields.description = this.isDataCenter
        ? adfToPlainText(patch.descriptionAdf)
        : patch.descriptionAdf;
    } else if (patch.descriptionText !== undefined) {
      fields.description = this.formatRichTextPayload(patch.descriptionText);
    }
    if (patch.priority !== undefined) fields.priority = { name: patch.priority };
    if (patch.labels !== undefined) fields.labels = patch.labels;
    if (patch.dueDate !== undefined) fields.duedate = patch.dueDate || null;
    if ('assignee' in patch) {
      fields.assignee = patch.assignee ? this.userRefPayload(patch.assignee.accountId) : null;
    }
    if ('reporter' in patch && patch.reporter) {
      fields.reporter = this.userRefPayload(patch.reporter.accountId);
    }
    if ('epicKey' in patch) {
      fields.parent = patch.epicKey ? { key: patch.epicKey } : null;
    }
    if ('storyPoints' in patch) {
      fields[df.storyPointsFieldId] = patch.storyPoints ?? null;
    }
    if ('startDate' in patch) {
      fields[df.startDateFieldId] = patch.startDate || null;
    }
    if ('environment' in patch) {
      fields.environment = patch.environment
        ? this.formatRichTextPayload(patch.environment)
        : null;
    }

    if (Object.keys(fields).length > 0) {
      await this.requestSite(`/rest/api/3/issue/${encodeURIComponent(issueKey)}`, {
        method: 'PUT',
        body: JSON.stringify({ fields }),
      });
    }

    if ('sprintId' in patch) {
      if (patch.sprintId) {
        await this.moveIssuesToSprint(patch.sprintId, [issueKey]);
      } else {
        await this.moveIssuesToBacklog([issueKey]);
      }
    }
  }

  async addComment(
    issueKey: string,
    bodyText: string,
    isInternal?: boolean,
    bodyAdf?: AdfDocument
  ): Promise<IssueComment> {
    const effectiveAdf = bodyAdf ?? textToAdf(bodyText);
    const payload: Record<string, unknown> = {
      body: this.formatRichTextPayload(bodyText, bodyAdf),
    };
    if (isInternal !== undefined) {
      payload.properties = [
        {
          key: 'sd.public.comment',
          value: { internal: isInternal },
        },
      ];
    }

    try {
      const created = await this.requestSite<any>(
        `/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );

      return {
        id: String(created.id ?? Date.now()),
        author: mapUser(created.author) ?? { accountId: 'me', displayName: 'You' },
        bodyAdf:
          typeof created.body === 'object' && created.body !== null
            ? created.body
            : this.isDataCenter
              ? undefined
              : effectiveAdf,
        bodyText: adfToPlainText(created.body) || bodyText,
        created: String(created.created ?? new Date().toISOString()),
        isInternal: created.jsdPublic === false || Boolean(isInternal),
      };
    } catch (v3Err) {
      if (isInternal !== undefined) {
        const jsdComment = await this.requestSite<any>(
          `/rest/servicedeskapi/request/${encodeURIComponent(issueKey)}/comment`,
          {
            method: 'POST',
            body: JSON.stringify({
              body: bodyText,
              public: !isInternal,
            }),
          }
        );
        return {
          id: String(jsdComment.id ?? Date.now()),
          author: mapUser(jsdComment.author) ?? { accountId: 'me', displayName: 'You' },
          bodyText: String(jsdComment.body ?? bodyText),
          created: String(jsdComment.created?.iso8601 ?? new Date().toISOString()),
          isInternal: jsdComment.public === false || isInternal,
        };
      }
      throw v3Err;
    }
  }

  async uploadIssueAttachments(
    issueKey: string,
    files: AttachmentUploadInput[]
  ): Promise<IssueAttachment[]> {
    if (!files || files.length === 0) return [];

    const formData = new FormData();
    for (const file of files) {
      const buf = Buffer.from(file.base64, 'base64');
      const blob = new Blob([buf], { type: file.mimeType || 'application/octet-stream' });
      formData.append('file', blob, file.name || 'attachment');
    }

    const endpoint = this.resolveRestPath(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`
    );
    const res = await this.fetchFn(`${this.siteUrl}${endpoint}`, {
      method: 'POST',
      credentials: 'omit',
      signal: AbortSignal.timeout(60000),
      headers: {
        Authorization: this.authHeader,
        Accept: 'application/json',
        'X-Atlassian-Token': 'no-check',
        'User-Agent': 'JIRA-Desktop/1.0',
      },
      body: formData,
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(extractErrorMessage(res.status, text, endpoint));
    }
    const parsed = text ? JSON.parse(text) : [];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.filter(Boolean).map((att) => mapJiraAttachment(att));
  }

  async deleteIssueAttachment(attachmentId: string): Promise<void> {
    await this.requestSite(`/rest/api/3/attachment/${encodeURIComponent(attachmentId)}`, {
      method: 'DELETE',
    });
  }

  async fetchAttachmentBytes(
    targetUrl: string,
    fallbackMimeType?: string,
    maxBytes = 25 * 1024 * 1024
  ): Promise<{ bytes: Uint8Array; mimeType: string }> {
    if (!isAllowedJiraAttachmentUrl(targetUrl, this.siteUrl)) {
      throw new Error('Attachment URL does not match the configured Jira Cloud site.');
    }

    let siteOrigin = this.siteUrl;
    try {
      siteOrigin = new URL(this.siteUrl).origin;
    } catch {
      // keep fallback string
    }

    let currentUrl = targetUrl;
    let res: Response | null = null;
    for (let hop = 0; hop < 6; hop++) {
      const parsed = new URL(currentUrl);
      if (parsed.protocol !== 'https:' && parsed.origin !== siteOrigin) {
        throw new Error('Blocked unsafe non-HTTPS redirect while fetching attachment.');
      }

      const headers: Record<string, string> = {
        'User-Agent': 'JIRA-Desktop/1.0',
      };
      if (shouldSendAuthOnRedirect(currentUrl, this.siteUrl)) {
        headers.Authorization = this.authHeader;
      }

      res = await this.fetchFn(currentUrl, {
        method: 'GET',
        credentials: 'omit',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(30000),
      });

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`HTTP ${res.status} redirect missing Location header.`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      break;
    }

    if (!res || [301, 302, 303, 307, 308].includes(res.status)) {
      throw new Error('Too many redirects while downloading attachment.');
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(extractErrorMessage(res.status, errText, 'attachment'));
    }

    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        const mb = (declaredLength / (1024 * 1024)).toFixed(1);
        throw new Error(`Attachment is ${mb} MB, which exceeds the inline preview limit.`);
      }
    }

    const arr = await res.arrayBuffer();
    if (arr.byteLength > maxBytes) {
      const mb = (arr.byteLength / (1024 * 1024)).toFixed(1);
      throw new Error(`Attachment is ${mb} MB, which exceeds the inline preview limit.`);
    }

    const headerMime = res.headers.get('content-type')?.split(';')[0].trim();
    const mimeType =
      headerMime && headerMime !== 'application/octet-stream'
        ? headerMime
        : fallbackMimeType || headerMime || 'application/octet-stream';

    return {
      bytes: new Uint8Array(arr),
      mimeType,
    };
  }

  async searchAssignableUsers(issueKey: string, query = ''): Promise<UserRef[]> {
    const paramKey = this.isDataCenter ? 'username' : 'query';
    const qParam = query.trim() ? `&${paramKey}=${encodeURIComponent(query.trim())}` : '';
    const raw = await this.requestSite<any[]>(
      `/rest/api/3/user/assignable/search?issueKey=${encodeURIComponent(issueKey)}&maxResults=50${qParam}`
    );
    return (Array.isArray(raw) ? raw : [])
      .map(mapUser)
      .filter((u): u is UserRef => u !== undefined);
  }

  async searchUsers(query = ''): Promise<UserRef[]> {
    const paramKey = this.isDataCenter ? 'username' : 'query';
    const qParam = encodeURIComponent(query.trim());
    const raw = await this.requestSite<any[]>(
      `/rest/api/3/user/search?${paramKey}=${qParam}&maxResults=30`
    );
    const list: any[] = Array.isArray(raw) ? raw : [];
    const nonApps = list.filter((u: any) => u && u.accountType !== 'app');
    const source = nonApps.length > 0 ? nonApps : list;
    return source
      .map((item: any) => mapUser(item))
      .filter((u: UserRef | undefined): u is UserRef => u !== undefined);
  }

  async getWatchers(issueKey: string): Promise<IssueWatchersInfo> {
    const raw = await this.requestSite<any>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/watchers`
    );
    const rawWatchers: any[] = Array.isArray(raw?.watchers) ? raw.watchers : [];
    const watchers = rawWatchers
      .map((item: any) => mapUser(item))
      .filter((u: UserRef | undefined): u is UserRef => u !== undefined);
    return {
      watchCount: typeof raw?.watchCount === 'number' ? raw.watchCount : watchers.length,
      isWatching: Boolean(raw?.isWatching),
      watchers,
    };
  }

  async setWatching(issueKey: string, watch: boolean): Promise<IssueWatchersInfo> {
    if (!this.cachedAccountId) {
      const meRaw = await this.requestSite<any>('/rest/api/3/myself');
      const me = mapUser(meRaw);
      if (me?.accountId) this.cachedAccountId = me.accountId;
    }
    const accountId = this.cachedAccountId;
    if (!accountId) {
      throw new Error('Could not resolve current user accountId to update watchers.');
    }

    const encodedKey = encodeURIComponent(issueKey);
    if (watch) {
      await this.requestSite(`/rest/api/3/issue/${encodedKey}/watchers`, {
        method: 'POST',
        body: JSON.stringify(accountId),
      });
    } else {
      const paramKey = this.isDataCenter ? 'username' : 'accountId';
      await this.requestSite(
        `/rest/api/3/issue/${encodedKey}/watchers?${paramKey}=${encodeURIComponent(accountId)}`,
        {
          method: 'DELETE',
        }
      );
    }

    return this.getWatchers(issueKey);
  }

  async getIssueLinkTypes(): Promise<IssueLinkTypeOption[]> {
    if (this.issueLinkTypesCache) return this.issueLinkTypesCache;
    const raw = await this.requestSite<{ issueLinkTypes?: any[] }>('/rest/api/3/issueLinkType');
    const mapped = (Array.isArray(raw?.issueLinkTypes) ? raw.issueLinkTypes : []).map((t) => ({
      id: String(t.id),
      name: String(t.name),
      inward: String(t.inward ?? t.name),
      outward: String(t.outward ?? t.name),
    }));
    this.issueLinkTypesCache = mapped;
    return mapped;
  }

  async createIssueLink(input: {
    inwardIssueKey: string;
    outwardIssueKey: string;
    linkTypeName: string;
  }): Promise<void> {
    await this.requestSite('/rest/api/3/issueLink', {
      method: 'POST',
      body: JSON.stringify({
        type: { name: input.linkTypeName },
        inwardIssue: { key: input.inwardIssueKey },
        outwardIssue: { key: input.outwardIssueKey },
      }),
    });
  }

  async deleteIssueLink(linkId: string): Promise<void> {
    await this.requestSite(`/rest/api/3/issueLink/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
    });
  }

  async getProjectCreateMeta(projectKey: string): Promise<{
    issueTypes: CreateMetaIssueType[];
    requestTypes: JsmRequestTypeOption[];
  }> {
    let issueTypes = this.createMetaIssueTypesCache.get(projectKey);
    if (!issueTypes) {
      let rawTypes: any[] = [];
      try {
        const meta = await this.requestSite<{ issueTypes?: any[]; values?: any[] }>(
          `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes?maxResults=50`
        );
        rawTypes = Array.isArray(meta?.issueTypes)
          ? meta.issueTypes
          : Array.isArray(meta?.values)
          ? meta.values
          : [];
      } catch {
        const proj = await this.requestSite<{ issueTypes?: any[] }>(
          `/rest/api/3/project/${encodeURIComponent(projectKey)}`
        );
        rawTypes = Array.isArray(proj?.issueTypes) ? proj.issueTypes : [];
      }

      issueTypes = rawTypes
        .filter((t) => t && !t.subtask)
        .map((t) => ({
          id: String(t.id),
          name: String(t.name ?? 'Task'),
          description: t.description ? String(t.description) : undefined,
          subtask: Boolean(t.subtask),
        }));
      this.createMetaIssueTypesCache.set(projectKey, issueTypes);
    }

    let requestTypes = this.serviceDeskRequestTypesCache.get(projectKey);
    if (!requestTypes) {
      requestTypes = [];
      try {
        const desksResp = await this.requestSite<{ values?: any[] }>(
          '/rest/servicedeskapi/servicedesk?limit=50'
        );
        const desk = (desksResp?.values ?? []).find(
          (sd) => String(sd?.projectKey ?? '').toUpperCase() === projectKey.toUpperCase()
        );
        if (desk?.id) {
          const rtResp = await this.requestSite<{ values?: any[] }>(
            `/rest/servicedeskapi/servicedesk/${encodeURIComponent(String(desk.id))}/requesttype?limit=100`
          );
          requestTypes = (rtResp?.values ?? []).map((rt) => ({
            id: String(rt.id),
            serviceDeskId: String(desk.id),
            name: String(rt.name ?? ''),
            description: rt.description ? String(rt.description) : undefined,
            issueTypeId: rt.issueTypeId ? String(rt.issueTypeId) : undefined,
          }));
        }
      } catch {
        // Project may not be a Jira Service Management desk
      }
      this.serviceDeskRequestTypesCache.set(projectKey, requestTypes);
    }

    return { issueTypes, requestTypes };
  }

  async getCreateMetaFields(projectKey: string, issueTypeId: string): Promise<IssueDetailField[]> {
    const cacheKey = `${projectKey}:${issueTypeId}`;
    const cached = this.createMetaFieldsCache.get(cacheKey);
    if (cached) return cached;

    const resp = await this.requestSite<{ fields?: any[]; values?: any[] }>(
      `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes/${encodeURIComponent(
        issueTypeId
      )}?maxResults=100`
    );
    const rawList = Array.isArray(resp?.fields)
      ? resp.fields
      : Array.isArray(resp?.values)
      ? resp.values
      : [];

    const parsed: IssueDetailField[] = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const key = String(item.fieldId ?? item.key ?? '').trim();
      if (!key) continue;
      parsed.push(parseJiraFieldMetadata(key, item));
    }

    parsed.sort((a, b) => {
      if (a.required !== b.required) return a.required ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    this.createMetaFieldsCache.set(cacheKey, parsed);
    return parsed;
  }

  async getIssueFull(issueKey: string): Promise<{ issue: Issue; assignableUsers: UserRef[] }> {
    const df = await this.ensureDiscoveredFields();
    if (!this.cachedAccountId) {
      try {
        const meRaw = await this.requestSite<any>('/rest/api/3/myself');
        const me = mapUser(meRaw);
        if (me?.accountId) this.cachedAccountId = me.accountId;
      } catch {
        // optional
      }
    }

    const encodedKey = encodeURIComponent(issueKey);
    const [raw, assignableRes, jsdCommentsRes, slaRes, appRes] = await Promise.all([
      this.requestSite<any>(`/rest/api/3/issue/${encodedKey}?expand=names,editmeta,changelog`),
      this.searchAssignableUsers(issueKey).catch(() => [] as UserRef[]),
      this.requestSite<{ values?: any[] }>(
        `/rest/servicedeskapi/request/${encodedKey}/comment?limit=100`
      ).catch(() => null),
      this.requestSite<{ values?: any[] }>(
        `/rest/servicedeskapi/request/${encodedKey}/sla`
      ).catch(() => null),
      this.requestSite<{ values?: any[] }>(
        `/rest/servicedeskapi/request/${encodedKey}/approval`
      ).catch(() => null),
    ]);

    const issue = this.normalizeIssue(raw, this.cachedAccountId);
    issue.customFields = extractIssueDetailFields(
      raw.fields ?? {},
      raw.names ?? {},
      raw.editmeta?.fields ?? {}
    );
    const editFields = raw.editmeta?.fields ?? {};
    issue.hasSprintField = Boolean(editFields[df.sprintFieldId] ?? editFields.customfield_10020);
    issue.hasStoryPointsField = df.storyPointsFieldIds.some((id) => Boolean(editFields[id]));
    if (!issue.assetFieldKey) {
      const matchedAssetField = Object.entries(editFields).find(([, meta]: [string, any]) => {
        const custom = String(meta?.schema?.custom ?? '');
        return /cmdb|insight|assets/i.test(custom) && !/sla|organization/i.test(custom);
      });
      if (matchedAssetField) {
        issue.assetFieldKey = matchedAssetField[0];
      }
    }
    issue.detailsLoaded = true;

    const historiesRaw: any[] = raw.changelog?.histories ?? [];
    if (Array.isArray(historiesRaw) && historiesRaw.length > 0) {
      const parsedHistory: IssueHistoryItem[] = [];
      for (const h of [...historiesRaw].reverse().slice(0, 30)) {
        const author = mapUser(h.author) ?? { accountId: 'system', displayName: 'Jira User' };
        const items: any[] = Array.isArray(h.items) ? h.items : [];
        for (let idx = 0; idx < items.length; idx++) {
          const item = items[idx];
          parsedHistory.push({
            id: `${h.id}-${idx}`,
            author,
            field: String(item.field ?? 'Field'),
            fromValue: item.fromString ? String(item.fromString) : undefined,
            toValue: String(item.toString ?? item.to ?? ''),
            created: String(h.created ?? ''),
          });
        }
      }
      issue.history = parsedHistory;
    }

    if (jsdCommentsRes && Array.isArray(jsdCommentsRes.values)) {
      issue.serviceDeskId = issue.serviceDeskId || 'jsd';
      const internalById = new Map<string, boolean>();
      for (const jc of jsdCommentsRes.values) {
        if (jc?.id !== undefined) {
          internalById.set(String(jc.id), jc.public === false);
        }
      }
      issue.comments = issue.comments.map((c) =>
        internalById.has(c.id) ? { ...c, isInternal: internalById.get(c.id) } : c
      );
    }

    if (slaRes && Array.isArray(slaRes.values)) {
      issue.slas = slaRes.values.map(
        (s): SlaMetric => ({
          id: String(s.id),
          name: String(s.name),
          ongoingCycle: s.ongoingCycle
            ? {
                breached: Boolean(s.ongoingCycle.breached),
                paused: Boolean(s.ongoingCycle.paused),
                remainingMillis: Number(s.ongoingCycle.remainingTime?.millis ?? 0),
                goalMillis: Number(s.ongoingCycle.goalDuration?.millis ?? 0),
                elapsedMillis: Number(s.ongoingCycle.elapsedTime?.millis ?? 0),
                startedAtMs: Date.now(),
              }
            : undefined,
        })
      );
    }

    if (appRes && Array.isArray(appRes.values) && appRes.values.length > 0) {
      issue.approvals = appRes.values.map(
        (a): ApprovalItem => ({
          id: String(a.id),
          name: String(a.name),
          finalDecision: a.finalDecision ?? 'pending',
          canAnswerApproval: Boolean(a.canAnswerApproval),
          approvers: Array.isArray(a.approvers)
            ? a.approvers.map((ap: any) => ({
                user: mapUser(ap.approver) ?? { accountId: 'approver', displayName: 'Approver' },
                decision: ap.approverDecision ?? 'pending',
              }))
            : [],
        })
      );
    }

    return { issue, assignableUsers: assignableRes };
  }

  async updateIssueField(issueKey: string, fieldKey: string, value: unknown): Promise<Issue> {
    await this.requestSite(`/rest/api/3/issue/${encodeURIComponent(issueKey)}`, {
      method: 'PUT',
      body: JSON.stringify({ fields: { [fieldKey]: value } }),
    });
    const full = await this.getIssueFull(issueKey);
    return full.issue;
  }

  async addWorklog(
    issueKey: string,
    timeSpentSeconds: number,
    comment: string,
    startedIso?: string
  ): Promise<WorklogEntry> {
    const body: Record<string, unknown> = {
      timeSpentSeconds: Math.max(60, Math.round(timeSpentSeconds)),
      comment: this.formatRichTextPayload(comment || 'Work logged from JIRA Desktop'),
    };
    if (startedIso && startedIso.trim()) {
      body.started = formatJiraWorklogStarted(startedIso);
    }

    const created = await this.requestSite<any>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );

    return {
      id: String(created.id ?? Date.now()),
      author: mapUser(created.author) ?? { accountId: 'me', displayName: 'You' },
      timeSpentSeconds: Number(created.timeSpentSeconds ?? timeSpentSeconds),
      timeSpentLabel: String(created.timeSpent ?? `${Math.round(timeSpentSeconds / 60)}m`),
      started: String(created.started ?? new Date().toISOString()),
      comment: adfToPlainText(created.comment) || comment,
    };
  }

  async updateWorklog(
    issueKey: string,
    worklogId: string,
    timeSpentSeconds: number,
    comment: string,
    startedIso?: string
  ): Promise<WorklogEntry> {
    const body: Record<string, unknown> = {
      timeSpentSeconds: Math.max(60, Math.round(timeSpentSeconds)),
      comment: this.formatRichTextPayload(comment || 'Work logged from JIRA Desktop'),
    };
    if (startedIso && startedIso.trim()) {
      body.started = formatJiraWorklogStarted(startedIso);
    }

    const updated = await this.requestSite<any>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog/${encodeURIComponent(worklogId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      }
    );

    return {
      id: String(updated.id ?? worklogId),
      author: mapUser(updated.author) ?? { accountId: 'me', displayName: 'You' },
      timeSpentSeconds: Number(updated.timeSpentSeconds ?? timeSpentSeconds),
      timeSpentLabel: String(updated.timeSpent ?? `${Math.round(timeSpentSeconds / 60)}m`),
      started: String(updated.started ?? startedIso ?? new Date().toISOString()),
      comment: adfToPlainText(updated.comment) || comment,
    };
  }

  async deleteWorklog(issueKey: string, worklogId: string): Promise<void> {
    await this.requestSite(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog/${encodeURIComponent(worklogId)}`,
      {
        method: 'DELETE',
      }
    );
  }

  async answerApproval(issueKey: string, approvalId: string, decision: 'approve' | 'decline'): Promise<void> {
    await this.requestSite(
      `/rest/servicedeskapi/request/${encodeURIComponent(issueKey)}/approval/${encodeURIComponent(approvalId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }
    );
  }

  async moveIssuesToSprint(sprintId: string, issueKeys: string[]): Promise<void> {
    await this.requestSite(`/rest/agile/1.0/sprint/${encodeURIComponent(sprintId)}/issue`, {
      method: 'POST',
      body: JSON.stringify({ issues: issueKeys }),
    });
  }

  async moveIssuesToBacklog(issueKeys: string[]): Promise<void> {
    await this.requestSite('/rest/agile/1.0/backlog/issue', {
      method: 'POST',
      body: JSON.stringify({ issues: issueKeys }),
    });
  }

  async createSprint(input: {
    boardId: string;
    name: string;
    goal?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<Sprint> {
    const raw = await this.requestSite<any>('/rest/agile/1.0/sprint', {
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        originBoardId: Number(input.boardId),
        ...(input.goal ? { goal: input.goal } : {}),
        ...(input.startDate ? { startDate: input.startDate } : {}),
        ...(input.endDate ? { endDate: input.endDate } : {}),
      }),
    });
    return {
      id: String(raw.id),
      name: String(raw.name ?? input.name),
      state: raw.state === 'active' || raw.state === 'closed' ? raw.state : 'future',
      goal: raw.goal ? String(raw.goal) : input.goal,
      startDate: raw.startDate ? String(raw.startDate) : input.startDate,
      endDate: raw.endDate ? String(raw.endDate) : input.endDate,
      boardId: String(raw.originBoardId ?? input.boardId),
    };
  }

  async updateSprint(
    sprintId: string,
    patch: {
      name?: string;
      state?: 'active' | 'closed' | 'future';
      goal?: string;
      startDate?: string;
      endDate?: string;
    }
  ): Promise<Sprint> {
    const encodedId = encodeURIComponent(sprintId);
    const existing = await this.requestSite<any>(`/rest/agile/1.0/sprint/${encodedId}`);
    const payload: Record<string, unknown> = {
      name: patch.name ?? existing.name,
    };
    if (patch.state !== undefined) payload.state = patch.state;
    if (patch.goal !== undefined) payload.goal = patch.goal;
    if (patch.startDate !== undefined) payload.startDate = patch.startDate;
    if (patch.endDate !== undefined) payload.endDate = patch.endDate;

    const updated = await this.requestSite<any>(`/rest/agile/1.0/sprint/${encodedId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    return {
      id: String(updated.id ?? sprintId),
      name: String(updated.name ?? payload.name ?? ''),
      state: updated.state === 'active' || updated.state === 'closed' ? updated.state : 'future',
      goal: updated.goal ? String(updated.goal) : undefined,
      startDate: updated.startDate ? String(updated.startDate) : undefined,
      endDate: updated.endDate ? String(updated.endDate) : undefined,
      boardId: String(updated.originBoardId ?? existing.originBoardId ?? ''),
    };
  }

  async getBoardIssues(
    boardId: string,
    activeSprintId?: string,
    maxResults = 200
  ): Promise<Issue[]> {
    const df = await this.ensureDiscoveredFields();
    if (!this.cachedAccountId) {
      try {
        const meRaw = await this.requestSite<any>('/rest/api/3/myself');
        const me = mapUser(meRaw);
        if (me?.accountId) {
          this.cachedAccountId = me.accountId;
        }
      } catch {
        // optional fallback
      }
    }

    const fieldsParam = encodeURIComponent(this.getDefaultIssueFields(df).join(','));
    const safeBoard = encodeURIComponent(boardId);
    const safeSprint = activeSprintId ? encodeURIComponent(activeSprintId) : null;

    const fetchPages = async (useSprintEndpoint: boolean): Promise<Issue[]> => {
      const collected: Issue[] = [];
      const seenKeys = new Set<string>();
      let startAt = 0;
      let guard = 0;
      let isLast = false;

      do {
        const limit = Math.min(50, Math.max(1, maxResults - collected.length));
        const basePath =
          useSprintEndpoint && safeSprint
            ? `/rest/agile/1.0/board/${safeBoard}/sprint/${safeSprint}/issue`
            : `/rest/agile/1.0/board/${safeBoard}/issue`;
        const resp = await this.requestSite<{
          issues?: any[];
          total?: number;
          isLast?: boolean;
        }>(`${basePath}?startAt=${startAt}&maxResults=${limit}&fields=${fieldsParam}`);

        const rawIssues = Array.isArray(resp.issues) ? resp.issues : [];
        for (const item of rawIssues) {
          const normalized = this.normalizeIssue(item, this.cachedAccountId);
          if (!seenKeys.has(normalized.key)) {
            seenKeys.add(normalized.key);
            collected.push(normalized);
          }
        }

        const total = typeof resp.total === 'number' ? resp.total : undefined;
        isLast =
          Boolean(resp.isLast) ||
          rawIssues.length < limit ||
          (total !== undefined && startAt + rawIssues.length >= total) ||
          rawIssues.length === 0;
        startAt += rawIssues.length;
        guard += 1;
      } while (!isLast && collected.length < maxResults && guard < 4);

      return collected;
    };

    if (safeSprint) {
      try {
        return await fetchPages(true);
      } catch (err: any) {
        const status = err?.status;
        const msg = String(err?.message ?? '');
        if (status === 400 || status === 404 || /HTTP 40[04]/i.test(msg)) {
          return fetchPages(false);
        }
        throw err;
      }
    }

    return fetchPages(false);
  }

  async createSavedFilter(input: {
    name: string;
    jql: string;
    description?: string;
    favourite?: boolean;
  }): Promise<SavedFilter> {
    const created = await this.requestSite<any>('/rest/api/3/filter', {
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        jql: input.jql,
        ...(input.description ? { description: input.description } : {}),
        favourite: input.favourite ?? true,
      }),
    });
    return {
      id: String(created.id),
      name: String(created.name ?? input.name),
      jql: String(created.jql ?? input.jql),
      favorite: created.favourite !== undefined ? Boolean(created.favourite) : (input.favourite ?? true),
      description: created.description ? String(created.description) : input.description,
    };
  }

  async setFilterFavourite(filterId: string, favourite: boolean): Promise<void> {
    const encodedId = encodeURIComponent(filterId);
    await this.requestSite(`/rest/api/3/filter/${encodedId}/favourite`, {
      method: favourite ? 'PUT' : 'DELETE',
    });
  }

  async deleteSavedFilter(filterId: string): Promise<void> {
    await this.requestSite(`/rest/api/3/filter/${encodeURIComponent(filterId)}`, {
      method: 'DELETE',
    });
  }

  async createSubtask(
    parentKey: string,
    projectKey: string,
    summary: string
  ): Promise<SubtaskRef> {
    let subtaskType: { id?: string; name?: string } = { name: 'Sub-task' };
    try {
      const meta = await this.requestSite<{ issueTypes?: any[]; values?: any[] }>(
        `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`
      );
      const types = meta.issueTypes ?? meta.values ?? [];
      const found = types.find((t: any) => t?.subtask === true);
      if (found?.id) {
        subtaskType = { id: String(found.id) };
      } else if (found?.name) {
        subtaskType = { name: String(found.name) };
      }
    } catch {
      // fallback to Sub-task / Subtask
    }

    let created: { id: string; key: string };
    try {
      created = await this.requestSite<{ id: string; key: string }>('/rest/api/3/issue', {
        method: 'POST',
        body: JSON.stringify({
          fields: {
            project: { key: projectKey },
            parent: { key: parentKey },
            issuetype: subtaskType,
            summary,
          },
        }),
      });
    } catch (err: any) {
      if (subtaskType.name === 'Sub-task' && String(err?.message ?? '').includes('HTTP 400')) {
        created = await this.requestSite<{ id: string; key: string }>('/rest/api/3/issue', {
          method: 'POST',
          body: JSON.stringify({
            fields: {
              project: { key: projectKey },
              parent: { key: parentKey },
              issuetype: { name: 'Subtask' },
              summary,
            },
          }),
        });
      } else {
        throw err;
      }
    }

    try {
      const fetched = await this.searchIssues(`key = "${created.key}"`, 1);
      if (fetched[0]) {
        return {
          id: fetched[0].id,
          key: fetched[0].key,
          summary: fetched[0].summary,
          status: fetched[0].status,
          assignee: fetched[0].assignee,
        };
      }
    } catch {
      // fallback to constructed SubtaskRef
    }

    return {
      id: String(created.id),
      key: String(created.key),
      summary,
      status: { id: '1', name: 'To Do', category: 'todo' },
    };
  }

  async updateIssueAssets(
    issueKey: string,
    fieldKey: string | undefined,
    assetIds: string[],
    workspaceId?: string
  ): Promise<Issue> {
    if (!workspaceId && !this.assetsWorkspaceId) {
      await this.discoverMetadata();
    }
    const df = await this.ensureDiscoveredFields();
    let targetFieldKey = fieldKey || df.assetFieldIds[0];

    if (!targetFieldKey) {
      const rawIssue = await this.requestSite<any>(
        `/rest/api/3/issue/${encodeURIComponent(issueKey)}?expand=editmeta`
      );
      const editFields = rawIssue?.editmeta?.fields ?? {};
      const matched = Object.entries(editFields).find(([, meta]: [string, any]) => {
        const custom = String(meta?.schema?.custom ?? '');
        return /cmdb|insight|assets/i.test(custom) && !/sla|organization/i.test(custom);
      });
      if (matched) {
        targetFieldKey = matched[0];
      }
    }

    if (!targetFieldKey) {
      throw new Error('No editable Assets custom field found on this Jira issue screen.');
    }

    const wsId = workspaceId || this.assetsWorkspaceId;
    const payload = assetIds.map((id) =>
      wsId
        ? { workspaceId: wsId, id: `${wsId}:${id}`, objectId: id }
        : { objectId: id }
    );

    await this.requestSite(`/rest/api/3/issue/${encodeURIComponent(issueKey)}`, {
      method: 'PUT',
      body: JSON.stringify({ fields: { [targetFieldKey]: payload } }),
    });

    const full = await this.getIssueFull(issueKey);
    return full.issue;
  }

  private async loadSchemaAttributes(workspaceId: string, schemaId: string): Promise<void> {
    try {
      const resp = await this.requestAssets<any>(workspaceId, `/objectschema/${schemaId}/attributes`);
      const list: any[] = Array.isArray(resp)
        ? resp
        : Array.isArray(resp?.values)
        ? resp.values
        : [];
      const schemaSerialNames: string[] = [];
      for (const attr of list) {
        if (attr?.id && attr?.name) {
          const attrId = String(attr.id);
          const name = String(attr.name);
          this.attributeNameById.set(attrId, name);
          const rawType = Number(attr.type ?? 0);
          const rawTypeStr = String(attr.type ?? '').trim().toLowerCase();
          if (rawType === 7 || rawTypeStr === 'status') {
            this.attributeKindById.set(attrId, 'status');
          } else if (rawType === 1 || rawTypeStr === 'object') {
            this.attributeKindById.set(attrId, 'reference');
          } else if (rawType === 2) {
            this.attributeKindById.set(attrId, 'user');
          }
          const otId = normalizeAssetId(attr.objectType?.id ?? attr.objectTypeId);
          if (otId && schemaId) {
            this.objectTypeSchemaById.set(otId, schemaId);
          }
          if (SERIAL_ATTR_REGEX.test(name)) {
            if (!schemaSerialNames.includes(name)) schemaSerialNames.push(name);
            this.allSerialAttrNames.add(name);
          }
        }
      }
      if (schemaSerialNames.length > 0) {
        this.serialAttrNamesBySchema.set(schemaId, schemaSerialNames);
      }
    } catch {
      // Optional attribute metadata discovery
    }
  }

  async getAssetsAqlTotalCount(workspaceId: string, qlQuery: string): Promise<number | null> {
    try {
      const safeQuery = qlQuery.trim() || 'objectId > 0';
      const resp = await this.requestAssets<any>(workspaceId, '/object/aql/totalcount', {
        method: 'POST',
        body: JSON.stringify({ qlQuery: safeQuery }),
      });
      const parsed =
        typeof resp === 'number'
          ? resp
          : Number(resp?.totalCount ?? resp?.total ?? resp?.count);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    } catch {
      return null;
    }
  }

  async searchAssetsAql(
    workspaceId: string,
    qlQuery: string,
    startAt = 0,
    maxResults = 100,
    fallbackSchemaId?: string
  ): Promise<AssetSearchResponse> {
    const safeStart = Math.max(0, startAt);
    const safeMax = Math.min(Math.max(1, maxResults), 200);
    const safeQuery = qlQuery.trim() || 'objectId > 0';
    const [resp, totalCountEndpoint] = await Promise.all([
      this.requestAssets<{
        values?: any[];
        objectEntries?: any[];
        objectTypeAttributes?: any[];
        total?: number;
        totalFilterCount?: number;
        isLast?: boolean;
        last?: boolean;
      }>(
        workspaceId,
        `/object/aql?startAt=${safeStart}&maxResults=${safeMax}&includeAttributes=true`,
        {
          method: 'POST',
          body: JSON.stringify({ qlQuery: safeQuery }),
        }
      ),
      safeStart === 0
        ? this.getAssetsAqlTotalCount(workspaceId, safeQuery)
        : Promise.resolve(null),
    ]);

    if (Array.isArray(resp.objectTypeAttributes)) {
      for (const attr of resp.objectTypeAttributes) {
        if (attr?.id && attr?.name) {
          const name = String(attr.name);
          this.attributeNameById.set(String(attr.id), name);
          if (SERIAL_ATTR_REGEX.test(name)) {
            this.allSerialAttrNames.add(name);
          }
        }
      }
    }

    const rows = resp.values ?? resp.objectEntries ?? [];
    const objects = rows.map((entry) => this.normalizeAssetObject(entry, fallbackSchemaId));
    const respTotalRaw = resp.total ?? resp.totalFilterCount;
    const respTotal =
      respTotalRaw !== undefined &&
      respTotalRaw !== null &&
      Number.isFinite(Number(respTotalRaw))
        ? Number(respTotalRaw)
        : null;
    let resolvedTotal = totalCountEndpoint ?? respTotal;
    if (resolvedTotal === null && safeStart > 0) {
      resolvedTotal = await this.getAssetsAqlTotalCount(workspaceId, safeQuery);
    }
    const total =
      resolvedTotal !== null
        ? Math.max(resolvedTotal, safeStart + objects.length)
        : safeStart + objects.length;
    const explicitIsLast =
      typeof resp.isLast === 'boolean'
        ? resp.isLast
        : typeof resp.last === 'boolean'
        ? resp.last
        : null;
    const isLast =
      explicitIsLast !== null
        ? explicitIsLast
        : resolvedTotal !== null
        ? safeStart + objects.length >= resolvedTotal
        : objects.length < safeMax;

    return {
      ok: true,
      objects,
      total,
      startAt: safeStart,
      isLast,
    };
  }

  async searchAssetReferenceObjects(
    workspaceId: string,
    req: AssetReferenceSearchRequest
  ): Promise<AssetReferenceSearchResponse> {
    const safeMax = Math.min(Math.max(1, req.maxResults ?? 100), 200);
    const candidates = buildReferenceAqlCandidates(req);
    let hadSuccess = false;
    let lastError: string | undefined;
    let lastEmptyResult: AssetReferenceSearchResponse | null = null;

    for (const candidate of candidates) {
      if (hadSuccess && !candidate.fallbackOnEmpty) {
        continue;
      }
      try {
        const resp = await this.requestAssets<{
          values?: any[];
          objectEntries?: any[];
          results?: { objectEntries?: any[]; totalFilterCount?: number };
          total?: number;
          totalFilterCount?: number;
          isLast?: boolean;
          last?: boolean;
        }>(
          workspaceId,
          `/object/aql?startAt=0&maxResults=${safeMax}&includeAttributes=false`,
          {
            method: 'POST',
            body: JSON.stringify({ qlQuery: candidate.qlQuery }),
          }
        );

        const rows = resp.values ?? resp.objectEntries ?? resp.results?.objectEntries ?? [];
        const seenIds = new Set<string>();
        const options: AssetReferenceOption[] = [];
        for (const entry of rows) {
          const id = entry?.id != null ? String(entry.id) : '';
          if (!id || seenIds.has(id)) continue;
          seenIds.add(id);
          const objectKey = String(entry.objectKey ?? `AST-${id}`);
          const label = String(entry.label ?? entry.name ?? objectKey);
          options.push({
            id,
            objectKey,
            label,
            objectTypeId: entry.objectType?.id ? String(entry.objectType.id) : undefined,
            objectTypeName: entry.objectType?.name ? String(entry.objectType.name) : undefined,
            schemaId: entry.objectType?.objectSchemaId
              ? String(entry.objectType.objectSchemaId)
              : entry.objectSchemaId
              ? String(entry.objectSchemaId)
              : undefined,
          });
        }

        const respTotalRaw =
          resp.total ?? resp.totalFilterCount ?? resp.results?.totalFilterCount;
        const parsedTotal =
          respTotalRaw !== undefined &&
          respTotalRaw !== null &&
          Number.isFinite(Number(respTotalRaw))
            ? Number(respTotalRaw)
            : null;
        const total =
          parsedTotal !== null ? Math.max(parsedTotal, options.length) : options.length;
        const explicitIsLast =
          typeof resp.isLast === 'boolean'
            ? resp.isLast
            : typeof resp.last === 'boolean'
            ? resp.last
            : null;
        const isLast =
          explicitIsLast !== null
            ? explicitIsLast
            : parsedTotal !== null
            ? options.length >= parsedTotal
            : options.length < safeMax;

        if (options.length > 0) {
          return { ok: true, options, total, isLast };
        }
        hadSuccess = true;
        lastEmptyResult = { ok: true, options: [], total: 0, isLast: true };
      } catch (err: any) {
        lastError = err?.message ?? 'Failed to load linked objects.';
      }
    }

    if (lastEmptyResult) {
      return lastEmptyResult;
    }

    return {
      ok: false,
      options: [],
      total: 0,
      isLast: true,
      error: lastError ?? 'Failed to load linked objects.',
    };
  }

  async searchAssetsBySerial(
    workspaceId: string,
    query: string,
    schemaId?: string
  ): Promise<AssetSearchResponse> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { ok: true, objects: [], total: 0, startAt: 0, isLast: true };
    }

    if (this.allSerialAttrNames.size === 0) {
      try {
        const schemasResp = await this.requestAssets<{ values?: any[] }>(
          workspaceId,
          '/objectschema/list'
        );
        const schemas = schemasResp.values ?? [];
        await pMapLimit(schemas.slice(0, 8), 5, (s) =>
          this.loadSchemaAttributes(workspaceId, String(s.id))
        );
      } catch {
        // continue with fallback common attribute names
      }
    }

    const discoveredNames = schemaId
      ? this.serialAttrNamesBySchema.get(schemaId) ?? Array.from(this.allSerialAttrNames)
      : Array.from(this.allSerialAttrNames);

    const candidates = buildSerialAqlCandidates(trimmed, discoveredNames, schemaId);
    const merged = new Map<string, AssetObject>();
    const serialOrKeyCandidates = candidates.slice(0, Math.max(1, candidates.length - 1));
    const fallbackAnyAttr = candidates[candidates.length - 1];

    await pMapLimit(serialOrKeyCandidates, 5, async (ql) => {
      try {
        const res = await this.searchAssetsAql(workspaceId, ql, 0, 50, schemaId);
        for (const obj of res.objects) {
          merged.set(obj.id, obj);
        }
      } catch {
        // Ignore invalid attribute name in a subset of schemas
      }
    });

    if (merged.size === 0 && fallbackAnyAttr) {
      try {
        const res = await this.searchAssetsAql(workspaceId, fallbackAnyAttr, 0, 50, schemaId);
        for (const obj of res.objects) {
          merged.set(obj.id, obj);
        }
      } catch {
        // Ignore if deprecated anyAttribute is disabled on site
      }
    }

    const objects = Array.from(merged.values());
    return {
      ok: true,
      objects,
      total: objects.length,
      startAt: 0,
      isLast: true,
    };
  }

  async getAssetConnectedTickets(workspaceId: string, objectId: string): Promise<string[]> {
    const resp = await this.requestAssets<{ tickets?: any[]; values?: any[] }>(
      workspaceId,
      `/object/${encodeURIComponent(objectId)}/connectedtickets`
    );
    const rows = resp.tickets ?? resp.values ?? (Array.isArray(resp) ? resp : []);
    return rows
      .map((t: any) => String(t.key ?? t.issueKey ?? ''))
      .filter((k: string) => k.length > 0);
  }

  private recordStatusTypes(entries: AssetStatusOption[], fallbackSchemaId?: string): void {
    const cleanFallbackSchema = normalizeAssetId(fallbackSchemaId);
    for (const entry of entries) {
      this.statusTypeById.set(entry.id, entry);
      this.missingStatusTypeIds.delete(entry.id);
      const targetSchema = entry.objectSchemaId ?? cleanFallbackSchema;
      if (targetSchema) {
        let map = this.observedStatusTypesBySchema.get(targetSchema);
        if (!map) {
          map = new Map<string, AssetStatusOption>();
          this.observedStatusTypesBySchema.set(targetSchema, map);
        }
        map.set(entry.id, entry);
      }
    }
  }

  private recordObservedStatusesFromRawObject(entry: any, fallbackSchemaId?: string): void {
    const objectSchemaId =
      normalizeAssetId(entry?.objectType?.objectSchemaId) ??
      normalizeAssetId(entry?.objectSchemaId) ??
      normalizeAssetId(fallbackSchemaId);
    const attrsRaw: any[] = Array.isArray(entry?.attributes) ? entry.attributes : [];
    const collected: AssetStatusOption[] = [];
    for (const attr of attrsRaw) {
      const vals: any[] = Array.isArray(attr?.objectAttributeValues)
        ? attr.objectAttributeValues
        : [];
      for (const v of vals) {
        if (v?.status && v.status.id !== undefined && v.status.id !== null) {
          collected.push(...extractStatusTypesFromResponse([v.status]));
        }
      }
    }
    if (collected.length > 0) {
      this.recordStatusTypes(collected, objectSchemaId);
    }
  }

  private normalizeAssetObject(entry: any, fallbackSchemaId?: string): AssetObject {
    const objectTypeId = String(entry.objectType?.id ?? entry.objectTypeId ?? '');
    const resolvedSchemaId = String(
      entry.objectType?.objectSchemaId ?? entry.objectSchemaId ?? fallbackSchemaId ?? ''
    );
    if (objectTypeId && resolvedSchemaId) {
      this.objectTypeSchemaById.set(objectTypeId, resolvedSchemaId);
    }
    this.recordObservedStatusesFromRawObject(entry, resolvedSchemaId || undefined);

    const attrsRaw: any[] = entry.attributes ?? [];
    const attributes: AssetAttributeValue[] = attrsRaw.map((a) => {
      const attrId = a.objectTypeAttributeId ? String(a.objectTypeAttributeId) : '';
      const name = String(
        a.objectTypeAttribute?.name ??
          (attrId ? this.attributeNameById.get(attrId) : undefined) ??
          a.name ??
          `Attr ${attrId}`
      );
      if (attrId && a.objectTypeAttribute?.name) {
        this.attributeNameById.set(attrId, name);
      }
      const attrVals: any[] = Array.isArray(a.objectAttributeValues) ? a.objectAttributeValues : [];
      const displayList = attrVals
        .map((v) =>
          String(
            v?.displayValue ??
              v?.referencedObject?.label ??
              v?.user?.displayName ??
              v?.status?.name ??
              v?.value ??
              ''
          )
        )
        .filter((s) => s.length > 0);
      const val = displayList.join(', ');

      const refObjects: AssetReferenceOption[] = [];
      const seenRefIds = new Set<string>();
      for (const v of attrVals) {
        const refObj = v?.referencedObject;
        if (refObj && refObj.id != null) {
          const id = String(refObj.id);
          if (!seenRefIds.has(id)) {
            seenRefIds.add(id);
            const objectKey = String(refObj.objectKey ?? `#${id}`);
            const label = String(refObj.label ?? refObj.name ?? v?.displayValue ?? objectKey);
            refObjects.push({
              id,
              objectKey,
              label,
              objectTypeId: refObj.objectType?.id ? String(refObj.objectType.id) : undefined,
              objectTypeName: refObj.objectType?.name ? String(refObj.objectType.name) : undefined,
              schemaId: refObj.objectType?.objectSchemaId
                ? String(refObj.objectType.objectSchemaId)
                : refObj.objectSchemaId
                ? String(refObj.objectSchemaId)
                : undefined,
            });
          }
        }
      }

      const rawValues = attrVals
        .map((v) =>
          String(
            v?.referencedObject?.id ??
              v?.user?.accountId ??
              v?.status?.id ??
              v?.value ??
              ''
          )
        )
        .filter((s) => s.length > 0);

      const refObjId = refObjects[0]?.id;
      const rawValue = rawValues[0] || val || '';
      const rawTypeNum =
        a.objectTypeAttribute?.type !== undefined
          ? Number(a.objectTypeAttribute.type)
          : undefined;
      const knownKind = attrId ? this.attributeKindById.get(attrId) : undefined;
      const hasStatusPayload = attrVals.some((v) => Boolean(v?.status));
      const valType: AssetAttributeValue['type'] =
        refObjects.length > 0 || rawTypeNum === 1 || knownKind === 'reference'
          ? 'reference'
          : rawTypeNum === 7 || knownKind === 'status' || hasStatusPayload || name.toLowerCase() === 'status'
          ? 'status'
          : rawTypeNum === 2 || knownKind === 'user'
          ? 'user'
          : knownKind === 'date' || knownKind === 'datetime'
          ? 'date'
          : knownKind === 'number'
          ? 'number'
          : knownKind === 'url'
          ? 'url'
          : 'text';

      const statusPayload = attrVals.find((v) => v?.status)?.status;
      const rawStatusCat = statusPayload?.category;
      const statusCategory =
        rawStatusCat !== undefined &&
        rawStatusCat !== null &&
        rawStatusCat !== '' &&
        Number.isFinite(Number(rawStatusCat))
          ? Number(rawStatusCat)
          : valType === 'status' && rawValue
          ? this.statusTypeById.get(rawValue)?.category
          : undefined;

      return {
        attributeId: attrId || undefined,
        name,
        type: valType,
        value: val,
        rawValue: rawValue || undefined,
        rawValues: rawValues.length > 0 ? rawValues : undefined,
        ...(statusCategory !== undefined ? { statusCategory } : {}),
        multiValues: displayList.length > 1 ? displayList : undefined,
        refObjectId: refObjId,
        refObjects: refObjects.length > 0 ? refObjects : undefined,
      };
    });

    const statusAttrObj =
      attributes.find((a) => a.name.toLowerCase() === 'status') ??
      attributes.find((a) => a.type === 'status');
    const status: AssetStatus = statusAttrObj?.value.trim() ?? '';
    const statusCategory =
      statusAttrObj?.statusCategory ??
      (statusAttrObj?.rawValue ? this.statusTypeById.get(statusAttrObj.rawValue)?.category : undefined);

    const serialAttr = attributes.find(
      (a) => /serial|service.?tag|svc.?tag|s\/n|\bsn\b|imei/i.test(a.name) && a.value.trim().length > 0
    );
    const assetTagAttr = attributes.find(
      (a) => /asset.?tag|\btag\b/i.test(a.name) && a.value.trim().length > 0
    );

    const references: AssetReference[] = [];
    for (const a of attributes) {
      if (a.refObjects && a.refObjects.length > 0) {
        for (const ref of a.refObjects) {
          references.push({
            targetObjectId: ref.id,
            targetKey: ref.objectKey,
            targetLabel: ref.label,
            label: a.name,
            direction: 'outbound',
          });
        }
      } else if (a.refObjectId) {
        references.push({
          targetObjectId: a.refObjectId,
          targetLabel: a.value || undefined,
          label: a.name,
          direction: 'outbound',
        });
      }
    }

    return {
      id: String(entry.id),
      objectKey: String(entry.objectKey ?? `AST-${entry.id}`),
      label: String(entry.label ?? entry.name ?? entry.objectKey ?? 'Asset'),
      schemaId: resolvedSchemaId,
      objectTypeId,
      objectTypeName: String(entry.objectType?.name ?? 'Object'),
      status,
      ...(statusCategory !== undefined ? { statusCategory } : {}),
      serialNumber: serialAttr?.value.trim() || undefined,
      assetTag: assetTagAttr?.value.trim() || undefined,
      attributes,
      references,
      connectedIssueKeys: [],
      updated: String(entry.updated ?? new Date().toISOString()),
    };
  }

  async listDashboards(): Promise<JiraDashboardSummary[]> {
    const rawDashboards: any[] = [];
    try {
      let startAt = 0;
      let guard = 0;
      let isLast = false;
      do {
        const resp = await this.requestSite<{ values?: any[]; isLast?: boolean }>(
          `/rest/api/3/dashboard/search?startAt=${startAt}&maxResults=50&expand=description,owner,isFavourite`
        );
        const batch = resp.values ?? [];
        rawDashboards.push(...batch);
        isLast = Boolean(resp.isLast) || batch.length < 50;
        startAt += batch.length;
        guard += 1;
      } while (!isLast && guard < 3);
    } catch {
      const resp = await this.requestSite<{ dashboards?: any[] }>(
        '/rest/api/3/dashboard?maxResults=50'
      );
      rawDashboards.push(...(resp.dashboards ?? []));
    }

    return rawDashboards.map((d) => ({
      id: String(d.id),
      name: String(d.name ?? `Dashboard ${d.id}`),
      description: d.description ? String(d.description) : undefined,
      ownerName: d.owner?.displayName ? String(d.owner.displayName) : undefined,
      isFavourite: Boolean(d.isFavourite),
      viewUrl: d.view ? String(d.view) : `${this.siteUrl}/jira/dashboards/${d.id}`,
    }));
  }

  private async getApproximateIssueCount(jql: string): Promise<number | null> {
    if (this.isDataCenter) return null;
    try {
      const resp = await this.requestSite<{ count?: number }>(
        '/rest/api/3/search/approximate-count',
        {
          method: 'POST',
          body: JSON.stringify({ jql: ensureBoundedJql(jql) }),
        }
      );
      return typeof resp?.count === 'number' && Number.isFinite(resp.count)
        ? resp.count
        : null;
    } catch {
      return null;
    }
  }

  private async searchGadgetRawIssues(
    jql: string,
    extraFields: string[] = [],
    maxIssues = 3000
  ): Promise<{ rawIssues: any[]; totalCount: number; isLast: boolean }> {
    const validExtraFields = extraFields.filter((f) => /^customfield_\d+$/i.test(f));
    const fields = Array.from(
      new Set([
        'summary',
        'status',
        'priority',
        'issuetype',
        'assignee',
        'reporter',
        'creator',
        'project',
        'labels',
        'components',
        'resolution',
        'resolutiondate',
        'fixVersions',
        'versions',
        'created',
        'updated',
        ...validExtraFields,
      ])
    );

    const boundedJql = ensureBoundedJql(jql);
    const rawIssues: any[] = [];
    const maxPages = Math.max(1, Math.ceil(maxIssues / 100));
    let isLast = true;
    let knownTotal: number | null = null;

    if (this.isDataCenter) {
      let startAt = 0;
      for (let page = 0; page < maxPages && rawIssues.length < maxIssues; page += 1) {
        const batchSize = Math.min(maxIssues - rawIssues.length, 100);
        const resp = await this.requestSite<{
          issues?: any[];
          total?: number;
        }>('/rest/api/2/search', {
          method: 'POST',
          body: JSON.stringify({
            jql: boundedJql,
            startAt,
            maxResults: batchSize,
            fields,
          }),
        });
        const batch = Array.isArray(resp.issues) ? resp.issues : [];
        rawIssues.push(...batch);
        if (typeof resp.total === 'number' && Number.isFinite(resp.total)) {
          knownTotal = resp.total;
        }
        startAt += batch.length;
        isLast = batch.length === 0 || (knownTotal !== null && startAt >= knownTotal);
        if (isLast) break;
      }
      return {
        rawIssues,
        totalCount: knownTotal ?? rawIssues.length,
        isLast,
      };
    }

    let nextPageToken: string | undefined;
    for (let page = 0; page < maxPages && rawIssues.length < maxIssues; page += 1) {
      const body: Record<string, unknown> = {
        jql: boundedJql,
        maxResults: Math.min(maxIssues - rawIssues.length, 100),
        fields,
      };
      if (nextPageToken) {
        body.nextPageToken = nextPageToken;
      }
      const resp = await this.requestSite<{
        issues?: any[];
        nextPageToken?: string;
        isLast?: boolean;
      }>('/rest/api/3/search/jql', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const batch = Array.isArray(resp.issues) ? resp.issues : [];
      rawIssues.push(...batch);
      isLast = Boolean(resp.isLast) || !resp.nextPageToken;
      nextPageToken = isLast ? undefined : resp.nextPageToken;
      if (!nextPageToken) break;
    }

    let totalCount = rawIssues.length;
    if (!isLast) {
      const approx = await this.getApproximateIssueCount(boundedJql);
      if (approx !== null && approx > rawIssues.length) {
        totalCount = approx;
      }
    }

    return {
      rawIssues,
      totalCount,
      isLast,
    };
  }

  async importDashboard(
    dashboardId: string,
    summary?: JiraDashboardSummary
  ): Promise<ImportedDashboard> {
    let meta = summary;
    if (!meta) {
      const dashRaw = await this.requestSite<any>(
        `/rest/api/3/dashboard/${encodeURIComponent(dashboardId)}`
      );
      meta = {
        id: String(dashRaw.id ?? dashboardId),
        name: String(dashRaw.name ?? `Dashboard ${dashboardId}`),
        description: dashRaw.description ? String(dashRaw.description) : undefined,
        ownerName: dashRaw.owner?.displayName ? String(dashRaw.owner.displayName) : undefined,
        viewUrl: dashRaw.view
          ? String(dashRaw.view)
          : `${this.siteUrl}/jira/dashboards/${dashboardId}`,
      };
    }

    const gadgetsResp = await this.requestSite<{ gadgets?: any[] }>(
      `/rest/api/3/dashboard/${encodeURIComponent(dashboardId)}/gadget`
    );
    const rawGadgets = gadgetsResp.gadgets ?? [];
    const filterCache = new Map<string, { name: string; jql: string }>();

    const resolveFilter = async (
      filterIdRaw: string
    ): Promise<{ name: string; jql: string } | null> => {
      const cleanId = filterIdRaw.replace(/^filter-/i, '').trim();
      if (!/^\d+$/.test(cleanId)) return null;
      if (filterCache.has(cleanId)) return filterCache.get(cleanId)!;
      try {
        const f = await this.requestSite<any>(`/rest/api/3/filter/${cleanId}`);
        const entry = {
          name: String(f.name ?? `Filter ${cleanId}`),
          jql: String(f.jql ?? ''),
        };
        filterCache.set(cleanId, entry);
        return entry;
      } catch {
        return null;
      }
    };

    const gadgets: ImportedDashboardGadget[] = await pMapLimit(
      rawGadgets,
      5,
      async (g): Promise<ImportedDashboardGadget> => {
        const itemId = String(g.id);
        let config: Record<string, unknown> = {};

        try {
          const propsResp = await this.requestSite<{ keys?: Array<{ key: string }> }>(
            `/rest/api/3/dashboard/${encodeURIComponent(dashboardId)}/items/${encodeURIComponent(itemId)}/properties`
          );
          const keys = propsResp.keys?.map((k) => k.key) ?? [];
          const targetKey = keys.includes('config') ? 'config' : keys[0];
          if (targetKey) {
            const propVal = await this.requestSite<{ value?: Record<string, unknown> }>(
              `/rest/api/3/dashboard/${encodeURIComponent(dashboardId)}/items/${encodeURIComponent(itemId)}/properties/${encodeURIComponent(targetKey)}`
            );
            if (propVal?.value && typeof propVal.value === 'object') {
              config = propVal.value;
            }
          }
        } catch {
          // Gadget may have no saved item properties
        }

        const kind = classifyGadgetKind(g.moduleKey, g.uri, g.title, config);
        const statType =
          pickNonEmptyConfigString(config.statType, config.stattype) || undefined;
        const xStatType =
          pickNonEmptyConfigString(config.xstattype, config.xStatType) || undefined;
        const yStatType =
          pickNonEmptyConfigString(config.ystattype, config.yStatType) || undefined;

        let resolvedJql: string | undefined;
        let filterName: string | undefined;

        const rawFilterRef = pickNonEmptyConfigString(
          config.projectOrFilterId,
          config.filterId,
          config.filter
        );

        if (rawFilterRef.startsWith('project-')) {
          const projId = rawFilterRef.replace(/^project-/, '');
          resolvedJql = `project = ${projId} ORDER BY updated DESC`;
        } else if (rawFilterRef) {
          const resolved = await resolveFilter(rawFilterRef);
          if (resolved) {
            filterName = resolved.name;
            resolvedJql = resolved.jql.trim() || 'ORDER BY updated DESC';
          }
        }

        if (!resolvedJql) {
          const directJql = pickNonEmptyConfigString(config.jql);
          if (directJql) {
            resolvedJql = directJql;
          }
        }

        if (!resolvedJql) {
          if (kind === 'assigned-to-me') {
            resolvedJql =
              'assignee = currentUser() AND statusCategory != "Done" ORDER BY priority DESC';
          } else if (kind === 'in-progress') {
            resolvedJql =
              'assignee = currentUser() AND statusCategory = "In Progress" ORDER BY updated DESC';
          } else if (kind === 'created-vs-resolved') {
            resolvedJql = 'updated >= -90d ORDER BY created DESC';
          }
        }

        if (resolvedJql) {
          resolvedJql = applyGadgetConfigToJql(resolvedJql, config, kind);
        }

        let issues: Issue[] = [];
        let totalCount = 0;
        let statBuckets: DashboardStatBucket[] | undefined;
        let twoDimData: DashboardTwoDimData | undefined;
        let sampledCount: number | undefined;
        let error: string | undefined;
        const maxRows = Math.min(Math.max(Number(config.num) || 50, 10), 100);

        const isAggregateKind =
          kind === 'issue-stats' ||
          kind === 'pie-chart' ||
          kind === 'two-dimensional' ||
          kind === 'created-vs-resolved';

        if (resolvedJql) {
          try {
            if (isAggregateKind) {
              const extraFields = [statType, xStatType, yStatType].filter(
                (v): v is string => Boolean(v && /^customfield_\d+$/i.test(v))
              );
              const statsResp = await this.searchGadgetRawIssues(resolvedJql, extraFields, 3000);
              totalCount = statsResp.totalCount;
              if (statsResp.totalCount > statsResp.rawIssues.length) {
                sampledCount = statsResp.rawIssues.length;
              }
              if (kind === 'issue-stats' || kind === 'pie-chart') {
                statBuckets = aggregateRawIssuesByStat(statsResp.rawIssues, statType);
              } else if (kind === 'two-dimensional') {
                twoDimData = aggregateRawIssuesTwoDim(
                  statsResp.rawIssues,
                  xStatType,
                  yStatType
                );
              }
              const previewCap = kind === 'created-vs-resolved' ? 1000 : 50;
              issues = statsResp.rawIssues
                .slice(0, previewCap)
                .map((raw) => this.normalizeIssue(raw));
            } else {
              const page = await this.searchIssuesPage(resolvedJql, maxRows);
              issues = page.issues;
              totalCount = page.issues.length;
              if (!page.isLast && !this.isDataCenter) {
                const approx = await this.getApproximateIssueCount(resolvedJql);
                if (approx !== null && approx > totalCount) {
                  totalCount = approx;
                }
              }
            }
          } catch (err: any) {
            error = err?.message ?? 'Could not evaluate gadget JQL';
          }
        }

        return {
          id: itemId,
          title: String(g.title || filterName || 'Jira Gadget'),
          kind,
          moduleKey: g.moduleKey ? String(g.moduleKey) : undefined,
          uri: g.uri ? String(g.uri) : undefined,
          color: g.color ? String(g.color) : undefined,
          position: {
            column: Number(g.position?.column ?? 0),
            row: Number(g.position?.row ?? 0),
          },
          resolvedJql,
          filterName,
          statType,
          xStatType,
          yStatType,
          num: Number(config.num) || undefined,
          issues,
          totalCount,
          statBuckets,
          twoDimData,
          sampledCount,
          rawConfig: Object.keys(config).length > 0 ? config : undefined,
          error,
        };
      }
    );

    gadgets.sort((a, b) => a.position.row - b.position.row || a.position.column - b.position.column);

    return {
      id: meta.id,
      name: meta.name,
      description: meta.description,
      ownerName: meta.ownerName,
      viewUrl: meta.viewUrl,
      importedAt: new Date().toISOString(),
      gadgets,
    };
  }

  async getWorkspaceStatusTypes(workspaceId: string): Promise<AssetStatusOption[]> {
    if (this.globalStatusTypesCache) return this.globalStatusTypesCache;
    try {
      const resp = await this.requestAssets<any>(workspaceId, '/config/statustype');
      const parsed = extractStatusTypesFromResponse(resp);
      this.recordStatusTypes(parsed);
      this.globalStatusTypesCache = parsed;
      return parsed;
    } catch {
      return [];
    }
  }

  async getSchemaStatusTypes(
    workspaceId: string,
    objectSchemaId: string
  ): Promise<AssetStatusOption[]> {
    const cleanSchemaId = normalizeAssetId(objectSchemaId);
    if (!cleanSchemaId) return [];
    const cached = this.schemaStatusTypesCache.get(cleanSchemaId);
    if (cached) return cached;
    try {
      const resp = await this.requestAssets<any>(
        workspaceId,
        `/config/statustype?objectSchemaId=${encodeURIComponent(cleanSchemaId)}`
      );
      const parsed = extractStatusTypesFromResponse(resp);
      this.recordStatusTypes(parsed, cleanSchemaId);
      this.schemaStatusTypesCache.set(cleanSchemaId, parsed);
      return parsed;
    } catch {
      return [];
    }
  }

  private async getStatusTypesForScope(
    workspaceId: string,
    objectSchemaId?: string,
    allowedIds: string[] = []
  ): Promise<AssetStatusOption[]> {
    const cleanSchemaId = normalizeAssetId(objectSchemaId);
    const [globalTypes, schemaTypes] = await Promise.all([
      this.getWorkspaceStatusTypes(workspaceId),
      cleanSchemaId ? this.getSchemaStatusTypes(workspaceId, cleanSchemaId) : Promise.resolve([]),
    ]);

    const observedTypes = cleanSchemaId
      ? Array.from(this.observedStatusTypesBySchema.get(cleanSchemaId)?.values() ?? [])
      : [];
    const merged = mergeStatusTypeCatalogs(globalTypes, schemaTypes, observedTypes, cleanSchemaId);
    const mergedById = new Map(merged.map((st) => [st.id, st]));

    const missingIds: string[] = [];
    for (const id of allowedIds) {
      if (mergedById.has(id)) continue;
      const known = this.statusTypeById.get(id);
      if (known) {
        mergedById.set(id, known);
      } else if (!this.missingStatusTypeIds.has(id)) {
        missingIds.push(id);
      }
    }

    if (missingIds.length > 0) {
      await pMapLimit(missingIds.slice(0, 50), 5, async (id) => {
        try {
          const single = await this.requestAssets<any>(
            workspaceId,
            `/config/statustype/${encodeURIComponent(id)}`
          );
          const parsedList = extractStatusTypesFromResponse(
            Array.isArray(single) || Array.isArray(single?.values)
              ? single
              : single
              ? [single]
              : []
          );
          const resolved = parsedList[0];
          if (resolved) {
            this.recordStatusTypes([resolved], cleanSchemaId);
            mergedById.set(resolved.id, resolved);
          } else {
            this.missingStatusTypeIds.add(id);
          }
        } catch {
          this.missingStatusTypeIds.add(id);
        }
      });
    }

    return Array.from(mergedById.values());
  }

  async getObjectTypeAttributes(
    workspaceId: string,
    objectTypeId: string,
    schemaId?: string
  ): Promise<AssetTypeAttributeDef[]> {
    const cached = this.objectTypeAttrsCache.get(objectTypeId);
    if (cached) return cached;

    const resp = await this.requestAssets<any>(
      workspaceId,
      `/objecttype/${encodeURIComponent(objectTypeId)}/attributes`
    );
    const list: any[] = Array.isArray(resp)
      ? resp
      : Array.isArray(resp?.values)
      ? resp.values
      : [];

    let resolvedSchemaId =
      normalizeAssetId(schemaId) ?? this.objectTypeSchemaById.get(objectTypeId);
    if (!resolvedSchemaId) {
      for (const raw of list) {
        const candidate =
          normalizeAssetId(raw?.objectType?.objectSchemaId) ??
          normalizeAssetId(raw?.objectSchemaId);
        if (candidate) {
          resolvedSchemaId = candidate;
          break;
        }
      }
    }

    const hasStatusAttr = list.some(
      (raw) =>
        Number(raw?.type ?? 0) === 7 ||
        String(raw?.type ?? '').trim().toLowerCase() === 'status'
    );

    if (hasStatusAttr && !resolvedSchemaId) {
      try {
        const otMeta = await this.requestAssets<any>(
          workspaceId,
          `/objecttype/${encodeURIComponent(objectTypeId)}`
        );
        resolvedSchemaId =
          normalizeAssetId(otMeta?.objectSchemaId) ?? normalizeAssetId(otMeta?.objectSchema?.id);
      } catch {
        // Optional objectType metadata lookup
      }
    }

    if (resolvedSchemaId) {
      this.objectTypeSchemaById.set(objectTypeId, resolvedSchemaId);
    }

    let statusTypes: AssetStatusOption[] = [];
    if (hasStatusAttr) {
      const allowedIds: string[] = [];
      const seenAllowed = new Set<string>();
      for (const raw of list) {
        const isStatus =
          Number(raw?.type ?? 0) === 7 ||
          String(raw?.type ?? '').trim().toLowerCase() === 'status';
        if (!isStatus) continue;
        for (const id of parseAllowedStatusIds(raw)) {
          if (!seenAllowed.has(id)) {
            seenAllowed.add(id);
            allowedIds.push(id);
          }
        }
      }
      statusTypes = await this.getStatusTypesForScope(workspaceId, resolvedSchemaId, allowedIds);
    }

    const defs = list.map((raw) => {
      const def = mapJiraAttributeDef(raw, objectTypeId, statusTypes);
      this.attributeNameById.set(def.id, def.name);
      this.attributeKindById.set(def.id, def.kind);
      if (SERIAL_ATTR_REGEX.test(def.name)) {
        this.allSerialAttrNames.add(def.name);
      }
      return def;
    });

    this.objectTypeAttrsCache.set(objectTypeId, defs);
    return defs;
  }

  async getAssetObjectFull(
    workspaceId: string,
    objectId: string
  ): Promise<{ object: AssetObject; attributes: AssetTypeAttributeDef[] }> {
    const [rawObj, connectedIssueKeys] = await Promise.all([
      this.requestAssets<any>(workspaceId, `/object/${encodeURIComponent(objectId)}`),
      this.getAssetConnectedTickets(workspaceId, objectId).catch(() => [] as string[]),
    ]);

    const objectTypeId = String(rawObj.objectType?.id ?? rawObj.objectTypeId ?? '');
    const schemaId =
      normalizeAssetId(rawObj.objectType?.objectSchemaId) ??
      normalizeAssetId(rawObj.objectSchemaId);
    if (objectTypeId && schemaId) {
      this.objectTypeSchemaById.set(objectTypeId, schemaId);
    }
    this.recordObservedStatusesFromRawObject(rawObj, schemaId);

    const attributes = objectTypeId
      ? await this.getObjectTypeAttributes(workspaceId, objectTypeId, schemaId).catch(
          () => [] as AssetTypeAttributeDef[]
        )
      : [];

    const normalized = this.normalizeAssetObject(rawObj, schemaId);
    return {
      object: {
        ...normalized,
        connectedIssueKeys,
      },
      attributes,
    };
  }

  async updateAssetAttribute(
    workspaceId: string,
    objectId: string,
    objectTypeId: string,
    attributeId: string,
    values: string[]
  ): Promise<AssetObject> {
    const cleanValues = values
      .map((v) => v.trim())
      .filter((v) => v.length > 0)
      .map((v) => ({ value: v }));

    const [updated, connectedIssueKeys] = await Promise.all([
      this.requestAssets<any>(
        workspaceId,
        `/object/${encodeURIComponent(objectId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            objectTypeId,
            attributes: [
              {
                objectTypeAttributeId: attributeId,
                objectAttributeValues: cleanValues,
              },
            ],
          }),
        }
      ),
      this.getAssetConnectedTickets(workspaceId, objectId).catch(() => [] as string[]),
      objectTypeId
        ? this.getObjectTypeAttributes(workspaceId, objectTypeId).catch(
            () => [] as AssetTypeAttributeDef[]
          )
        : Promise.resolve([] as AssetTypeAttributeDef[]),
    ]);

    const normalized = this.normalizeAssetObject(updated);
    return {
      ...normalized,
      connectedIssueKeys,
    };
  }

  async createAssetObject(workspaceId: string, input: CreateAssetInput): Promise<AssetObject> {
    const defs = await this.getObjectTypeAttributes(
      workspaceId,
      input.objectTypeId,
      input.schemaId
    );
    let attributes = buildAssetCreateAttributesPayload(input, defs);
    if (attributes.length === 0) {
      attributes = [
        {
          objectTypeAttributeId: defs.find((d) => d.name.toLowerCase() === 'name')?.id ?? 'Name',
          objectAttributeValues: [{ value: input.label }],
        },
      ];
    }
    const created = await this.requestAssets<any>(workspaceId, '/object/create', {
      method: 'POST',
      body: JSON.stringify({
        objectTypeId: input.objectTypeId,
        attributes,
      }),
    });
    return this.normalizeAssetObject(created, input.schemaId);
  }

  async updateAssetObject(
    workspaceId: string,
    objectId: string,
    patch: Partial<AssetObject>
  ): Promise<void> {
    let objectTypeId = patch.objectTypeId;
    let schemaId = normalizeAssetId(patch.schemaId);
    if (!objectTypeId) {
      const existing = await this.requestAssets<any>(
        workspaceId,
        `/object/${encodeURIComponent(objectId)}`
      );
      objectTypeId = String(existing?.objectType?.id ?? existing?.objectTypeId ?? '');
      schemaId =
        schemaId ??
        normalizeAssetId(existing?.objectType?.objectSchemaId) ??
        normalizeAssetId(existing?.objectSchemaId);
    }
    if (!objectTypeId) {
      throw new Error('Could not resolve asset objectTypeId for update.');
    }

    const defs = await this.getObjectTypeAttributes(workspaceId, objectTypeId, schemaId);
    const attributes: Array<{
      objectTypeAttributeId: string;
      objectAttributeValues: Array<{ value: string }>;
    }> = [];

    if (patch.label !== undefined && patch.label.trim().length > 0) {
      const nameDef = defs.find((d) => d.name.toLowerCase() === 'name');
      if (nameDef) {
        attributes.push({
          objectTypeAttributeId: nameDef.id,
          objectAttributeValues: [{ value: patch.label.trim() }],
        });
      }
    }

    if (patch.status !== undefined) {
      const statusDef =
        defs.find((d) => d.name.toLowerCase() === 'status') ??
        defs.find((d) => d.kind === 'status');
      if (statusDef) {
        const statusLower = patch.status.trim().toLowerCase();
        const matchedStatus = statusDef.statusOptions?.find(
          (st) => st.id === patch.status || st.name.toLowerCase() === statusLower
        );
        attributes.push({
          objectTypeAttributeId: statusDef.id,
          objectAttributeValues: patch.status.trim()
            ? [{ value: matchedStatus ? matchedStatus.id : patch.status }]
            : [],
        });
      }
    }

    if (attributes.length > 0) {
      await this.requestAssets(workspaceId, `/object/${encodeURIComponent(objectId)}`, {
        method: 'PUT',
        body: JSON.stringify({ objectTypeId, attributes }),
      });
    }
  }

  async deleteAssetObject(workspaceId: string, objectId: string): Promise<void> {
    await this.requestAssets<void>(workspaceId, `/object/${encodeURIComponent(objectId)}`, {
      method: 'DELETE',
    });
  }

  async getAssetHistory(workspaceId: string, objectId: string): Promise<AssetHistoryEntry[]> {
    const raw = await this.requestAssets<any>(
      workspaceId,
      `/object/${encodeURIComponent(objectId)}/history`
    );
    const items: any[] = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.values)
      ? raw.values
      : Array.isArray(raw?.objectHistory)
      ? raw.objectHistory
      : [];

    const mapped: AssetHistoryEntry[] = items.map((entry: any, idx: number) => ({
      id: String(entry?.id ?? `ah-${idx}`),
      actorName: String(
        entry?.actor?.displayName ??
          entry?.actor?.name ??
          entry?.actor?.emailAddress ??
          entry?.actorName ??
          'System'
      ),
      affectedAttribute: String(
        entry?.affectedAttribute ?? entry?.attributeName ?? entry?.type ?? 'Object'
      ),
      oldValue:
        entry?.oldValue !== undefined && entry?.oldValue !== null
          ? String(entry.oldValue)
          : undefined,
      newValue:
        entry?.newValue !== undefined && entry?.newValue !== null
          ? String(entry.newValue)
          : undefined,
      created: String(entry?.created ?? new Date().toISOString()),
    }));

    return mapped.sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  }

  async getAssetAttachments(workspaceId: string, objectId: string): Promise<AssetAttachment[]> {
    const raw = await this.requestAssets<any>(
      workspaceId,
      `/attachments/object/${encodeURIComponent(objectId)}`
    );
    const items: any[] = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.values)
      ? raw.values
      : Array.isArray(raw?.attachments)
      ? raw.attachments
      : [];

    return items.map((att: any, idx: number) => ({
      id: String(att?.id ?? `att-${idx}`),
      filename: String(att?.filename ?? att?.name ?? 'attachment'),
      mimeType: att?.mimeType ? String(att.mimeType) : undefined,
      size:
        typeof att?.filesize === 'number'
          ? att.filesize
          : typeof att?.fileSize === 'number'
          ? att.fileSize
          : typeof att?.size === 'number'
          ? att.size
          : undefined,
      authorName: att?.author?.displayName
        ? String(att.author.displayName)
        : att?.author?.name
        ? String(att.author.name)
        : undefined,
      created: att?.created ? String(att.created) : undefined,
      url: att?.url ? String(att.url) : att?.content ? String(att.content) : undefined,
      comment: att?.comment ? String(att.comment) : undefined,
    }));
  }

  async getServiceDeskQueues(
    targetDeskId?: string
  ): Promise<{ serviceDesks: ServiceDesk[]; queues: ServiceQueue[] }> {
    const serviceDesks: ServiceDesk[] = [];
    let start = 0;
    let guard = 0;

    if (!targetDeskId) {
      let isLast = false;
      do {
        const desksResp = await this.requestSite<{
          values?: any[];
          isLastPage?: boolean;
        }>(`/rest/servicedeskapi/servicedesk?start=${start}&limit=50`);
        const values = desksResp.values ?? [];
        for (const d of values) {
          serviceDesks.push({
            id: String(d.id),
            projectKey: String(d.projectKey),
            projectName: String(d.projectName),
          });
        }
        isLast = Boolean(desksResp.isLastPage) || values.length < 50;
        start += values.length;
        guard += 1;
      } while (!isLast && guard < 4);
    }

    const deskIdsToFetch = targetDeskId
      ? [targetDeskId]
      : serviceDesks.map((d) => d.id);

    const queues: ServiceQueue[] = [];
    const projectByDesk = new Map(serviceDesks.map((d) => [d.id, d.projectKey]));

    await Promise.all(
      deskIdsToFetch.map(async (deskId) => {
        let qStart = 0;
        let qGuard = 0;
        let qIsLast = false;
        const fallbackProj = projectByDesk.get(deskId) ?? '';
        try {
          do {
            const qResp = await this.requestSite<{
              values?: any[];
              isLastPage?: boolean;
            }>(
              `/rest/servicedeskapi/servicedesk/${encodeURIComponent(
                deskId
              )}/queue?includeCount=true&start=${qStart}&limit=50`
            );
            const qValues = qResp.values ?? [];
            for (const q of qValues) {
              queues.push({
                id: String(q.id),
                serviceDeskId: String(deskId),
                name: String(q.name),
                jql: String(q.jql ?? (fallbackProj ? `project = ${fallbackProj}` : '')),
                issueCount: Number(q.issueCount ?? 0),
              });
            }
            qIsLast = Boolean(qResp.isLastPage) || qValues.length < 50;
            qStart += qValues.length;
            qGuard += 1;
          } while (!qIsLast && qGuard < 6);
        } catch {
          // ignore individual queue load error
        }
      })
    );

    return { serviceDesks, queues };
  }

  async getQueueIssues(
    serviceDeskId: string,
    queueId: string,
    maxResults = 100,
    initialStart = 0
  ): Promise<{ issues: Issue[]; total: number; isLastPage: boolean }> {
    await this.ensureDiscoveredFields();
    if (!this.cachedAccountId) {
      try {
        const meRaw = await this.requestSite<any>('/rest/api/3/myself');
        const me = mapUser(meRaw);
        if (me?.accountId) {
          this.cachedAccountId = me.accountId;
        }
      } catch {
        // optional fallback
      }
    }

    const safeDesk = encodeURIComponent(serviceDeskId);
    const safeQueue = encodeURIComponent(queueId);

    const queueMetaPromise = this.requestSite<{ issueCount?: number }>(
      `/rest/servicedeskapi/servicedesk/${safeDesk}/queue/${safeQueue}?includeCount=true`
    ).catch(() => null);

    const collected: Issue[] = [];
    let start = Math.max(0, initialStart);
    let guard = 0;
    let isLastPage = true;
    let reportedTotal: number | undefined;

    do {
      const limit = Math.min(50, Math.max(1, maxResults - collected.length));
      const resp = await this.requestSite<{
        values?: any[];
        isLastPage?: boolean;
        total?: number;
      }>(
        `/rest/servicedeskapi/servicedesk/${safeDesk}/queue/${safeQueue}/issue?start=${start}&limit=${limit}`
      );
      const rows = resp.values ?? [];
      for (const item of rows) {
        const normalized = this.normalizeIssue(item, this.cachedAccountId);
        collected.push({
          ...normalized,
          serviceDeskId: String(serviceDeskId),
          queueIds: Array.from(
            new Set([...(normalized.queueIds ?? []), String(queueId)])
          ),
        });
      }
      if (typeof resp.total === 'number' && Number.isFinite(resp.total)) {
        reportedTotal = resp.total;
      }
      isLastPage = Boolean(resp.isLastPage) || rows.length === 0;
      start += rows.length;
      guard += 1;
    } while (!isLastPage && collected.length < maxResults && guard < 4);

    // Enrich SLAs best-effort on up to 15 open issues missing SLAs
    const needSla = collected
      .filter((i) => i.status.category !== 'done' && (!i.slas || i.slas.length === 0))
      .slice(0, 15);
    await pMapLimit(needSla, 5, async (issue) => {
      try {
        const slaResp = await this.requestSite<{ values?: any[] }>(
          `/rest/servicedeskapi/request/${encodeURIComponent(issue.key)}/sla`
        );
        if (Array.isArray(slaResp.values)) {
          issue.slas = slaResp.values.map(
            (s): SlaMetric => ({
              id: String(s.id),
              name: String(s.name),
              ongoingCycle: s.ongoingCycle
                ? {
                    breached: Boolean(s.ongoingCycle.breached),
                    paused: Boolean(s.ongoingCycle.paused),
                    remainingMillis: Number(s.ongoingCycle.remainingTime?.millis ?? 0),
                    goalMillis: Number(s.ongoingCycle.goalDuration?.millis ?? 0),
                    elapsedMillis: Number(s.ongoingCycle.elapsedTime?.millis ?? 0),
                    startedAtMs: Date.now(),
                  }
                : undefined,
            })
          );
        }
      } catch {
        // optional SLA enrichment
      }
    });

    const queueMeta = await queueMetaPromise;
    const metaCount =
      queueMeta &&
      typeof queueMeta.issueCount === 'number' &&
      Number.isFinite(queueMeta.issueCount)
        ? queueMeta.issueCount
        : undefined;

    const total =
      metaCount !== undefined
        ? Math.max(metaCount, initialStart + collected.length)
        : isLastPage
        ? initialStart + collected.length
        : Math.max(initialStart + collected.length, reportedTotal ?? initialStart + collected.length);

    return {
      issues: collected,
      total,
      isLastPage,
    };
  }

  async syncWorkspace(): Promise<LiveWorkspaceSyncResult> {
    const warnings: string[] = [];
    try {
      const meRaw = await this.requestSite<any>('/rest/api/3/myself');
      const user = mapUser(meRaw);
      if (user?.accountId) {
        this.cachedAccountId = user.accountId;
      }
      const [meta] = await Promise.all([
        this.discoverMetadata(),
        this.ensureDiscoveredFields(),
      ]);

      // Status ID -> Name catalog for resolving Agile board columns
      const statusNameById = new Map<string, string>();
      try {
        const statusesRaw = await this.requestSite<any[]>('/rest/api/3/status');
        for (const st of Array.isArray(statusesRaw) ? statusesRaw : []) {
          if (st?.id && st?.name) {
            statusNameById.set(String(st.id), String(st.name));
          }
        }
      } catch {
        // optional
      }

      // Projects (Data Center uses /rest/api/2/project; Cloud paginates /rest/api/3/project/search)
      const rawProjects: any[] = [];
      if (this.isDataCenter) {
        try {
          const allProj = await this.requestSite<any[]>('/rest/api/2/project');
          if (Array.isArray(allProj)) {
            rawProjects.push(...allProj);
          }
        } catch (err: any) {
          warnings.push(`Projects sync warning: ${err.message}`);
        }
      } else {
        try {
          let pStart = 0;
          let pGuard = 0;
          let pIsLast = false;
          do {
            const projResp = await this.requestSite<{ values?: any[]; isLast?: boolean }>(
              `/rest/api/3/project/search?startAt=${pStart}&maxResults=50`
            );
            const batch = projResp.values ?? [];
            rawProjects.push(...batch);
            pIsLast = Boolean(projResp.isLast) || batch.length < 50;
            pStart += batch.length;
            pGuard += 1;
          } while (!pIsLast && pGuard < 5);
        } catch {
          try {
            const allProj = await this.requestSite<any[]>('/rest/api/3/project');
            if (Array.isArray(allProj)) {
              rawProjects.push(...allProj);
            }
          } catch (err: any) {
            warnings.push(`Projects sync warning: ${err.message}`);
          }
        }
      }

      const projects: Project[] = rawProjects.map((p) => ({
        id: String(p.id),
        key: String(p.key),
        name: String(p.name),
        projectTypeKey:
          p.projectTypeKey === 'service_desk' || p.projectTypeKey === 'business'
            ? p.projectTypeKey
            : 'software',
        lead: mapUser(p.lead),
        description: p.description ? String(p.description) : undefined,
        color: pickAvatarColor(String(p.key)),
      }));

      // Issues via modern POST /rest/api/3/search/jql:
      // Always fetch dedicated personal work items in parallel so org-wide updates never crowd out "My Work"
      const currentAccountId = user?.accountId;
      let anyIssueQuerySucceeded = false;
      let lastIssueError: string | undefined;

      const projectKeys = projects.map((p) => p.key).slice(0, 25);
      const workspaceCandidateQueries: string[] = [];
      if (projectKeys.length > 0) {
        const quoted = projectKeys.map((k) => `"${k.replace(/"/g, '')}"`).join(', ');
        workspaceCandidateQueries.push(`project IN (${quoted}) AND updated >= -180d ORDER BY updated DESC`);
        workspaceCandidateQueries.push(`project IN (${quoted}) ORDER BY updated DESC`);
      }
      workspaceCandidateQueries.push('updated >= -180d ORDER BY updated DESC');

      const [
        myOpenAssigned,
        myWatchedOpen,
        myRecentAssigned,
        myOpenReported,
        workspaceEpics,
        workspaceFeed,
      ] = await Promise.all([
          (async () => {
            for (const jql of [
              'assignee = currentUser() AND statusCategory != "Done" ORDER BY priority DESC, updated DESC',
              'assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC',
            ]) {
              try {
                const res = await this.searchIssues(jql, 250, currentAccountId);
                anyIssueQuerySucceeded = true;
                return res;
              } catch (err: any) {
                lastIssueError = err?.message ?? 'Personal assigned search failed';
              }
            }
            return [] as Issue[];
          })(),
          (async () => {
            try {
              const res = await this.searchIssues(
                'watcher = currentUser() AND statusCategory != "Done" ORDER BY updated DESC',
                100,
                currentAccountId
              );
              anyIssueQuerySucceeded = true;
              return res.map((i) => ({ ...i, watching: true }));
            } catch {
              return [] as Issue[];
            }
          })(),
          (async () => {
            try {
              const res = await this.searchIssues(
                'assignee = currentUser() AND updated >= -90d ORDER BY updated DESC',
                50,
                currentAccountId
              );
              anyIssueQuerySucceeded = true;
              return res;
            } catch {
              return [] as Issue[];
            }
          })(),
          (async () => {
            try {
              const res = await this.searchIssues(
                'reporter = currentUser() AND statusCategory != "Done" ORDER BY updated DESC',
                50,
                currentAccountId
              );
              anyIssueQuerySucceeded = true;
              return res;
            } catch {
              return [] as Issue[];
            }
          })(),
          (async () => {
            for (const jql of [
              'issuetype = Epic AND statusCategory != "Done" ORDER BY updated DESC',
              'issuetype = Epic ORDER BY updated DESC',
            ]) {
              try {
                const res = await this.searchIssues(jql, 100, currentAccountId);
                anyIssueQuerySucceeded = true;
                if (res.length > 0) return res;
              } catch {
                // ignore if instance has no Epic issue type
              }
            }
            return [] as Issue[];
          })(),
          (async () => {
            for (const candidateJql of workspaceCandidateQueries) {
              try {
                const batch = await this.searchIssues(candidateJql, 150, currentAccountId);
                anyIssueQuerySucceeded = true;
                if (batch.length > 0) return batch;
              } catch (err: any) {
                lastIssueError = err?.message ?? 'Workspace issue search failed';
              }
            }
            return [] as Issue[];
          })(),
        ]);

      const issues = mergeDeduplicatedIssues([
        myOpenAssigned,
        myWatchedOpen,
        myRecentAssigned,
        myOpenReported,
        workspaceEpics,
        workspaceFeed,
      ]);

      if (!anyIssueQuerySucceeded && lastIssueError) {
        throw new Error(lastIssueError);
      }
      if (issues.length === 0 && lastIssueError) {
        warnings.push(`Some issue queries failed: ${lastIssueError}`);
      }

      // Saved Filters
      let savedFilters: SavedFilter[] = [];
      try {
        const filtersEndpoint = this.isDataCenter
          ? '/rest/api/2/filter/favourite'
          : '/rest/api/3/filter/my?includeFavourites=true';
        const filtersRaw = await this.requestSite<any[]>(filtersEndpoint);
        savedFilters = (filtersRaw ?? []).map((f) => ({
          id: String(f.id),
          name: String(f.name),
          jql: String(f.jql ?? ''),
          favorite: Boolean(f.favourite),
          description: f.description ? String(f.description) : undefined,
        }));
      } catch {
        warnings.push('Could not load Jira saved filters.');
      }

      // Agile Boards & Sprints (paginated up to 2 pages, bounded concurrency)
      const boards: Board[] = [];
      const sprints: Sprint[] = [];
      try {
        const rawBoards: any[] = [];
        let bStart = 0;
        let bGuard = 0;
        let bIsLast = false;
        do {
          const boardsResp = await this.requestSite<{ values?: any[]; isLast?: boolean }>(
            `/rest/agile/1.0/board?startAt=${bStart}&maxResults=50`
          );
          const batch = boardsResp.values ?? [];
          rawBoards.push(...batch);
          bIsLast = Boolean(boardsResp.isLast) || batch.length < 50;
          bStart += batch.length;
          bGuard += 1;
        } while (!bIsLast && bGuard < 2);

        const hydratedBoards = await pMapLimit(rawBoards.slice(0, 25), 5, async (b) => {
          let columns: Board['columns'] = [
            { name: 'To Do', statuses: ['To Do', 'Open', 'Backlog'] },
            { name: 'In Progress', statuses: ['In Progress', 'In Review'] },
            { name: 'Done', statuses: ['Done', 'Closed', 'Resolved'] },
          ];
          try {
            const cfg = await this.requestSite<any>(`/rest/agile/1.0/board/${b.id}/configuration`);
            if (Array.isArray(cfg.columnConfig?.columns)) {
              columns = cfg.columnConfig.columns.map((c: any) => ({
                name: String(c.name),
                statuses: Array.isArray(c.statuses)
                  ? c.statuses.map((s: any) => statusNameById.get(String(s.id)) ?? String(s.name ?? s.id))
                  : [],
                wipLimit: typeof c.max === 'number' ? c.max : undefined,
              }));
            }
          } catch {
            // fallback columns
          }

          const boardProjectKey = b.location?.projectKey
            ? String(b.location.projectKey)
            : projects[0]?.key ?? 'PLAT';

          const board: Board = {
            id: String(b.id),
            name: String(b.name),
            type: b.type === 'scrum' ? 'scrum' : 'kanban',
            projectKey: boardProjectKey,
            columns,
          };

          const boardSprints: Sprint[] = [];
          if (b.type === 'scrum') {
            try {
              const sprResp = await this.requestSite<{ values?: any[] }>(
                `/rest/agile/1.0/board/${b.id}/sprint?state=active,future`
              );
              for (const s of sprResp.values ?? []) {
                boardSprints.push({
                  id: String(s.id),
                  name: String(s.name),
                  state: s.state === 'active' || s.state === 'closed' ? s.state : 'future',
                  goal: s.goal ? String(s.goal) : undefined,
                  startDate: s.startDate ? String(s.startDate) : undefined,
                  endDate: s.endDate ? String(s.endDate) : undefined,
                  boardId: String(b.id),
                });
              }
            } catch {
              // ignore board without sprint support
            }
          }
          return { board, boardSprints };
        });

        for (const entry of hydratedBoards) {
          boards.push(entry.board);
          sprints.push(...entry.boardSprints);
        }
      } catch {
        warnings.push('Agile boards API unavailable.');
      }

      // Service Desks & Queues (paginated)
      let serviceDesks: ServiceDesk[] = [];
      let queues: ServiceQueue[] = [];
      try {
        const sdRes = await this.getServiceDeskQueues();
        serviceDesks = sdRes.serviceDesks;
        queues = sdRes.queues;
      } catch {
        warnings.push('JSM Service Desk queues unavailable.');
      }

      // Tag issues belonging to a discovered JSM Service Desk with serviceDeskId & enrich SLAs/Approvals
      const deskIdByProject = new Map(serviceDesks.map((d) => [d.projectKey, d.id]));
      for (const issue of issues) {
        if (!issue.serviceDeskId) {
          const did = deskIdByProject.get(issue.projectKey);
          if (did) issue.serviceDeskId = did;
        }
      }

      const sdKeys = new Set(serviceDesks.map((d) => d.projectKey));
      const jsmIssues = issues
        .filter((i) => sdKeys.has(i.projectKey))
        .sort((a, b) => {
          const aMine = a.assignee?.accountId === currentAccountId ? 1 : 0;
          const bMine = b.assignee?.accountId === currentAccountId ? 1 : 0;
          return bMine - aMine;
        })
        .slice(0, 20);
      await pMapLimit(jsmIssues, 5, async (issue) => {
        try {
          const slaResp = await this.requestSite<{ values?: any[] }>(
            `/rest/servicedeskapi/request/${encodeURIComponent(issue.key)}/sla`
          );
          if (Array.isArray(slaResp.values)) {
            issue.slas = slaResp.values.map(
              (s): SlaMetric => ({
                id: String(s.id),
                name: String(s.name),
                ongoingCycle: s.ongoingCycle
                  ? {
                      breached: Boolean(s.ongoingCycle.breached),
                      paused: Boolean(s.ongoingCycle.paused),
                      remainingMillis: Number(s.ongoingCycle.remainingTime?.millis ?? 0),
                      goalMillis: Number(s.ongoingCycle.goalDuration?.millis ?? 0),
                      elapsedMillis: Number(s.ongoingCycle.elapsedTime?.millis ?? 0),
                      startedAtMs: Date.now(),
                    }
                  : undefined,
              })
            );
          }
        } catch {
          // optional
        }

        try {
          const appResp = await this.requestSite<{ values?: any[] }>(
            `/rest/servicedeskapi/request/${encodeURIComponent(issue.key)}/approval`
          );
          if (Array.isArray(appResp.values) && appResp.values.length > 0) {
            issue.approvals = appResp.values.map(
              (a): ApprovalItem => ({
                id: String(a.id),
                name: String(a.name),
                finalDecision: a.finalDecision ?? 'pending',
                canAnswerApproval: Boolean(a.canAnswerApproval),
                approvers: Array.isArray(a.approvers)
                  ? a.approvers.map((ap: any) => ({
                      user: mapUser(ap.approver) ?? { accountId: 'approver', displayName: 'Approver' },
                      decision: ap.approverDecision ?? 'pending',
                    }))
                  : [],
              })
            );
          }
        } catch {
          // optional
        }
      });

      // JSM Cloud Assets
      const assetSchemas: AssetSchema[] = [];
      const assetObjectTypes: AssetObjectType[] = [];
      let assetObjects: AssetObject[] = [];
      let assetsTotalCount = 0;

      if (meta.assetsWorkspaceId) {
        try {
          let schemasResp: { values?: any[] };
          try {
            schemasResp = await this.requestAssets<{ values?: any[] }>(
              meta.assetsWorkspaceId,
              '/objectschema/list?includeCounts=true&maxResults=100'
            );
          } catch {
            schemasResp = await this.requestAssets<{ values?: any[] }>(
              meta.assetsWorkspaceId,
              '/objectschema/list'
            );
          }
          const rawSchemas = schemasResp.values ?? [];

          await pMapLimit(rawSchemas, 5, async (sch) => {
            const sid = String(sch.id);
            assetSchemas.push({
              id: sid,
              name: String(sch.name),
              key: String(sch.objectSchemaKey ?? sch.name.slice(0, 3).toUpperCase()),
              description: sch.description ? String(sch.description) : undefined,
              objectCount: Number(sch.objectCount ?? 0),
            });

            await Promise.all([
              (async () => {
                try {
                  let otResp: any;
                  try {
                    otResp = await this.requestAssets<any>(
                      meta.assetsWorkspaceId!,
                      `/objectschema/${sid}/objecttypes/flat?includeObjectCounts=true`
                    );
                  } catch {
                    otResp = await this.requestAssets<any>(
                      meta.assetsWorkspaceId!,
                      `/objectschema/${sid}/objecttypes/flat`
                    );
                  }
                  const otList = Array.isArray(otResp)
                    ? otResp
                    : Array.isArray(otResp?.values)
                    ? otResp.values
                    : [];
                  for (const ot of otList) {
                    const otId = String(ot.id);
                    if (otId && sid) {
                      this.objectTypeSchemaById.set(otId, sid);
                    }
                    assetObjectTypes.push({
                      id: otId,
                      schemaId: sid,
                      parentObjectTypeId: ot.parentObjectTypeId
                        ? String(ot.parentObjectTypeId)
                        : undefined,
                      name: String(ot.name),
                      icon: 'server',
                      description: ot.description ? String(ot.description) : undefined,
                      objectCount: Number(ot.objectCount ?? 0),
                    });
                  }
                } catch {
                  // ignore object types failure
                }
              })(),
              this.loadSchemaAttributes(meta.assetsWorkspaceId!, sid),
            ]);
          });

          // Authoritative safety net when counts are omitted or 0 on schemas/object types
          for (const sch of assetSchemas) {
            const schemaTypes = assetObjectTypes.filter((ot) => ot.schemaId === sch.id);
            if (sch.objectCount === 0) {
              const summedTypes = schemaTypes.reduce((sum, ot) => sum + ot.objectCount, 0);
              if (summedTypes > 0) {
                sch.objectCount = summedTypes;
              } else {
                const schemaTotal = await this.getAssetsAqlTotalCount(
                  meta.assetsWorkspaceId,
                  `objectSchemaId = ${sch.id}`
                );
                if (schemaTotal !== null && schemaTotal > 0) {
                  sch.objectCount = schemaTotal;
                }
              }
            }
            if (
              sch.objectCount > 0 &&
              schemaTypes.length > 0 &&
              schemaTypes.every((ot) => ot.objectCount === 0)
            ) {
              const subset = schemaTypes.slice(0, 30);
              await pMapLimit(subset, 5, async (ot) => {
                const typeTotal = await this.getAssetsAqlTotalCount(
                  meta.assetsWorkspaceId!,
                  `objectTypeId = ${ot.id}`
                );
                if (typeTotal !== null && typeTotal > 0) {
                  ot.objectCount = typeTotal;
                }
              });
            }
          }

          if (assetSchemas.length > 0) {
            const primarySchema = assetSchemas[0];
            try {
              const page = await this.searchAssetsAql(
                meta.assetsWorkspaceId,
                `objectSchemaId = ${primarySchema.id}`,
                0,
                100,
                primarySchema.id
              );
              assetObjects = page.objects;
              primarySchema.objectCount = Math.max(primarySchema.objectCount, page.total);
              assetsTotalCount = page.total || primarySchema.objectCount;
            } catch {
              try {
                const pageByName = await this.searchAssetsAql(
                  meta.assetsWorkspaceId,
                  `objectSchema = "${primarySchema.name.replace(/"/g, '\\"')}"`,
                  0,
                  100,
                  primarySchema.id
                );
                assetObjects = pageByName.objects;
                primarySchema.objectCount = Math.max(primarySchema.objectCount, pageByName.total);
                assetsTotalCount = pageByName.total || primarySchema.objectCount;
              } catch (err: any) {
                warnings.push(`Assets schema "${primarySchema.name}": ${err.message}`);
              }
            }
          }

          // Populate inverse inbound references across loaded assets
          const objById = new Map(assetObjects.map((o) => [o.id, o]));
          for (const obj of assetObjects) {
            for (const ref of obj.references) {
              if (ref.direction === 'outbound') {
                const target = objById.get(ref.targetObjectId);
                if (
                  target &&
                  !target.references.some(
                    (r) => r.targetObjectId === obj.id && r.direction === 'inbound'
                  )
                ) {
                  target.references.push({
                    targetObjectId: obj.id,
                    label: ref.label,
                    direction: 'inbound',
                  });
                }
              }
            }
          }
        } catch (err: any) {
          warnings.push(`JSM Assets sync warning: ${err.message}`);
        }
      }

      return {
        ok: true,
        user,
        projects,
        issues,
        boards,
        sprints,
        serviceDesks,
        queues,
        assetSchemas,
        assetObjectTypes,
        assetObjects,
        assetsTotalCount,
        serialAttributeNames: Array.from(this.allSerialAttrNames),
        savedFilters,
        warnings,
      };
    } catch (err: any) {
      return {
        ok: false,
        projects: [],
        issues: [],
        boards: [],
        sprints: [],
        serviceDesks: [],
        queues: [],
        assetSchemas: [],
        assetObjectTypes: [],
        assetObjects: [],
        savedFilters: [],
        warnings,
        error: err?.message ?? 'Workspace sync failed.',
      };
    }
  }

  async pollUpdates(
    req: LiveWatchPollRequest
  ): Promise<{ issues: Issue[]; checkedAt: string; evaluatedQueueIds: string[] }> {
    await this.ensureDiscoveredFields();
    if (!this.cachedAccountId) {
      try {
        const meRaw = await this.requestSite<any>('/rest/api/3/myself');
        const me = mapUser(meRaw);
        if (me?.accountId) {
          this.cachedAccountId = me.accountId;
        }
      } catch {
        // optional fallback
      }
    }

    const checkedAt = new Date().toISOString();

    if (req.scopeMode === 'all-projects') {
      const jql = buildDeltaPollJql(req.sinceIso, []);
      const issues = await this.searchIssues(jql, 40, this.cachedAccountId);
      return { issues, checkedAt, evaluatedQueueIds: [] };
    }

    if (req.scopeMode === 'my-work-only') {
      if (!req.includePersonal) {
        return { issues: [], checkedAt, evaluatedQueueIds: [] };
      }
      const jql = buildPersonalDeltaJql(req.sinceIso);
      const issues = await this.searchIssues(jql, 30, this.cachedAccountId);
      return { issues, checkedAt, evaluatedQueueIds: [] };
    }

    // Selected Queues Only / Selected Queues + My Work
    const tasks: Array<Promise<Issue[]>> = [];
    const shouldIncludePersonal = req.scopeMode !== 'selected-queues-only' && req.includePersonal;

    if (shouldIncludePersonal) {
      tasks.push(
        this.searchIssues(
          buildPersonalDeltaJql(req.sinceIso),
          30,
          this.cachedAccountId
        ).catch(() => [] as Issue[])
      );
    }

    if (req.watchedProjectKeys.length > 0) {
      tasks.push(
        this.searchIssues(
          buildProjectDeltaJql(req.watchedProjectKeys, req.sinceIso),
          40,
          this.cachedAccountId
        ).catch(() => [] as Issue[])
      );
    }

    const sinceMs = Date.parse(req.sinceIso);
    const cutoffMs = Number.isNaN(sinceMs) ? Date.now() - 5 * 60_000 : sinceMs - 60_000;
    const evaluatedQueueIds: string[] = [];

    const watchedTargets = req.watchedQueues.slice(0, 20);
    if (watchedTargets.length > 0) {
      tasks.push(
        pMapLimit(watchedTargets, 5, async (q): Promise<Issue[]> => {
          try {
            const jql = buildQueueDeltaJql(q.jql, req.sinceIso);
            const qIssues = await this.searchIssues(jql, 25, this.cachedAccountId);
            evaluatedQueueIds.push(q.id);
            return qIssues.map((iss) => ({
              ...iss,
              queueIds: Array.from(new Set([...(iss.queueIds ?? []), q.id])),
            }));
          } catch {
            if (!q.serviceDeskId || q.sourceKind === 'dashboard-gadget') {
              return [] as Issue[];
            }
            try {
              const qResp = await this.requestSite<{ values?: any[] }>(
                `/rest/servicedeskapi/servicedesk/${q.serviceDeskId}/queue/${q.id}/issue?limit=25`
              );
              evaluatedQueueIds.push(q.id);
              return (qResp.values ?? [])
                .map((item) => this.normalizeIssue(item, this.cachedAccountId))
                .filter((iss) => (Date.parse(iss.updated) || 0) >= cutoffMs)
                .map((iss) => ({
                  ...iss,
                  queueIds: Array.from(new Set([...(iss.queueIds ?? []), q.id])),
                }));
            } catch {
              return [] as Issue[];
            }
          }
        }).then((groups) => groups.flat())
      );
    }

    if (tasks.length === 0) {
      return { issues: [], checkedAt, evaluatedQueueIds: [] };
    }

    const batches = await Promise.all(tasks);
    return {
      issues: mergeDeduplicatedIssues(batches),
      checkedAt,
      evaluatedQueueIds,
    };
  }
}
