import type {
  AssetObject,
  AssetTypeAttributeDef,
} from '../shared/types';

export interface MergedAssetAttributeRow {
  def: AssetTypeAttributeDef;
  value: string;
  rawValue?: string;
  refObjectId?: string;
  isEmpty: boolean;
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
        refObjectId: attr.refObjectId,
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
      refObjectId: attr.refObjectId,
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
