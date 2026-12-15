import { describe, expect, it } from 'vitest';
import {
  ASSET_COPY_PROMINENT_ATTR_REGEX,
  buildAssetsCsvMatrix,
  classifyAssetStatusTone,
  collectDescendantObjectTypeIds,
  findMatchingStatusOption,
  formatAssetDateInputValue,
  formatAssetDateTimeInputValue,
  getDisplaySerial,
  getDisplaySerialInfo,
  getInitialAssetAttributeDraft,
  mergeAssetAttributesWithDefs,
  mergeReferenceOptions,
  resolveAssetAttributeSubmitPayload,
} from './assetUtils';
import { mapJiraAttributeDef } from '../../electron/jiraCloudClient';
import type {
  AssetObject,
  AssetObjectType,
  AssetReferenceOption,
  AssetTypeAttributeDef,
} from '../shared/types';

function makeSampleAsset(overrides: Partial<AssetObject> = {}): AssetObject {
  return {
    id: 'obj-1',
    objectKey: 'END-301',
    label: 'MBP-M4-0042 (Alex Rivera)',
    schemaId: 'schema-end',
    objectTypeId: 'ot-laptop',
    objectTypeName: 'Laptops & Workstations',
    status: 'Operational',
    criticality: 'Tier 2',
    updated: '2026-12-10T12:00:00Z',
    connectedIssueKeys: ['ITSM-101', 'ITSM-102'],
    references: [],
    attributes: [
      { attributeId: 'att-model', name: 'Model', value: 'MacBook Pro 14 M4 Max', type: 'text' },
      { attributeId: 'att-sn', name: 'Serial Number', value: 'C02YM4X8Q05P', type: 'text' },
      { attributeId: 'att-custom', name: 'Custom Sticker', value: 'ENG-42', type: 'text' },
    ],
    ...overrides,
  };
}

describe('getDisplaySerial', () => {
  it('prefers top-level serialNumber when non-empty', () => {
    const asset = makeSampleAsset({ serialNumber: 'TOP-SERIAL-999' });
    expect(getDisplaySerial(asset)).toBe('TOP-SERIAL-999');
  });

  it('falls back to matching serial/service-tag attributes when serialNumber is missing or blank', () => {
    const asset = makeSampleAsset({
      serialNumber: '   ',
      attributes: [
        { name: 'Model', value: 'Precision 5690', type: 'text' },
        { name: 'Service Tag', value: 'DL-998877', type: 'text' },
      ],
    });
    expect(getDisplaySerial(asset)).toBe('DL-998877');
  });

  it('returns undefined when no serial attribute exists', () => {
    const asset = makeSampleAsset({
      serialNumber: undefined,
      attributes: [{ name: 'Model', value: 'Mac Studio', type: 'text' }],
    });
    expect(getDisplaySerial(asset)).toBeUndefined();
  });

  it('returns value and matched label via getDisplaySerialInfo across serial, service tag, S/N, SN, and IMEI', () => {
    const withTopLevelAndAttr = makeSampleAsset({
      serialNumber: 'DL-SVC-123',
      attributes: [{ name: 'Service Tag', value: 'DL-SVC-123', type: 'text' }],
    });
    expect(getDisplaySerialInfo(withTopLevelAndAttr)).toEqual({
      value: 'DL-SVC-123',
      label: 'Service Tag',
    });

    const withTopLevelOnly = makeSampleAsset({
      serialNumber: 'TOP-ONLY-1',
      attributes: [{ name: 'Model', value: 'OptiPlex', type: 'text' }],
    });
    expect(getDisplaySerialInfo(withTopLevelOnly)).toEqual({
      value: 'TOP-ONLY-1',
      label: 'Serial Number',
    });

    for (const [label, value] of [
      ['Service Tag', 'SVC-99'],
      ['Svc Tag', 'ST-88'],
      ['S/N', 'SN-77'],
      ['SN', 'SN-66'],
      ['IMEI', '354890123456789'],
    ] as const) {
      const asset = makeSampleAsset({
        serialNumber: ' ',
        attributes: [
          { name: 'Model', value: 'Device', type: 'text' },
          { name: label, value: `  ${value}  `, type: 'text' },
        ],
      });
      expect(getDisplaySerialInfo(asset)).toEqual({ value, label });
    }

    expect(
      getDisplaySerialInfo(
        makeSampleAsset({
          serialNumber: undefined,
          attributes: [{ name: 'Model', value: 'Mac Studio', type: 'text' }],
        })
      )
    ).toBeUndefined();
  });

  it('matches prominent copyable identifier attributes and excludes unrelated fields', () => {
    for (const match of ['Service Tag', 'Serial Number', 'Svc Tag', 'S/N', 'Asset Tag', 'IMEI']) {
      expect(ASSET_COPY_PROMINENT_ATTR_REGEX.test(match)).toBe(true);
    }
    for (const nonMatch of ['Model', 'Hostname', 'Manufacturer', 'Location']) {
      expect(ASSET_COPY_PROMINENT_ATTR_REGEX.test(nonMatch)).toBe(false);
    }
  });
});

