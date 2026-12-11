import type {
  AssetObject,
  AssetObjectType,
  AssetReferenceOption,
  AssetTypeAttributeDef,
} from '../shared/types';

export interface MergedAssetAttributeRow {
  def: AssetTypeAttributeDef;
  value: string;
  rawValue?: string;
  rawValues?: string[];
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

export function getDisplaySerial(obj: AssetObject): string | undefined {
  if (obj.serialNumber && obj.serialNumber.trim()) return obj.serialNumber.trim();
  const attr = obj.attributes.find(
    (a) => /serial|service.?tag|s\/n|imei/i.test(a.name) && a.value.trim().length > 0
  );
  return attr?.value.trim() || undefined;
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
        refObjectId: attr.refObjectId,
        refObjects: attr.refObjects,
        isEmpty: attr.value.trim().length === 0,
      });
    } else {
      const syntheticValue =
        def.name.toLowerCase() === 'name'
          ? asset.label
          : def.name.toLowerCase() === 'key'
          ? asset.objectKey
          : def.name.toLowerCase() === 'status'
          ? asset.status
          : '';
      rows.push({
        def,
        value: syntheticValue,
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
      obj.status,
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
