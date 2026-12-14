import { adfToPlainText, isAdfDocument, textToAdf } from './adf';
import type {
  IssueDetailField,
  IssueFieldKind,
  IssueFieldOption,
} from './types';

const SKIP_FIELD_KEYS = new Set([
  'summary',
  'description',
  'status',
  'comment',
  'worklog',
  'attachment',
  'subtasks',
  'issuelinks',
  'watches',
  'votes',
  'created',
  'updated',
  'creator',
  'project',
  'issuetype',
  'assignee',
  'reporter',
  'priority',
  'labels',
  'duedate',
  'parent',
  'timetracking',
  'timespent',
  'timeoriginalestimate',
  'timeestimate',
  'aggregatetimespent',
  'aggregatetimeoriginalestimate',
  'aggregatetimeestimate',
  'workratio',
  'progress',
  'aggregateprogress',
  'lastViewed',
  'statuscategorychangedate',
  'issuerestriction',
  'security',
  'thumbnail',
  'resolutiondate',
  'customfield_10019', // Rank
  'customfield_10020', // Sprint
  'customfield_10014', // Legacy Epic Link
  'customfield_10016', // Story Points
  'customfield_10015', // Start date (if handled separately)
]);

const SKIP_SCHEMA_CUSTOMS = [
  'gh-lexo-rank',
  'gh-sprint',
  'gh-epic-link',
  'sd-sla-field',
  'jira-development-integration-plugin',
];

const PRIORITY_FIELD_NAMES = [
  'request type',
  'components',
  'urgency',
  'impact',
  'organizations',
  'request participants',
  'team',
  'category',
  'department',
  'change type',
  'change risk',
  'change reason',
  'resolution',
  'environment',
];

function isSlaBlob(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return 'ongoingCycle' in obj || 'completedCycles' in obj;
}

function isDevSummaryString(val: unknown): boolean {
  return (
    typeof val === 'string' &&
    (val.startsWith('{pullrequest=') ||
      val.startsWith('{repository=') ||
      val.startsWith('{build='))
  );
}

function formatSingleValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') {
    if (isDevSummaryString(val)) return '';
    return val;
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (isAdfDocument(val)) {
    return adfToPlainText(val).trim();
  }
  if (typeof val !== 'object') return String(val);

  const obj = val as Record<string, any>;
  if (isSlaBlob(obj)) return '';

  // JSM Request Type object (customfield_10010)
  if (obj.requestType?.name) {
    return String(obj.requestType.name);
  }

  // Cascading select
  if (typeof obj.value === 'string' && obj.child && typeof obj.child.value === 'string') {
    return `${obj.value} → ${obj.child.value}`;
  }

  // Jira Assets object reference
  if (obj.objectKey && obj.label) {
    return `${obj.objectKey} · ${obj.label}`;
  }

  const candidate =
    obj.displayName ??
    obj.name ??
    obj.value ??
    obj.label ??
    obj.title ??
    obj.key;
  if (candidate !== undefined && candidate !== null && typeof candidate !== 'object') {
    return String(candidate);
  }

  return '';
}

export function formatJiraFieldDisplayValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (Array.isArray(raw)) {
    return raw.map(formatSingleValue).filter(Boolean).join(', ');
  }
  return formatSingleValue(raw);
}

function normalizeAllowedValues(rawAllowed: unknown): IssueFieldOption[] | undefined {
  if (!Array.isArray(rawAllowed) || rawAllowed.length === 0) return undefined;
  const options: IssueFieldOption[] = [];
  for (const opt of rawAllowed) {
    if (opt == null) continue;
    if (typeof opt === 'string') {
      options.push({ id: opt, label: opt, value: opt });
      continue;
    }
    if (typeof opt === 'object') {
      const o = opt as Record<string, any>;
      const id = String(o.id ?? o.accountId ?? o.key ?? o.value ?? o.name ?? '');
      const label = String(
        o.displayName ?? o.name ?? o.value ?? o.label ?? o.title ?? id
      );
      if (!id && !label) continue;
      options.push({
        id: id || label,
        label,
        value: o.value !== undefined ? String(o.value) : undefined,
      });
    }
  }
  return options.length > 0 ? options : undefined;
}