describe('mergeAssetAttributesWithDefs', () => {
  const defs: AssetTypeAttributeDef[] = [
    {
      id: 'att-key',
      objectTypeId: 'ot-laptop',
      name: 'Key',
      kind: 'text',
      editable: false,
      required: false,
      multiValue: false,
    },
    {
      id: 'att-name',
      objectTypeId: 'ot-laptop',
      name: 'Name',
      kind: 'text',
      editable: true,
      required: true,
      multiValue: false,
    },
    {
      id: 'att-status',
      objectTypeId: 'ot-laptop',
      name: 'Status',
      kind: 'status',
      editable: true,
      required: false,
      multiValue: false,
      statusOptions: [
        { id: '1', name: 'Operational' },
        { id: '2', name: 'Maintenance' },
      ],
    },
    {
      id: 'att-model',
      objectTypeId: 'ot-laptop',
      name: 'Model',
      kind: 'text',
      editable: true,
      required: false,
      multiValue: false,
    },
    {
      id: 'att-loc',
      objectTypeId: 'ot-laptop',
      name: 'Location',
      kind: 'text',
      editable: true,
      required: false,
      multiValue: false,
    },
  ];

  it('merges populated attributes, empty schema attributes, synthetic system fields, and extra object attributes', () => {
    const asset = makeSampleAsset({
      attributes: [
        { attributeId: 'att-model', name: 'Model', value: 'MacBook Pro 14 M4 Max', type: 'text' },
        { attributeId: 'att-sn', name: 'Serial Number', value: 'C02YM4X8Q05P', type: 'text' },
        { name: 'Created', value: '2026-01-15', type: 'date' },
      ],
    });

    const rows = mergeAssetAttributesWithDefs(asset, defs);

    const byName = Object.fromEntries(rows.map((r) => [r.def.name, r]));
    expect(byName['Key'].value).toBe('END-301');
    expect(byName['Key'].def.editable).toBe(false);
    expect(byName['Name'].value).toBe('MBP-M4-0042 (Alex Rivera)');
    expect(byName['Status'].value).toBe('Operational');
    expect(byName['Model'].value).toBe('MacBook Pro 14 M4 Max');
    expect(byName['Model'].isEmpty).toBe(false);

    // Empty schema attribute is listed and flagged isEmpty
    expect(byName['Location'].value).toBe('');
    expect(byName['Location'].isEmpty).toBe(true);
    expect(byName['Location'].def.editable).toBe(true);

    // Extra object attributes not in schema defs are appended cleanly
    expect(byName['Serial Number'].value).toBe('C02YM4X8Q05P');
    expect(byName['Serial Number'].def.editable).toBe(true);
    expect(byName['Created'].value).toBe('2026-01-15');
    expect(byName['Created'].def.editable).toBe(false);
  });

  it('preserves multi-value refObjects and rawValues on reference attributes', () => {
    const refDefs: AssetTypeAttributeDef[] = [
      {
        id: 'att-dept',
        objectTypeId: 'ot-laptop',
        name: 'Departments',
        kind: 'reference',
        editable: true,
        required: false,
        multiValue: true,
        referenceObjectTypeId: 'ot-dept',
      },
    ];
    const refObjs: AssetReferenceOption[] = [
      { id: '101', objectKey: 'DEP-1', label: 'Engineering', objectTypeId: 'ot-dept' },
      { id: '102', objectKey: 'DEP-2', label: 'Security', objectTypeId: 'ot-dept' },
    ];
    const asset = makeSampleAsset({
      attributes: [
        {
          attributeId: 'att-dept',
          name: 'Departments',
          type: 'reference',
          value: 'Engineering, Security',
          rawValue: '101',
          rawValues: ['101', '102'],
          refObjectId: '101',
          refObjects: refObjs,
        },
      ],
    });

    const rows = mergeAssetAttributesWithDefs(asset, refDefs);
    expect(rows[0].refObjects).toEqual(refObjs);
    expect(rows[0].rawValues).toEqual(['101', '102']);
    expect(rows[0].refObjectId).toBe('101');
  });
});

