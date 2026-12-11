import { describe, expect, it } from 'vitest';
import {
  buildAssetsCsvMatrix,
  getDisplaySerial,
  mergeAssetAttributesWithDefs,
} from './assetUtils';
import { mapJiraAttributeDef } from '../../electron/jiraCloudClient';
import type { AssetObject, AssetTypeAttributeDef } from '../shared/types';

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
  });
});