function inferFieldKind(
  key: string,
  meta: Record<string, any> | undefined,
  rawValue: unknown,
  allowedValues?: IssueFieldOption[]
): IssueFieldKind {
  if (!meta) return 'readonly';

  const schema = meta.schema ?? {};
  const schemaType = String(schema.type ?? '').toLowerCase();
  const schemaItems = String(schema.items ?? '').toLowerCase();
  const schemaCustom = String(schema.custom ?? '').toLowerCase();

  if (key === 'components' || schemaItems === 'component') return 'components';
  if (key === 'labels' || schemaCustom.includes(':labels')) return 'labels';
  if (schemaType === 'user') return 'user';
  if (schemaType === 'array' && schemaItems === 'user') return 'users';
  if (schemaType === 'date') return 'date';
  if (schemaType === 'datetime') return 'datetime';
  if (schemaType === 'number') return 'number';
  if (schemaCustom.includes(':url')) return 'url';
  if (schemaCustom.includes(':textarea') || key === 'environment' || isAdfDocument(rawValue)) {
    return 'textarea';
  }
  if (
    schemaCustom.includes('cmdb') ||
    schemaCustom.includes('insight') ||
    schemaCustom.includes('cascadingselect')
  ) {
    return 'readonly';
  }
  if (schemaCustom.includes('sd-customerrequesttype') && !allowedValues?.length) {
    return 'readonly';
  }
  if (
    schemaCustom.includes(':multiselect') ||
    schemaCustom.includes(':multicheckboxes') ||
    (schemaType === 'array' && (schemaItems === 'option' || Boolean(allowedValues?.length)))
  ) {
    return 'multiselect';
  }
  if (
    schemaCustom.includes(':select') ||
    schemaCustom.includes(':radiobuttons') ||
    schemaCustom.includes('vp-origin') ||
    key === 'resolution' ||
    schemaType === 'option' ||
    (schemaType !== 'array' && Boolean(allowedValues?.length))
  ) {
    return 'select';
  }
  if (schemaType === 'string' || schemaCustom.includes(':textfield')) {
    return 'text';
  }
  return 'readonly';
}

function isFieldEditable(key: string, kind: IssueFieldKind, meta?: Record<string, any>): boolean {
  if (!meta || kind === 'readonly') return false;
  if (key === 'resolutiondate') return false;
  const ops: string[] = Array.isArray(meta.operations) ? meta.operations : [];
  if (ops.length === 0) return true;
  return ops.includes('set') || ops.includes('add') || ops.includes('edit');
}

/**
 * Parses a single Jira field metadata object (`editmeta`, `transitions.fields`, or `createmeta`)
 * into an `IssueDetailField`.
 */
export function parseJiraFieldMetadata(
  key: string,
  meta: Record<string, any> | undefined,
  rawValue?: unknown,
  fallbackName?: string
): IssueDetailField {
  const effectiveRaw = rawValue !== undefined ? rawValue : meta?.defaultValue ?? null;
  const schemaCustom = String(meta?.schema?.custom ?? '');
  const allowedValues = normalizeAllowedValues(meta?.allowedValues);
  const kind = inferFieldKind(key, meta, effectiveRaw, allowedValues);
  const editable = isFieldEditable(key, kind, meta);
  const displayValue = formatJiraFieldDisplayValue(effectiveRaw);

  return {
    key,
    name: String(meta?.name ?? fallbackName ?? key),
    kind,
    editable,
    required: Boolean(meta?.required),
    displayValue,
    rawValue: effectiveRaw,
    allowedValues,
    schemaCustom: schemaCustom || undefined,
  };
}

/**
 * Formats a timestamp or local date-time string into Jira Cloud REST API v3 worklog `started` format
 * (`YYYY-MM-DDTHH:mm:ss.SSS+0000`).
 */
export function formatJiraWorklogStarted(dateInput?: string | Date): string {
  const date =
    dateInput instanceof Date
      ? dateInput
      : typeof dateInput === 'string' && dateInput.trim()
      ? new Date(dateInput.trim())
      : new Date();
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  return valid.toISOString().replace('Z', '+0000');
}

/**
 * Extracts normalized, user-facing Jira fields from raw `fields`, `names`, and `editmeta.fields`.
 */