describe('collectDescendantObjectTypeIds', () => {
  const tree: AssetObjectType[] = [
    { id: '1', schemaId: 's1', name: 'Org', icon: 'folder', objectCount: 0 },
    { id: '2', schemaId: 's1', parentObjectTypeId: '1', name: 'Departments', icon: 'folder', objectCount: 5 },
    { id: '3', schemaId: 's1', parentObjectTypeId: '2', name: 'Engineering Teams', icon: 'folder', objectCount: 3 },
    { id: '4', schemaId: 's1', parentObjectTypeId: '2', name: 'Finance Teams', icon: 'folder', objectCount: 2 },
    { id: '5', schemaId: 's1', name: 'Leaf Type', icon: 'server', objectCount: 1 },
  ];

  it('collects multi-level descendants and handles leaf or undefined roots', () => {
    expect(collectDescendantObjectTypeIds('1', tree)).toEqual(['1', '2', '3', '4']);
    expect(collectDescendantObjectTypeIds('2', tree)).toEqual(['2', '3', '4']);
    expect(collectDescendantObjectTypeIds('5', tree)).toEqual(['5']);
    expect(collectDescendantObjectTypeIds(undefined, tree)).toEqual([]);
  });

  it('guards against cycles in parentObjectTypeId references', () => {
    const cyclic: AssetObjectType[] = [
      { id: 'a', schemaId: 's1', parentObjectTypeId: 'b', name: 'A', icon: 'folder', objectCount: 0 },
      { id: 'b', schemaId: 's1', parentObjectTypeId: 'a', name: 'B', icon: 'folder', objectCount: 0 },
    ];
    expect(collectDescendantObjectTypeIds('a', cyclic)).toEqual(['a', 'b']);
  });
});

describe('mergeReferenceOptions', () => {
  it('deduplicates options by id and prefers richer non-placeholder metadata', () => {
    const merged = mergeReferenceOptions([
      [
        { id: '10', objectKey: '#10', label: '10' },
        { id: '20', objectKey: 'DEP-20', label: 'Platform', objectTypeName: 'Departments' },
      ],
      [
        { id: '10', objectKey: 'DEP-10', label: 'Finance', objectTypeName: 'Departments' },
        { id: '20', objectKey: '#20', label: 'Platform' },
      ],
    ]);

    expect(merged).toEqual([
      {
        id: '10',
        objectKey: 'DEP-10',
        label: 'Finance',
        objectTypeId: undefined,
        objectTypeName: 'Departments',
        schemaId: undefined,
      },
      {
        id: '20',
        objectKey: 'DEP-20',
        label: 'Platform',
        objectTypeId: undefined,
        objectTypeName: 'Departments',
        schemaId: undefined,
      },
    ]);
  });
});

