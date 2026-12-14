import type { AppPreferences, CannedResponse } from './types';

export interface CannedResponseContext {
  issueKey?: string;
  summary?: string;
  reporterName?: string;
  assigneeName?: string;
  currentUserName?: string;
}

export const DEFAULT_CANNED_RESPONSES: CannedResponse[] = [
  {
    id: 'canned-request-more-info',
    title: 'Request More Info',
    category: 'Support',
    isInternalDefault: false,
    body: [
      'Hi {{reporterName}},',
      '',
      'Thanks for reaching out regarding **{{issueKey}}** ({{summary}}). To help us investigate further, could you please share:',
      '- Steps to reproduce the issue (or exact timestamps)',
      '- Any relevant screenshots, error codes, or log snippets',
      '- Whether multiple users or devices are affected',
      '',
      'Thanks,',
      '{{currentUserName}}',
    ].join('\n'),
  },
  {
    id: 'canned-acknowledged-investigating',
    title: 'Acknowledged & Investigating',
    category: 'Support',
    isInternalDefault: false,
    body: [
      'Hi {{reporterName}},',
      '',
      'We have received **{{issueKey}}** and {{currentUserName}} is actively reviewing it now. We will follow up as soon as we have an update.',
    ].join('\n'),
  },
  {
    id: 'canned-resolution-summary',
    title: 'Resolution Summary',
    category: 'Support',
    isInternalDefault: false,
    body: [
      'Hi {{reporterName}},',
      '',
      '**{{issueKey}}** ({{summary}}) has been resolved:',
      '- **Root Cause:** ',
      '- **Fix Applied:** ',
      '- **Verification:** ',
      '',
      'Please let us know if you continue seeing any issues.',
    ].join('\n'),
  },
  {
    id: 'canned-internal-handoff',
    title: 'Internal Handoff Note',
    category: 'Internal',
    isInternalDefault: true,
    body: [
      '### Internal Handoff — {{issueKey}}',
      '- **Current Assignee:** {{assigneeName}}',
      '- **Reporter:** {{reporterName}}',
      '- **Findings so far:** ',
      '- **Next step:** ',
    ].join('\n'),
  },
];

/**
 * Returns user-configured canned responses when explicitly stored (including an empty array),
 * falling back to built-in defaults only when the preference is unset.
 */
export function resolveCannedResponses(prefs?: AppPreferences | null): CannedResponse[] {
  if (prefs && Array.isArray(prefs.cannedResponses)) {
    return prefs.cannedResponses;
  }
  return DEFAULT_CANNED_RESPONSES;
}

/**
 * Expands `{{variable}}` placeholders inside a canned response template body.
 */
export function expandCannedResponseTemplate(
  body: string,
  ctx: CannedResponseContext
): string {
  const issueKey = ctx.issueKey?.trim() || '';
  const summary = ctx.summary?.trim() || '';
  const reporterName = ctx.reporterName?.trim() || 'there';
  const assigneeName = ctx.assigneeName?.trim() || 'Unassigned';
  const currentUserName = ctx.currentUserName?.trim() || 'Team';

  return (body ?? '')
    .replace(/\{\{\s*issueKey\s*\}\}/g, issueKey)
    .replace(/\{\{\s*summary\s*\}\}/g, summary)
    .replace(/\{\{\s*reporterName\s*\}\}/g, reporterName)
    .replace(/\{\{\s*assigneeName\s*\}\}/g, assigneeName)
    .replace(/\{\{\s*currentUserName\s*\}\}/g, currentUserName);
}
