import type {
  AssetObject,
  AssetObjectType,
  AssetReferenceOption,
  AssetStatusOption,
  AssetTypeAttributeDef,
} from '../shared/types';

export type AssetStatusTone = 'operational' | 'degraded' | 'maintenance' | 'retired' | 'neutral';

export const DEMO_DEFAULT_STATUS_OPTIONS: AssetStatusOption[] = [
  { id: 'Operational', name: 'Operational', category: 1 },
  { id: 'Degraded', name: 'Degraded' },
  { id: 'Maintenance', name: 'Maintenance', category: 2 },
  { id: 'Retired', name: 'Retired', category: 0 },
];

/** Classifies an asset status label and optional Jira status category into a UI visual tone. */
export function classifyAssetStatusTone(
  status?: string,
  category?: number
): AssetStatusTone {
  const trimmed = status?.trim() ?? '';
  if (!trimmed) return 'neutral';
  if (/degrad|broken|fault|down|offline|error|critical|damaged|lost|stolen|outage|failed/i.test(trimmed)) {
    return 'degraded';
  }
  if (category === 0) return 'retired';
  if (category === 2) return 'maintenance';
  if (category === 1) return 'operational';
  if (/maint|repair|pending|ordered|action.?needed|in.?stock|transit|loaned|reserved|review|hold/i.test(trimmed)) {
    return 'maintenance';
  }
  if (/retir|dispos|decomm|archived|obsolete|inactive|written.?off|closed|stopped|expired|scrapped/i.test(trimmed)) {
    return 'retired';
  }
  if (/operational|active|running|in.?use|in.?service|deployed|assigned|online|live|enabled|healthy/i.test(trimmed)) {
    return 'operational';
  }
  return 'neutral';
}

/** Matches a status option first by raw status ID, then by case-insensitive display name. */
export function findMatchingStatusOption(
  options: AssetStatusOption[] | undefined,
  currentName?: string,
  currentRawId?: string
): AssetStatusOption | undefined {
  if (!options || options.length === 0) return undefined;
  const rawTrimmed = currentRawId?.trim();
  if (rawTrimmed) {
    const byId = options.find((opt) => opt.id === rawTrimmed);
    if (byId) return byId;
  }
  const nameLower = currentName?.trim().toLowerCase();
  if (nameLower) {
    return options.find((opt) => opt.name.trim().toLowerCase() === nameLower);
  }
  return undefined;
}

export interface MergedAssetAttributeRow {
  def: AssetTypeAttributeDef;
  value: string;
  rawValue?: string;
  rawValues?: string[];
  statusCategory?: number;
  refObjectId?: string;
  refObjects?: AssetReferenceOption[];
  isEmpty: boolean;
}

export function collectDescendantObjectTypeIds(
  rootTypeId: string | undefined,
  objectTypes: AssetObjectType[]
): string[] {
  const root = rootTypeId?.trim();
  if (!root) return [];

  const visited = new Set<string>([root]);
  const queue: string[] = [root];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const ot of objectTypes) {
      if (ot.parentObjectTypeId === currentId && !visited.has(ot.id)) {
        visited.add(ot.id);
        queue.push(ot.id);
      }
    }
  }

  return Array.from(visited);
}

export function mergeReferenceOptions(
  sources: AssetReferenceOption[][]
): AssetReferenceOption[] {
  const byId = new Map<string, AssetReferenceOption>();
  const isPlaceholderKey = (key?: string) => !key || key.startsWith('#');

  for (const list of sources) {
    for (const item of list) {
      if (!item.id) continue;
      const existing = byId.get(item.id);
      if (!existing) {
        byId.set(item.id, item);
        continue;
      }
      const objectKey = !isPlaceholderKey(existing.objectKey)
        ? existing.objectKey
        : !isPlaceholderKey(item.objectKey)
        ? item.objectKey
        : existing.objectKey || item.objectKey;
      const label =
        existing.label && existing.label !== existing.id
          ? existing.label
          : item.label || existing.label;

      byId.set(item.id, {
        id: existing.id,
        objectKey,
        label: label || item.label || existing.id,
        objectTypeId: existing.objectTypeId ?? item.objectTypeId,
        objectTypeName: existing.objectTypeName ?? item.objectTypeName,
        schemaId: existing.schemaId ?? item.schemaId,
      });
    }
  }

  return Array.from(byId.values());
}

export const ASSET_SERIAL_ATTR_REGEX = /serial|service.?tag|svc.?tag|s\/n|\bsn\b|imei/i;
export const ASSET_COPY_PROMINENT_ATTR_REGEX =
  /serial|service.?tag|svc.?tag|s\/n|\bsn\b|imei|asset.?tag/i;