describe('buildAssetsCsvMatrix', () => {
  it('unions base headers, schema attribute definitions, and object attributes without duplicating base columns', () => {
    const defs: AssetTypeAttributeDef[] = [
      {
        id: 'att-name',
        objectTypeId: 'ot-laptop',
        name: 'Name',
        kind: 'text',
        editable: true,
        required: true,
        multiValue: false,
      },
      {
        id: 'att-loc',
        objectTypeId: 'ot-laptop',
        name: 'Location',
        kind: 'text',
        editable: true,
        required: false,
        multiValue: false,
      },
      {
        id: 'att-cost',
        objectTypeId: 'ot-laptop',
        name: 'Cost Center',
        kind: 'text',
        editable: true,
        required: false,
        multiValue: false,
      },
    ];

    const objA = makeSampleAsset({
      attributes: [
        { name: 'Location', value: 'Austin HQ', type: 'text' },
        { name: 'Notes', value: 'Primary workstation', type: 'text' },
      ],
    });
    const objB = makeSampleAsset({
      id: 'obj-2',
      objectKey: 'END-302',
      label: 'XPS-9640',
      connectedIssueKeys: [],
      attributes: [{ name: 'Cost Center', value: 'CC-4100', type: 'text' }],
    });

    const { headers, rows } = buildAssetsCsvMatrix([objA, objB], defs);

    expect(headers).toEqual([
      'Key',
      'Name',
      'Object Type',
      'Status',
      'Serial Number',
      'Owner',
      'Updated',
      'Connected Issues',
      'Location',
      'Cost Center',
      'Notes',
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([
      'END-301',
      'MBP-M4-0042 (Alex Rivera)',
      'Laptops & Workstations',
      'Operational',
      '',
      '',
      '2026-12-10T12:00:00Z',
      'ITSM-101;ITSM-102',
      'Austin HQ',
      '',
      'Primary workstation',
    ]);
    expect(rows[1][8]).toBe('');
    expect(rows[1][9]).toBe('CC-4100');
    expect(rows[1][10]).toBe('');
  });
});

describe('mapJiraAttributeDef', () => {
  const statuses = [
    { id: '1', name: 'Active' },
    { id: '2', name: 'Retired' },
  ];

  it('maps Jira Cloud attribute metadata across all field types', () => {
    const textAttr = mapJiraAttributeDef(
      {
        id: '101',
        name: 'Hostname',
        type: 0,
        defaultType: { id: 0, name: 'Text' },
        editable: true,
        minimumCardinality: 1,
        maximumCardinality: 1,
      },
      'ot-srv',
      statuses
    );
    expect(textAttr.kind).toBe('text');
    expect(textAttr.required).toBe(true);
    expect(textAttr.editable).toBe(true);

    const numAttr = mapJiraAttributeDef(
      { id: '102', name: 'RAM GB', defaultType: { id: 1, name: 'Integer' } },
      'ot-srv'
    );
    expect(numAttr.kind).toBe('number');

    const boolAttr = mapJiraAttributeDef(
      { id: '103', name: 'Encrypted', defaultType: { id: 2, name: 'Boolean' } },
      'ot-srv'
    );
    expect(boolAttr.kind).toBe('boolean');

    const dateAttr = mapJiraAttributeDef(
      { id: '104', name: 'Purchase Date', defaultType: { id: 4, name: 'Date' } },
      'ot-srv'
    );
    expect(dateAttr.kind).toBe('date');

    const selectAttr = mapJiraAttributeDef(
      {
        id: '105',
        name: 'Environment',
        defaultType: { id: 10, name: 'Select' },
        options: 'Prod,Staging,Dev',
      },
      'ot-srv'
    );
    expect(selectAttr.kind).toBe('select');
    expect(selectAttr.options).toEqual(['Prod', 'Staging', 'Dev']);

    const statusAttr = mapJiraAttributeDef(
      { id: '106', name: 'Status', type: 7 },
      'ot-srv',
      statuses
    );
    expect(statusAttr.kind).toBe('status');
    expect(statusAttr.statusOptions).toEqual(statuses);

    const userAttr = mapJiraAttributeDef(
      { id: '107', name: 'Owner', type: 2 },
      'ot-srv'
    );
    expect(userAttr.kind).toBe('user');

    const refAttr = mapJiraAttributeDef(
      {
        id: '108',
        name: 'Parent Cluster',
        type: 1,
        referenceObjectTypeId: 'ot-k8s',
      },
      'ot-srv'
    );
    expect(refAttr.kind).toBe('reference');
    expect(refAttr.referenceObjectTypeId).toBe('ot-k8s');

    const systemKeyAttr = mapJiraAttributeDef(
      { id: '109', name: 'Key', system: true, editable: false },
      'ot-srv'
    );
    expect(systemKeyAttr.editable).toBe(false);

    const nestedRefAttr = mapJiraAttributeDef(
      {
        id: '110',
        name: 'Departments',
        type: 1,
        maximumCardinality: -1,
        includeChildObjectTypes: true,
        referenceObjectType: { id: '44', name: 'Departments', objectSchemaId: '9' },
        qlQuery: 'Status = "Active"',
      },
      'ot-emp'
    );
    expect(nestedRefAttr.kind).toBe('reference');
    expect(nestedRefAttr.multiValue).toBe(true);
    expect(nestedRefAttr.referenceObjectTypeId).toBe('44');
    expect(nestedRefAttr.referenceObjectTypeName).toBe('Departments');
    expect(nestedRefAttr.referenceSchemaId).toBe('9');
    expect(nestedRefAttr.includeChildObjectTypes).toBe(true);
    expect(nestedRefAttr.referenceAql).toBe('Status = "Active"');

    const iqlFallbackRefAttr = mapJiraAttributeDef(
      {
        id: '111',
        name: 'Division',
        type: 'object',
        referenceObjectTypeId: '0',
        typeValue: '55',
        iql: 'Name LIKE "Ops"',
      },
      'ot-emp'
    );
    expect(iqlFallbackRefAttr.kind).toBe('reference');
    expect(iqlFallbackRefAttr.referenceObjectTypeId).toBe('55');
    expect(iqlFallbackRefAttr.referenceAql).toBe('Name LIKE "Ops"');

    const nonRefWithTypeValue = mapJiraAttributeDef(
      {
        id: '112',
        name: 'Count',
        type: 0,
        defaultType: { id: 1 },
        typeValue: '999',
      },
      'ot-emp'
    );
    expect(nonRefWithTypeValue.kind).toBe('number');
    expect(nonRefWithTypeValue.referenceObjectTypeId).toBeUndefined();

    const dateTimeAttr = mapJiraAttributeDef(
      {
        id: '113',
        name: 'Last Seen',
        type: 0,
        defaultType: { id: 6, name: 'DateTime' },
      },
      'ot-srv'
    );
    expect(dateTimeAttr.kind).toBe('datetime');
    expect(dateTimeAttr.editable).toBe(true);

    const timeAttr = mapJiraAttributeDef(
      {
        id: '114',
        name: 'Maintenance Window',
        type: 0,
        defaultType: { id: 5, name: 'Time' },
      },
      'ot-srv'
    );
    expect(timeAttr.kind).toBe('text');

    const labelNameAttr = mapJiraAttributeDef(
      {
        id: '115',
        name: 'Name',
        type: 0,
        system: true,
        label: true,
        editable: true,
      },
      'ot-srv'
    );
    expect(labelNameAttr.editable).toBe(true);

    const inheritedAttr = mapJiraAttributeDef(
      {
        id: '116',
        name: 'Room',
        type: 0,
        system: false,
        inherited: true,
        editable: false,
      },
      'ot-srv'
    );
    expect(inheritedAttr.editable).toBe(true);

    for (const sysName of ['Key', 'Created', 'Updated']) {
      const sysAttr = mapJiraAttributeDef(
        {
          id: `sys-${sysName}`,
          name: sysName,
          system: true,
          editable: true,
        },
        'ot-srv'
      );
      expect(sysAttr.editable).toBe(false);
    }
  });
});

describe('formatAssetDateInputValue & getInitialAssetAttributeDraft', () => {
  it('prefers raw ISO date over localized displayValue and avoids UTC timezone day shifts', () => {
    expect(formatAssetDateInputValue('2025-03-15', '15/Mar/25')).toBe('2025-03-15');
    expect(formatAssetDateInputValue('2024-09-01T00:00:00.000Z', '01/Sep/24')).toBe('2024-09-01');
  });

  it('parses localized DD/Mon/YY, DD/Mon/YYYY, and MM/DD/YYYY dates and handles empty/invalid input', () => {
    expect(formatAssetDateInputValue(undefined, '15/Mar/25')).toBe('2025-03-15');
    expect(formatAssetDateInputValue(undefined, '04-Nov-2026')).toBe('2026-11-04');
    expect(formatAssetDateInputValue(undefined, '08/21/2025')).toBe('2025-08-21');
    expect(formatAssetDateInputValue('', '')).toBe('');
    expect(formatAssetDateInputValue('not-a-date', 'still-invalid')).toBe('');
  });

  it('formats datetime values to local YYYY-MM-DDTHH:mm and selects drafts by attribute kind', () => {
    expect(formatAssetDateTimeInputValue('2026-06-06T13:45:00')).toBe('2026-06-06T13:45');
    expect(formatAssetDateTimeInputValue('2026-06-06')).toBe('2026-06-06T00:00');

    const utcTs = '2026-06-06T13:45:30.000Z';
    const d = new Date(utcTs);
    const pad = (n: number) => String(n).padStart(2, '0');
    const expectedLocal = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
      d.getDate()
    )}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    expect(formatAssetDateTimeInputValue(utcTs)).toBe(expectedLocal);

    const dateRow = mergeAssetAttributesWithDefs(
      makeSampleAsset({
        attributes: [
          {
            attributeId: 'att-issue-date',
            name: 'Issue Date',
            type: 'date',
            value: '15/Mar/25',
            rawValue: '2025-03-15',
          },
        ],
      }),
      [
        {
          id: 'att-issue-date',
          objectTypeId: 'ot-laptop',
          name: 'Issue Date',
          kind: 'date',
          editable: true,
          required: false,
          multiValue: false,
        },
      ]
    )[0];
    expect(getInitialAssetAttributeDraft(dateRow)).toBe('2025-03-15');

    const dtRow = mergeAssetAttributesWithDefs(
      makeSampleAsset({
        attributes: [
          {
            attributeId: 'att-last-seen',
            name: 'Last Seen',
            type: 'date',
            value: '06/Jun/26 1:45 PM',
            rawValue: utcTs,
          },
        ],
      }),
      [
        {
          id: 'att-last-seen',
          objectTypeId: 'ot-laptop',
          name: 'Last Seen',
          kind: 'datetime',
          editable: true,
          required: false,
          multiValue: false,
        },
      ]
    )[0];
    expect(getInitialAssetAttributeDraft(dtRow)).toBe(expectedLocal);

    const textRow = mergeAssetAttributesWithDefs(
      makeSampleAsset({
        attributes: [
          {
            attributeId: 'att-room',
            name: 'Room',
            type: 'text',
            value: 'Rm 204',
            rawValue: 'Rm 204',
          },
        ],
      }),
      [
        {
          id: 'att-room',
          objectTypeId: 'ot-laptop',
          name: 'Room',
          kind: 'text',
          editable: true,
          required: false,
          multiValue: false,
        },
      ]
    )[0];
    expect(getInitialAssetAttributeDraft(textRow)).toBe('Rm 204');
  });
});

