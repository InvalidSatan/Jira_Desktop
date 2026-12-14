import { describe, expect, it } from 'vitest';
import {
  buildJiraFieldUpdatePayload,
  extractIssueDetailFields,
  formatJiraWorklogStarted,
  parseJiraFieldMetadata,
} from './issueFieldUtils';

describe('extractIssueDetailFields', () => {
  it('extracts editable, readonly, ADF, Assets, JSM, and empty fields while filtering system noise', () => {
    const rawFields = {
      summary: 'Checkout outage',
      status: { id: '3', name: 'In Progress' },
      customfield_10019: '0|i0001:', // Rank (skip)
      customfield_10020: [{ id: 12, name: 'Sprint 24' }], // Sprint (skip)
      customfield_10010: {
        requestType: { id: '5', name: 'Report a System Outage (P1)', serviceDeskId: '1' },
      },
      components: [{ id: '101', name: 'Checkout Gateway' }],
      customfield_urgency: { id: '201', value: 'Critical' },
      customfield_orgs: [{ id: 'org-1', name: 'Enterprise Merchants' }],
      customfield_participants: [
        { accountId: 'acc-1', displayName: 'Maya Lin' },
        { accountId: 'acc-2', displayName: 'Elena Costa' },
      ],
      customfield_asset: [{ objectKey: 'INF-109', label: 'pg-primary-01' }],
      customfield_notes: {
        version: 1,
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Check WAL lag' }] }],
      },
      customfield_sla: {
        id: '12',
        name: 'Time to Resolution',
        ongoingCycle: { breached: false, remainingTime: { millis: 5000 } },
      },
      customfield_dev: '{pullrequest={dataType=pullrequest, state=OPEN}}',
      customfield_cost_center: null,
    };

    const names = {
      customfield_10010: 'Request Type',
      components: 'Components',
      customfield_urgency: 'Urgency',
      customfield_orgs: 'Organizations',
      customfield_participants: 'Request participants',
      customfield_asset: 'Affected CIs',
      customfield_notes: 'Root Cause Notes',
      customfield_sla: 'Time to Resolution',
      customfield_dev: 'Development',
      customfield_cost_center: 'Cost Center',
      customfield_date_needed: 'Target Cutover Date',
    };

    const editmetaFields = {
      customfield_10010: {
        name: 'Request Type',
        schema: { type: 'sd-customerrequesttype', custom: 'com.atlassian.servicedesk:vp-origin' },
      },
      components: {
        name: 'Components',
        schema: { type: 'array', items: 'component' },
        operations: ['add', 'set', 'remove'],
        allowedValues: [
          { id: '101', name: 'Checkout Gateway' },
          { id: '102', name: 'Billing Engine' },
        ],
      },
      customfield_urgency: {
        name: 'Urgency',
        schema: { type: 'option', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' },
        operations: ['set'],
        allowedValues: [
          { id: '201', value: 'Critical' },
          { id: '202', value: 'High' },
        ],
      },
      customfield_orgs: {
        name: 'Organizations',
        schema: { type: 'array', items: 'sd-customerorganization', custom: 'com.atlassian.servicedesk:sd-customer-organizations' },
        operations: ['add', 'set'],
        allowedValues: [
          { id: 'org-1', name: 'Enterprise Merchants' },
          { id: 'org-2', name: 'Acme Commerce' },
        ],
      },
      customfield_participants: {
        name: 'Request participants',
        schema: { type: 'array', items: 'user' },
        operations: ['add', 'set'],
      },
      customfield_notes: {
        name: 'Root Cause Notes',
        schema: { type: 'string', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textarea' },
        operations: ['set'],
      },
      customfield_cost_center: {
        name: 'Cost Center',
        schema: { type: 'string', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textfield' },
        operations: ['set'],
      },
      customfield_date_needed: {
        name: 'Target Cutover Date',
        schema: { type: 'date' },
        operations: ['set'],
      },
    };

    const fields = extractIssueDetailFields(rawFields, names, editmetaFields);
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));

    // System / rank / sprint / SLA / dev fields skipped cleanly
    expect(byKey['summary']).toBeUndefined();
    expect(byKey['customfield_10019']).toBeUndefined();
    expect(byKey['customfield_10020']).toBeUndefined();
    expect(byKey['customfield_sla']).toBeUndefined();
    expect(byKey['customfield_dev']).toBeUndefined();

    // Extracted with rich display values (zero [object Object])
    expect(byKey['customfield_10010']?.displayValue).toBe('Report a System Outage (P1)');
    expect(byKey['components']?.kind).toBe('components');
    expect(byKey['components']?.displayValue).toBe('Checkout Gateway');
    expect(byKey['customfield_urgency']?.kind).toBe('select');
    expect(byKey['customfield_urgency']?.displayValue).toBe('Critical');
    expect(byKey['customfield_orgs']?.kind).toBe('multiselect');
    expect(byKey['customfield_orgs']?.displayValue).toBe('Enterprise Merchants');
    expect(byKey['customfield_participants']?.kind).toBe('users');
    expect(byKey['customfield_participants']?.displayValue).toBe('Maya Lin, Elena Costa');
    expect(byKey['customfield_asset']?.kind).toBe('readonly');
    expect(byKey['customfield_asset']?.displayValue).toBe('INF-109 · pg-primary-01');
    expect(byKey['customfield_notes']?.kind).toBe('textarea');
    expect(byKey['customfield_notes']?.displayValue).toBe('Check WAL lag');

    // Empty editable fields from editmeta included cleanly
    expect(byKey['customfield_cost_center']?.displayValue).toBe('');
    expect(byKey['customfield_cost_center']?.editable).toBe(true);
    expect(byKey['customfield_date_needed']?.kind).toBe('date');

    // Prioritizes Request Type -> Components -> Urgency -> Organizations -> Request participants first
    expect(fields.slice(0, 5).map((f) => f.name)).toEqual([
      'Request Type',
      'Components',
      'Urgency',
      'Organizations',
      'Request participants',
    ]);
  });
});

describe('buildJiraFieldUpdatePayload', () => {
  it('formats edits into Jira REST API v3 payloads by field kind', () => {
    expect(
      buildJiraFieldUpdatePayload(
        {
          key: 'customfield_urgency',
          name: 'Urgency',
          kind: 'select',
          editable: true,
          required: false,
          displayValue: 'High',
          allowedValues: [{ id: '201', label: 'Critical', value: 'Critical' }],
        },
        '201'
      )
    ).toEqual({ id: '201' });

    expect(
      buildJiraFieldUpdatePayload(
        {
          key: 'components',
          name: 'Components',
          kind: 'components',
          editable: true,
          required: false,
          displayValue: '',
          allowedValues: [{ id: '101', label: 'Checkout Gateway' }],
        },
        ['101']
      )
    ).toEqual([{ id: '101' }]);

    expect(
      buildJiraFieldUpdatePayload(
        {
          key: 'customfield_mgr',
          name: 'Approving Manager',
          kind: 'user',
          editable: true,
          required: false,
          displayValue: '',
        },
        'acc-99'
      )
    ).toEqual({ accountId: 'acc-99' });

    expect(
      buildJiraFieldUpdatePayload(
        {
          key: 'customfield_participants',
          name: 'Request participants',
          kind: 'users',
          editable: true,
          required: false,
          displayValue: '',
        },
        ['acc-1', 'acc-2']
      )
    ).toEqual([{ accountId: 'acc-1' }, { accountId: 'acc-2' }]);

    expect(
      buildJiraFieldUpdatePayload(
        {
          key: 'customfield_num',
          name: 'Users Affected',
          kind: 'number',
          editable: true,
          required: false,
          displayValue: '',
        },
        '42'
      )
    ).toBe(42);

    expect(
      buildJiraFieldUpdatePayload(
        {
          key: 'environment',
          name: 'Environment',
          kind: 'textarea',
          editable: true,
          required: false,
          displayValue: '',
        },
        'Production us-east-1'
      )
    ).toMatchObject({
      version: 1,
      type: 'doc',
    });

    expect(
      buildJiraFieldUpdatePayload(
        {
          key: 'customfield_cost',
          name: 'Cost Center',
          kind: 'text',
          editable: true,
          required: false,
          displayValue: 'CC-1',
        },
        ''
      )
    ).toBeNull();
  });
});

describe('parseJiraFieldMetadata & formatJiraWorklogStarted', () => {
  it('parses transition/createmeta field metadata into IssueDetailField', () => {
    const resolution = parseJiraFieldMetadata('resolution', {
      name: 'Resolution',
      required: true,
      schema: { type: 'resolution' },
      allowedValues: [
        { id: '10000', name: 'Done' },
        { id: '10001', name: 'Won\'t Do' },
      ],
    });
    expect(resolution.kind).toBe('select');
    expect(resolution.required).toBe(true);
    expect(resolution.editable).toBe(true);
    expect(resolution.allowedValues?.map((o) => o.label)).toEqual(['Done', 'Won\'t Do']);

    const numField = parseJiraFieldMetadata('customfield_10123', {
      name: 'Users Impacted',
      required: false,
      defaultValue: 10,
      schema: { type: 'number' },
      operations: ['set'],
    });
    expect(numField.kind).toBe('number');
    expect(numField.displayValue).toBe('10');

    const userField = parseJiraFieldMetadata('customfield_10124', {
      name: 'Approver',
      required: true,
      schema: { type: 'user' },
    });
    expect(userField.kind).toBe('user');
    expect(userField.required).toBe(true);
  });

  it('formats worklog started timestamp into Jira Cloud ISO+0000 format', () => {
    const out = formatJiraWorklogStarted(new Date('2026-12-14T15:30:45.123Z'));
    expect(out).toBe('2026-12-14T15:30:45.123+0000');
    expect(out.endsWith('Z')).toBe(false);

    const fromStr = formatJiraWorklogStarted('2026-12-14T15:30:00.000Z');
    expect(fromStr).toBe('2026-12-14T15:30:00.000+0000');
  });
});