export function getDisplaySerialInfo(
  obj: AssetObject
): { value: string; label: string } | undefined {
  const matchedAttr = obj.attributes.find(
    (a) => ASSET_SERIAL_ATTR_REGEX.test(a.name) && a.value.trim().length > 0
  );
  if (obj.serialNumber && obj.serialNumber.trim()) {
    return {
      value: obj.serialNumber.trim(),
      label: matchedAttr?.name || 'Serial Number',
    };
  }
  if (matchedAttr) {
    return {
      value: matchedAttr.value.trim(),
      label: matchedAttr.name,
    };
  }
  return undefined;
}

export function getDisplaySerial(obj: AssetObject): string | undefined {
  return getDisplaySerialInfo(obj)?.value;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatValidUtcCalendarDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Formats an Asset `date` attribute's raw or localized display value into `YYYY-MM-DD`
 * for HTML `<input type="date">`, preferring the raw ISO date without timezone day shift.
 */
export function formatAssetDateInputValue(rawValue?: string, displayValue?: string): string {
  for (const candidate of [rawValue, displayValue]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;

    const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (isoMatch) {
      return isoMatch[1];
    }

    const monMatch = /^(\d{1,2})[\/-]([A-Za-z]{3})[\/-](\d{2}|\d{4})(?:\s.*)?$/.exec(trimmed);
    if (monMatch) {
      const day = Number(monMatch[1]);
      const month = MONTH_NAME_MAP[monMatch[2].toLowerCase()];
      const rawYear = Number(monMatch[3]);
      const year =
        monMatch[3].length === 2 ? (rawYear <= 69 ? 2000 + rawYear : 1900 + rawYear) : rawYear;
      if (month) {
        const formatted = formatValidUtcCalendarDate(year, month, day);
        if (formatted) return formatted;
      }
    }

    const slashNumericMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
    if (slashNumericMatch) {
      const month = Number(slashNumericMatch[1]);
      const day = Number(slashNumericMatch[2]);
      const year = Number(slashNumericMatch[3]);
      const formatted = formatValidUtcCalendarDate(year, month, day);
      if (formatted) return formatted;
    }

    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return `${String(parsed.getFullYear()).padStart(4, '0')}-${pad2(
        parsed.getMonth() + 1
      )}-${pad2(parsed.getDate())}`;
    }
  }

  return '';
}

/**
 * Formats an Asset `datetime` attribute's raw or display value into local `YYYY-MM-DDTHH:mm`
 * for HTML `<input type="datetime-local">`.
 */
export function formatAssetDateTimeInputValue(rawValue?: string, displayValue?: string): string {
  for (const candidate of [rawValue, displayValue]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;

    const localIsoMatch = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2})?$/.exec(trimmed);
    if (localIsoMatch) {
      return localIsoMatch[1];
    }

    const dateOnlyMatch = /^(\d{4}-\d{2}-\d{2})$/.exec(trimmed);
    if (dateOnlyMatch) {
      return `${dateOnlyMatch[1]}T00:00`;
    }

    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return `${String(parsed.getFullYear()).padStart(4, '0')}-${pad2(
        parsed.getMonth() + 1
      )}-${pad2(parsed.getDate())}T${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}`;
    }
  }

  return '';
}

/** Returns the initial draft value when opening an inline attribute editor. */
export function getInitialAssetAttributeDraft(row: MergedAssetAttributeRow): string {
  if (row.def.kind === 'date') {
    return formatAssetDateInputValue(row.rawValue, row.value);
  }
  if (row.def.kind === 'datetime') {
    return formatAssetDateTimeInputValue(row.rawValue, row.value);
  }
  return row.value;
}

/**
 * Resolves the display value and Jira raw payload value from an edited inline draft.
 */
export function resolveAssetAttributeSubmitPayload(
  def: AssetTypeAttributeDef,
  draft: string
): { displayValue: string; rawValue: string } {
  const trimmed = draft.trim();
  if (!trimmed) {
    return { displayValue: '', rawValue: '' };
  }

  if (def.kind === 'date') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return { displayValue: trimmed, rawValue: trimmed };
    }
    const normalized = formatAssetDateInputValue(trimmed);
    return {
      displayValue: normalized || trimmed,
      rawValue: normalized || trimmed,
    };
  }

  if (def.kind === 'datetime') {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return {
        displayValue: trimmed.replace('T', ' '),
        rawValue: parsed.toISOString(),
      };
    }
    return { displayValue: trimmed, rawValue: trimmed };
  }

  return { displayValue: trimmed, rawValue: trimmed };
}