describe('resolveAssetAttributeSubmitPayload', () => {
  const makeDef = (kind: AssetTypeAttributeDef['kind']): AssetTypeAttributeDef => ({
    id: `attr-${kind}`,
    objectTypeId: 'ot-laptop',
    name: `Field ${kind}`,
    kind,
    editable: true,
    required: false,
    multiValue: false,
  });

  it('returns trimmed draft for both displayValue and rawValue on text-like kinds and clears cleanly', () => {
    for (const kind of ['text', 'textarea', 'number', 'url', 'email', 'select'] as const) {
      expect(resolveAssetAttributeSubmitPayload(makeDef(kind), '  New Value 42  ')).toEqual({
        displayValue: 'New Value 42',
        rawValue: 'New Value 42',
      });
      expect(resolveAssetAttributeSubmitPayload(makeDef(kind), '   ')).toEqual({
        displayValue: '',
        rawValue: '',
      });
    }
  });

  it('formats date attributes to YYYY-MM-DD and clears cleanly', () => {
    const dateDef = makeDef('date');
    expect(resolveAssetAttributeSubmitPayload(dateDef, '2026-12-20')).toEqual({
      displayValue: '2026-12-20',
      rawValue: '2026-12-20',
    });
    expect(resolveAssetAttributeSubmitPayload(dateDef, '15/Mar/25')).toEqual({
      displayValue: '2025-03-15',
      rawValue: '2025-03-15',
    });
    expect(resolveAssetAttributeSubmitPayload(dateDef, '')).toEqual({
      displayValue: '',
      rawValue: '',
    });
  });

  it('formats datetime-local input to ISO-8601 UTC rawValue and clears cleanly', () => {
    const dtDef = makeDef('datetime');
    const localInput = '2026-06-06T13:45';
    const expectedIso = new Date(localInput).toISOString();
    const res = resolveAssetAttributeSubmitPayload(dtDef, localInput);
    expect(res).toEqual({
      displayValue: '2026-06-06 13:45',
      rawValue: expectedIso,
    });
    expect(res.rawValue.endsWith('Z')).toBe(true);
    expect(resolveAssetAttributeSubmitPayload(dtDef, '  ')).toEqual({
      displayValue: '',
      rawValue: '',
    });
  });
});