export function extractIssueDetailFields(
  rawFields: Record<string, any> = {},
  names: Record<string, string> = {},
  editmetaFields: Record<string, any> = {}
): IssueDetailField[] {
  const allKeys = new Set<string>([
    ...Object.keys(editmetaFields ?? {}),
    ...Object.keys(rawFields ?? {}),
  ]);

  const result: IssueDetailField[] = [];

  for (const key of allKeys) {
    if (SKIP_FIELD_KEYS.has(key)) continue;

    const meta = editmetaFields?.[key];
    const rawValue = rawFields?.[key];
    const schemaCustom = String(meta?.schema?.custom ?? '');

    if (SKIP_SCHEMA_CUSTOMS.some((token) => schemaCustom.toLowerCase().includes(token))) {
      continue;
    }
    if (isSlaBlob(rawValue) || isDevSummaryString(rawValue)) {
      continue;
    }

    const name = String(meta?.name ?? names?.[key] ?? key);
    if (name.toLowerCase() === 'rank' || name.toLowerCase() === 'development') {
      continue;
    }

    const displayValue = formatJiraFieldDisplayValue(rawValue);
    // If field isn't in editmeta and is empty/null, skip uneditable empty system noise
    if (!meta && !displayValue) continue;

    const allowedValues = normalizeAllowedValues(meta?.allowedValues);
    const kind = inferFieldKind(key, meta, rawValue, allowedValues);
    const editable = isFieldEditable(key, kind, meta);

    result.push({
      key,
      name,
      kind,
      editable,
      required: Boolean(meta?.required),
      displayValue,
      rawValue: rawValue ?? null,
      allowedValues,
      schemaCustom: schemaCustom || undefined,
    });
  }

  result.sort((a, b) => {
    const aIdx = PRIORITY_FIELD_NAMES.indexOf(a.name.toLowerCase());
    const bIdx = PRIORITY_FIELD_NAMES.indexOf(b.name.toLowerCase());
    if (aIdx !== -1 || bIdx !== -1) {
      if (aIdx === -1) return 1;
      if (bIdx === -1) return -1;
      return aIdx - bIdx;
    }
    const aPopulated = a.displayValue.trim().length > 0 ? 1 : 0;
    const bPopulated = b.displayValue.trim().length > 0 ? 1 : 0;
    if (bPopulated !== aPopulated) return bPopulated - aPopulated;
    return a.name.localeCompare(b.name);
  });

  return result;
}

/**
 * Formats an edited field value into the Jira Cloud REST API v3 `fields` payload shape.
 */
export function buildJiraFieldUpdatePayload(
  field: IssueDetailField,
  nextValue: unknown
): unknown {
  if (field.kind === 'number') {
    if (nextValue === '' || nextValue === null || nextValue === undefined) return null;
    const num = Number(nextValue);
    return Number.isNaN(num) ? null : num;
  }

  if (field.kind === 'select') {
    const str = nextValue == null ? '' : String(nextValue).trim();
    if (!str) return null;
    const matched = field.allowedValues?.find(
      (opt) => opt.id === str || opt.value === str || opt.label === str
    );
    if (matched) {
      if (matched.value && matched.id === matched.value) {
        return { value: matched.value };
      }
      return { id: matched.id };
    }
    return { id: str };
  }

  if (field.kind === 'multiselect' || field.kind === 'components') {
    const arr = Array.isArray(nextValue)
      ? nextValue.map((v) => String(v).trim()).filter(Boolean)
      : [];
    return arr.map((item) => {
      const matched = field.allowedValues?.find(
        (opt) => opt.id === item || opt.value === item || opt.label === item
      );
      if (matched) {
        return matched.value && matched.id === matched.value
          ? { value: matched.value }
          : { id: matched.id };
      }
      return { id: item };
    });
  }

  if (field.kind === 'user') {
    const str = nextValue == null ? '' : String(nextValue).trim();
    return str ? { accountId: str } : null;
  }

  if (field.kind === 'users') {
    const arr = Array.isArray(nextValue)
      ? nextValue.map((v) => String(v).trim()).filter(Boolean)
      : [];
    return arr.map((accountId) => ({ accountId }));
  }

  if (field.kind === 'labels') {
    if (Array.isArray(nextValue)) {
      return nextValue.map((v) => String(v).trim()).filter(Boolean);
    }
    return String(nextValue ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  if (field.kind === 'textarea') {
    const str = nextValue == null ? '' : String(nextValue).trim();
    return str ? textToAdf(str) : null;
  }

  if (field.kind === 'datetime') {
    const str = nextValue == null ? '' : String(nextValue).trim();
    if (!str) return null;
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
  }

  const str = nextValue == null ? '' : String(nextValue).trim();
  return str || null;
}