export function mergeAssetAttributesWithDefs(
  asset: AssetObject,
  defs: AssetTypeAttributeDef[]
): MergedAssetAttributeRow[] {
  const rows: MergedAssetAttributeRow[] = [];
  const consumedIndices = new Set<number>();

  for (const def of defs) {
    let idx = asset.attributes.findIndex(
      (a, i) => !consumedIndices.has(i) && a.attributeId && a.attributeId === def.id
    );
    if (idx === -1) {
      idx = asset.attributes.findIndex(
        (a, i) => !consumedIndices.has(i) && a.name.toLowerCase() === def.name.toLowerCase()
      );
    }

    if (idx >= 0) {
      consumedIndices.add(idx);
      const attr = asset.attributes[idx];
      rows.push({
        def,
        value: attr.value,
        rawValue: attr.rawValue,
        rawValues: attr.rawValues,
        statusCategory:
          attr.statusCategory ??
          (def.kind === 'status'
            ? findMatchingStatusOption(def.statusOptions, attr.value, attr.rawValue)?.category
            : undefined),
        refObjectId: attr.refObjectId,
        refObjects: attr.refObjects,
        isEmpty: attr.value.trim().length === 0,
      });
    } else {
      const isStatusName = def.name.toLowerCase() === 'status';
      const syntheticValue =
        def.name.toLowerCase() === 'name'
          ? asset.label
          : def.name.toLowerCase() === 'key'
          ? asset.objectKey
          : isStatusName
          ? asset.status
          : '';
      rows.push({
        def,
        value: syntheticValue,
        statusCategory: isStatusName ? asset.statusCategory : undefined,
        isEmpty: syntheticValue.trim().length === 0,
      });
    }
  }

  // Append any extra attributes already present on the object that aren't in `defs`
  asset.attributes.forEach((attr, idx) => {
    if (consumedIndices.has(idx)) return;
    const isReadOnlySystem = ['key', 'created', 'updated'].includes(attr.name.toLowerCase());
    rows.push({
      def: {
        id: attr.attributeId || attr.name,
        objectTypeId: asset.objectTypeId,
        name: attr.name,
        kind:
          attr.type === 'reference'
            ? 'reference'
            : attr.type === 'status'
            ? 'status'
            : attr.type === 'user'
            ? 'user'
            : attr.type === 'date'
            ? 'date'
            : attr.type === 'number'
            ? 'number'
            : attr.type === 'url'
            ? 'url'
            : 'text',
        editable: !isReadOnlySystem,
        required: attr.name.toLowerCase() === 'name',
        multiValue: false,
      },
      value: attr.value,
      rawValue: attr.rawValue,
      rawValues: attr.rawValues,
      statusCategory: attr.statusCategory,
      refObjectId: attr.refObjectId,
      refObjects: attr.refObjects,
      isEmpty: attr.value.trim().length === 0,
    });
  });

  return rows;
}

export function buildAssetsCsvMatrix(
  objects: AssetObject[],
  defs?: AssetTypeAttributeDef[]
): { headers: string[]; rows: string[][] } {
  const baseHeaders = [
    'Key',
    'Name',
    'Object Type',
    'Status',
    'Serial Number',
    'Owner',
    'Updated',
    'Connected Issues',
  ];

  const baseLower = new Set(baseHeaders.map((h) => h.toLowerCase()));
  const dynamicAttrNames: string[] = [];
  const seenDynamicLower = new Set<string>();

  const registerAttrName = (name: string) => {
    const trimmed = name.trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || baseLower.has(lower) || seenDynamicLower.has(lower)) return;
    seenDynamicLower.add(lower);
    dynamicAttrNames.push(trimmed);
  };

  if (defs) {
    for (const d of defs) registerAttrName(d.name);
  }
  for (const obj of objects) {
    for (const a of obj.attributes) registerAttrName(a.name);
  }

  const headers = [...baseHeaders, ...dynamicAttrNames];
  const rows = objects.map((obj) => {
    const attrByLower = new Map<string, string>();
    for (const a of obj.attributes) {
      attrByLower.set(a.name.toLowerCase(), a.value);
    }

    const baseRow = [
      obj.objectKey,
      obj.label,
      obj.objectTypeName,
      attrByLower.get('status') || obj.status,
      getDisplaySerial(obj) ?? '',
      obj.owner?.displayName ?? '',
      obj.updated,
      obj.connectedIssueKeys.join(';'),
    ];

    const extraCols = dynamicAttrNames.map((name) => attrByLower.get(name.toLowerCase()) ?? '');
    return [...baseRow, ...extraCols];
  });

  return { headers, rows };
}