describe('classifyAssetStatusTone & findMatchingStatusOption', () => {
  it('classifies demo statuses, Jira numeric categories, degraded keywords, custom labels, and empty strings', () => {
    expect(classifyAssetStatusTone('Operational')).toBe('operational');
    expect(classifyAssetStatusTone('Degraded')).toBe('degraded');
    expect(classifyAssetStatusTone('Maintenance')).toBe('maintenance');
    expect(classifyAssetStatusTone('Retired')).toBe('retired');

    // Jira category numbers (0=Inactive, 1=Active, 2=Pending)
    expect(classifyAssetStatusTone('In Service', 1)).toBe('operational');
    expect(classifyAssetStatusTone('Custom Pending State', 2)).toBe('maintenance');
    expect(classifyAssetStatusTone('Scrapped', 0)).toBe('retired');

    // Degraded/fault keywords override category=1
    expect(classifyAssetStatusTone('Hardware Fault', 1)).toBe('degraded');
    expect(classifyAssetStatusTone('Critical Outage', 2)).toBe('degraded');

    // Custom names without numeric category
    expect(classifyAssetStatusTone('Active')).toBe('operational');
    expect(classifyAssetStatusTone('In Stock')).toBe('maintenance');
    expect(classifyAssetStatusTone('Action Needed')).toBe('maintenance');
    expect(classifyAssetStatusTone('Decommissioned')).toBe('retired');
    expect(classifyAssetStatusTone('Custom Unmapped Status')).toBe('neutral');

    // Blank/empty
    expect(classifyAssetStatusTone('')).toBe('neutral');
    expect(classifyAssetStatusTone('   ')).toBe('neutral');
  });

  it('matches status options by raw ID first, then case-insensitive name', () => {
    const opts = [
      { id: '1', name: 'Action Needed', category: 2 },
      { id: '2', name: 'Active', category: 1 },
      { id: '10', name: 'In Stock', category: 2 },
    ];

    expect(findMatchingStatusOption(opts, 'Whatever', '10')).toEqual({
      id: '10',
      name: 'In Stock',
      category: 2,
    });
    expect(findMatchingStatusOption(opts, '  active ', undefined)).toEqual({
      id: '2',
      name: 'Active',
      category: 1,
    });
    expect(findMatchingStatusOption(opts, 'Retired', '999')).toBeUndefined();
    expect(findMatchingStatusOption(undefined, 'Active', '2')).toBeUndefined();
  });
});

describe('assetUtils custom Jira status preservation', () => {
  it('preserves custom Jira statuses, keeps unset live status empty, and propagates statusCategory', () => {
    const defs: AssetTypeAttributeDef[] = [
      {
        id: 'att-status',
        objectTypeId: 'ot-laptop',
        name: 'Status',
        kind: 'status',
        editable: true,
        required: false,
        multiValue: false,
        statusOptions: [
          { id: '1', name: 'Action Needed', category: 2 },
          { id: '2', name: 'Active', category: 1 },
          { id: '10', name: 'In Stock', category: 2 },
        ],
      },
    ];

    const assetWithCustom = makeSampleAsset({
      status: 'In Stock',
      statusCategory: 2,
      attributes: [
        { attributeId: 'att-status', name: 'Status', type: 'status', value: 'In Stock', rawValue: '10' },
      ],
    });
    const rowsCustom = mergeAssetAttributesWithDefs(assetWithCustom, defs);
    expect(rowsCustom[0].value).toBe('In Stock');
    expect(rowsCustom[0].isEmpty).toBe(false);
    expect(rowsCustom[0].statusCategory).toBe(2);

    const unsetAsset = makeSampleAsset({
      status: '',
      statusCategory: undefined,
      attributes: [],
    });
    const rowsUnset = mergeAssetAttributesWithDefs(unsetAsset, defs);
    expect(rowsUnset[0].value).toBe('');
    expect(rowsUnset[0].isEmpty).toBe(true);
    expect(rowsUnset[0].statusCategory).toBeUndefined();
  });

  it('prefers Status attribute value over fallback obj.status in CSV export', () => {
    const asset = makeSampleAsset({
      status: 'Active',
      attributes: [{ name: 'Status', type: 'status', value: 'In Stock' }],
    });
    const { rows } = buildAssetsCsvMatrix([asset]);
    expect(rows[0][3]).toBe('In Stock');
  });

  it('maps status attributes with typeValueMulti ordering, empty typeValueMulti, comma-separated typeValue, and category', () => {
    const allStatuses = [
      { id: '1', name: 'Action Needed', category: 2 },
      { id: '2', name: 'Active', category: 1 },
      { id: '10', name: 'In Stock', category: 2, objectSchemaId: '12' },
      { id: '11', name: 'Deployed', category: 1, objectSchemaId: '12' },
    ];

    const restricted = mapJiraAttributeDef(
      { id: '201', name: 'Status', type: 7, typeValueMulti: ['10', '2', '11'] },
      'ot-hw',
      allStatuses
    );
    expect(restricted.kind).toBe('status');
    expect(restricted.statusOptions).toEqual([
      { id: '10', name: 'In Stock', category: 2, objectSchemaId: '12' },
      { id: '2', name: 'Active', category: 1 },
      { id: '11', name: 'Deployed', category: 1, objectSchemaId: '12' },
    ]);

    const unrestricted = mapJiraAttributeDef(
      { id: '202', name: 'Status', type: 7, typeValueMulti: [] },
      'ot-hw',
      allStatuses
    );
    expect(unrestricted.statusOptions).toEqual(allStatuses);

    const csvFallback = mapJiraAttributeDef(
      { id: '203', name: 'Status', type: 7, typeValue: '1,10' },
      'ot-hw',
      allStatuses
    );
    expect(csvFallback.statusOptions).toEqual([
      { id: '1', name: 'Action Needed', category: 2 },
      { id: '10', name: 'In Stock', category: 2, objectSchemaId: '12' },
    ]);
  });
});
