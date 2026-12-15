import type { AssetObject, AssetSchema, Issue } from '../shared/types';

export interface QueryResult<T> {
  results: T[];
  error?: string;
}

export interface JqlValidationResult {
  valid: boolean;
  error?: string;
}

interface OrderSpec {
  field: string;
  dir: 'ASC' | 'DESC';
}

function stripQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function checkBalancedQuotesAndParens(input: string): string | null {
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if ((ch === '"' || ch === "'") && input[i - 1] !== '\\') {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
      continue;
    }

    if (!quote) {
      if (ch === '(') parenDepth++;
      else if (ch === ')') {
        parenDepth--;
        if (parenDepth < 0) {
          return 'Unexpected closing parenthesis in query.';
        }
      }
    }
  }

  if (quote !== null) {
    return 'Unclosed string literal in query.';
  }
  if (parenDepth !== 0) {
    return 'Unbalanced parentheses in query.';
  }
  return null;
}

function splitTopLevel(input: string, keyword: 'AND' | 'OR'): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;

  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if ((ch === '"' || ch === "'") && input[i - 1] !== '\\') {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
      current += ch;
      i++;
      continue;
    }

    if (!quote) {
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;

      if (parenDepth === 0) {
        const slice = input.slice(i);
        const re = new RegExp(`^\\s+${keyword}(?=\\s|$|\\()`, 'i');
        const m = re.exec(slice);
        if (m && current.trim().length > 0) {
          parts.push(current.trim());
          current = '';
          i += m[0].length;
          // Consume trailing whitespace immediately after the keyword so the next chunk starts clean
          while (i < input.length && /\s/.test(input[i])) i++;
          continue;
        }
      }
    }

    current += ch;
    i++;
  }

  if (current.trim().length > 0) {
    parts.push(current.trim());
  }
  return parts;
}

function parseList(rawList: string): string[] {
  const inner = rawList.trim().replace(/^\(/, '').replace(/\)$/, '');
  const items: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if ((ch === '"' || ch === "'") && inner[i - 1] !== '\\') {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
      current += ch;
    } else if (ch === ',' && !quote) {
      if (current.trim()) items.push(stripQuotes(current));
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) items.push(stripQuotes(current));
  return items;
}

function unwrapOuterParens(expr: string): string {
  let current = expr.trim();
  while (current.startsWith('(') && current.endsWith(')')) {
    let depth = 0;
    let quote: '"' | "'" | null = null;
    let wrapsEntireExpr = true;
    for (let i = 0; i < current.length; i++) {
      const ch = current[i];
      if ((ch === '"' || ch === "'") && current[i - 1] !== '\\') {
        if (quote === ch) quote = null;
        else if (!quote) quote = ch;
      } else if (!quote) {
        if (ch === '(') depth++;
        else if (ch === ')') {
          depth--;
          if (depth === 0 && i < current.length - 1) {
            wrapsEntireExpr = false;
            break;
          }
        }
      }
    }
    if (!wrapsEntireExpr) break;
    current = current.slice(1, -1).trim();
  }
  return current;
}

const PRIORITY_RANK: Record<string, number> = {
  Highest: 5,
  High: 4,
  Medium: 3,
  Low: 2,
  Lowest: 1,
};

const PRIORITY_RANK_LOWER: Record<string, number> = {
  highest: 5,
  high: 4,
  medium: 3,
  low: 2,
  lowest: 1,
};

const DATE_FIELDS = new Set([
  'updated',
  'created',
  'duedate',
  'due',
  'startdate',
  'resolved',
  'resolutiondate',
]);

const NUMERIC_FIELDS = new Set(['storypoints', 'story_points', 'points']);

function parseRelativeOffsetMs(
  rawOffset: string,
  defaultUnit: 'm' | 'h' | 'd' | 'w' | 'M' = 'd'
): number | null {
  const cleaned = stripQuotes(rawOffset).trim();
  if (!cleaned) return 0;

  const unitMatch = /^([+-]?)(\d+)\s*([mhdwM]?)$/i.exec(cleaned);
  if (!unitMatch) return null;

  const sign = unitMatch[1] === '-' ? -1 : 1;
  const amount = Number(unitMatch[2]);
  if (!Number.isFinite(amount)) return null;

  const unit = (unitMatch[3] || defaultUnit).toLowerCase();
  if (!unitMatch[3] && defaultUnit === 'M') {
    return sign * amount * 30 * 86_400_000;
  }

  const unitMs =
    unit === 'm'
      ? 60_000
      : unit === 'h'
      ? 3_600_000
      : unit === 'w'
      ? 7 * 86_400_000
      : 86_400_000;

  return sign * amount * unitMs;
}

export function parseJqlDateValue(raw: string, nowMs = Date.now()): number | null {
  const val = stripQuotes(raw).trim();
  if (!val) return null;

  if (/^now\(\s*\)$/i.test(val)) {
    return nowMs;
  }

  const fnMatch =
    /^(startOfDay|endOfDay|startOfWeek|endOfWeek|startOfMonth|endOfMonth)\(\s*([^)]*)\s*\)$/i.exec(
      val
    );
  if (fnMatch) {
    const fn = fnMatch[1].toLowerCase();
    const offsetStr = fnMatch[2].trim();
    const d = new Date(nowMs);
    let baseMs: number;
    let defaultUnit: 'd' | 'w' | 'M' = 'd';

    if (fn === 'startofday') {
      baseMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0);
    } else if (fn === 'endofday') {
      baseMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999);
    } else if (fn === 'startofweek') {
      defaultUnit = 'w';
      const dayOfWeek = d.getUTCDay(); // Sunday=0
      baseMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dayOfWeek, 0, 0, 0, 0);
    } else if (fn === 'endofweek') {
      defaultUnit = 'w';
      const dayOfWeek = d.getUTCDay();
      baseMs = Date.UTC(
        d.getUTCFullYear(),
        d.getUTCMonth(),
        d.getUTCDate() + (6 - dayOfWeek),
        23,
        59,
        59,
        999
      );
    } else if (fn === 'startofmonth') {
      defaultUnit = 'M';
      baseMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0);
    } else {
      defaultUnit = 'M';
      baseMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59, 999);
    }

    if (!offsetStr) return baseMs;
    const delta = parseRelativeOffsetMs(offsetStr, defaultUnit);
    return delta === null ? null : baseMs + delta;
  }

  const relMatch = /^([+-]?\d+\s*[mhdw])$/i.exec(val);
  if (relMatch) {
    const delta = parseRelativeOffsetMs(val, 'd');
    return delta === null ? null : nowMs + delta;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const ms = Date.parse(`${val}T00:00:00.000Z`);
    return Number.isNaN(ms) ? null : ms;
  }

  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(val)) {
    const ms = Date.parse(val.replace(' ', 'T'));
    return Number.isNaN(ms) ? null : ms;
  }

  const ms = Date.parse(val);
  return Number.isNaN(ms) ? null : ms;
}

function getIssueRawDateString(issue: Issue, fieldLower: string): string | undefined {
  switch (fieldLower) {
    case 'updated':
      return issue.updated;
    case 'created':
      return issue.created;
    case 'duedate':
    case 'due':
      return issue.dueDate;
    case 'startdate':
      return issue.startDate;
    case 'resolved':
    case 'resolutiondate':
      return issue.resolutionDate;
    default:
      return undefined;
  }
}

function getIssueFieldValues(issue: Issue, fieldRaw: string, currentUserAccountId: string): string[] {
  const f = fieldRaw.toLowerCase();
  switch (f) {
    case 'project':
      return [issue.projectKey];
    case 'key':
    case 'issuekey':
      return [issue.key];
    case 'summary':
      return [issue.summary];
    case 'description':
      return [issue.descriptionText];
    case 'text':
      return [
        `${issue.key} ${issue.summary} ${issue.descriptionText} ${issue.labels.join(' ')} ${
          issue.requestType ?? ''
        }`,
      ];
    case 'status':
      return [issue.status.name];
    case 'statuscategory':
      return [
        issue.status.category === 'todo'
          ? 'To Do'
          : issue.status.category === 'indeterminate'
          ? 'In Progress'
          : 'Done',
        issue.status.category,
      ];
    case 'priority':
      return [issue.priority];
    case 'type':
    case 'issuetype':
      return [issue.issueType];
    case 'assignee': {
      if (!issue.assignee) return ['EMPTY', 'UNASSIGNED'];
      const vals = [issue.assignee.displayName, issue.assignee.accountId];
      if (issue.assignee.emailAddress) vals.push(issue.assignee.emailAddress);
      if (issue.assignee.accountId === currentUserAccountId) vals.push('currentUser()');
      return vals;
    }
    case 'reporter': {
      const vals = [issue.reporter.displayName, issue.reporter.accountId];
      if (issue.reporter.emailAddress) vals.push(issue.reporter.emailAddress);
      if (issue.reporter.accountId === currentUserAccountId) vals.push('currentUser()');
      return vals;
    }
    case 'labels':
    case 'label':
      return issue.labels.length > 0 ? issue.labels : ['EMPTY'];
    case 'component':
    case 'components':
      return issue.components && issue.components.length > 0 ? issue.components : ['EMPTY'];
    case 'resolution':
      return issue.resolution ? [issue.resolution] : ['EMPTY', 'UNRESOLVED'];
    case 'requesttype':
      return issue.requestType ? [issue.requestType] : ['EMPTY'];
    case 'sprint':
      return issue.sprintId ? [issue.sprintId] : ['EMPTY'];
    case 'epic':
      return issue.epicKey ? [issue.epicKey] : ['EMPTY'];
    case 'updated':
      return issue.updated ? [issue.updated, issue.updated.slice(0, 10)] : ['EMPTY'];
    case 'created':
      return issue.created ? [issue.created, issue.created.slice(0, 10)] : ['EMPTY'];
    case 'duedate':
    case 'due':
      return issue.dueDate ? [issue.dueDate, issue.dueDate.slice(0, 10)] : ['EMPTY'];
    case 'startdate':
      return issue.startDate ? [issue.startDate, issue.startDate.slice(0, 10)] : ['EMPTY'];
    case 'resolved':
    case 'resolutiondate':
      return issue.resolutionDate ? [issue.resolutionDate, issue.resolutionDate.slice(0, 10)] : ['EMPTY'];
    case 'storypoints':
    case 'story_points':
    case 'points':
      return issue.storyPoints !== undefined ? [String(issue.storyPoints)] : ['EMPTY'];
    case 'sla': {
      if (!issue.slas || issue.slas.length === 0) return ['NONE'];
      const breached = issue.slas.some((s) => s.ongoingCycle?.breached);
      const atRisk = issue.slas.some(
        (s) => s.ongoingCycle && !s.ongoingCycle.breached && s.ongoingCycle.remainingMillis < 60 * 60 * 1000
      );
      if (breached) return ['BREACHED', 'AT_RISK'];
      if (atRisk) return ['AT_RISK'];
      return ['ON_TRACK'];
    }
    default:
      return [];
  }
}

function compareNumbers(lhs: number, rhs: number, op: '>=' | '<=' | '>' | '<'): boolean {
  if (op === '>=') return lhs >= rhs;
  if (op === '<=') return lhs <= rhs;
  if (op === '>') return lhs > rhs;
  return lhs < rhs;
}

function matchIssueCondition(
  issue: Issue,
  clauseRaw: string,
  currentUserAccountId: string,
  nowMs: number
): boolean {
  const clause = unwrapOuterParens(clauseRaw);
  if (!clause) return true;

  const orParts = splitTopLevel(clause, 'OR');
  if (orParts.length > 1) {
    return orParts.some((p) => matchIssueCondition(issue, p, currentUserAccountId, nowMs));
  }

  const andParts = splitTopLevel(clause, 'AND');
  if (andParts.length > 1) {
    return andParts.every((p) => matchIssueCondition(issue, p, currentUserAccountId, nowMs));
  }

  const inMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(NOT\s+IN|IN)\s+(\([^)]+\))$/i.exec(clause);
  if (inMatch) {
    const [, field, op, listRaw] = inMatch;
    const targets = parseList(listRaw).map((x) => x.toLowerCase());
    const fieldVals = getIssueFieldValues(issue, field, currentUserAccountId).map((v) => v.toLowerCase());
    const hit = fieldVals.some((v) => targets.includes(v));
    return op.toUpperCase().includes('NOT') ? !hit : hit;
  }

  const isEmptyMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(IS\s+NOT|IS)\s+(EMPTY|NULL)$/i.exec(clause);
  if (isEmptyMatch) {
    const [, field, op] = isEmptyMatch;
    const vals = getIssueFieldValues(issue, field, currentUserAccountId);
    const empty = vals.length === 0 || vals.includes('EMPTY');
    return op.toUpperCase().includes('NOT') ? !empty : empty;
  }

  const binMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(>=|<=|>|<|!=|!~|=|~)\s*(.+)$/.exec(clause);
  if (binMatch) {
    const [, field, op, rawVal] = binMatch;
    const fieldLower = field.toLowerCase();

    if (op === '>=' || op === '<=' || op === '>' || op === '<') {
      if (DATE_FIELDS.has(fieldLower)) {
        const issueRawDate = getIssueRawDateString(issue, fieldLower);
        if (!issueRawDate) return false;
        const lhsMs = parseJqlDateValue(issueRawDate, nowMs);
        const rhsMs = parseJqlDateValue(rawVal, nowMs);
        if (lhsMs === null || rhsMs === null) return false;
        return compareNumbers(lhsMs, rhsMs, op);
      }

      if (NUMERIC_FIELDS.has(fieldLower)) {
        if (issue.storyPoints === undefined || !Number.isFinite(issue.storyPoints)) {
          return false;
        }
        const rhsNum = Number(stripQuotes(rawVal));
        if (!Number.isFinite(rhsNum)) return false;
        return compareNumbers(issue.storyPoints, rhsNum, op);
      }

      if (fieldLower === 'priority') {
        const lhsRank = PRIORITY_RANK[issue.priority] ?? 0;
        const rhsRank = PRIORITY_RANK_LOWER[stripQuotes(rawVal).toLowerCase()];
        if (!rhsRank) return false;
        return compareNumbers(lhsRank, rhsRank, op);
      }

      return false;
    }

    const target = stripQuotes(rawVal).toLowerCase();
    const fieldVals = getIssueFieldValues(issue, field, currentUserAccountId).map((v) => v.toLowerCase());

    if (op === '=') {
      return fieldVals.some((v) => v === target);
    }
    if (op === '!=') {
      return !fieldVals.some((v) => v === target);
    }
    if (op === '~') {
      return fieldVals.some((v) => v.includes(target));
    }
    if (op === '!~') {
      return !fieldVals.some((v) => v.includes(target));
    }
  }

  // Fallback free-text search if user typed simple keywords
  const q = stripQuotes(clause).toLowerCase();
  return (
    issue.key.toLowerCase().includes(q) ||
    issue.summary.toLowerCase().includes(q) ||
    issue.descriptionText.toLowerCase().includes(q) ||
    issue.labels.some((l) => l.toLowerCase().includes(q))
  );
}

function extractOrderBy(trimmed: string): {
  filterPart: string;
  orderSpecs: OrderSpec[];
  hasOrderBy: boolean;
  error?: string;
} {
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;
  let orderIndex = -1;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if ((ch === '"' || ch === "'") && trimmed[i - 1] !== '\\') {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
      continue;
    }

    if (!quote) {
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;

      if (parenDepth === 0) {
        const prevChar = i > 0 ? trimmed[i - 1] : '';
        if (i === 0 || /\s|\)/.test(prevChar)) {
          const m = /^ORDER\s+BY(?=\s|$)/i.exec(trimmed.slice(i));
          if (m) {
            orderIndex = i;
            break;
          }
        }
      }
    }
  }

  if (orderIndex === -1) {
    return { filterPart: trimmed, orderSpecs: [], hasOrderBy: false };
  }

  const filterPart = trimmed.slice(0, orderIndex).trim();
  const afterKeyword = trimmed.slice(orderIndex).replace(/^ORDER\s+BY\s*/i, '').trim();
  if (!afterKeyword) {
    return {
      filterPart,
      orderSpecs: [],
      hasOrderBy: true,
      error: 'Invalid ORDER BY clause.',
    };
  }

  const rawTerms = afterKeyword.split(',');
  const orderSpecs: OrderSpec[] = [];
  for (const termRaw of rawTerms) {
    const term = termRaw.trim();
    if (!term) {
      return {
        filterPart,
        orderSpecs: [],
        hasOrderBy: true,
        error: 'Invalid ORDER BY clause.',
      };
    }
    const termMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(ASC|DESC))?$/i.exec(term);
    if (!termMatch) {
      return {
        filterPart,
        orderSpecs: [],
        hasOrderBy: true,
        error: 'Invalid ORDER BY clause.',
      };
    }
    orderSpecs.push({
      field: termMatch[1].toLowerCase(),
      dir: (termMatch[2]?.toUpperCase() as 'ASC' | 'DESC') ?? 'DESC',
    });
  }

  return { filterPart, orderSpecs, hasOrderBy: true };
}

function compareNullableTimestamp(aStr: string | undefined, bStr: string | undefined, multiplier: number): number {
  const aMissing = !aStr;
  const bMissing = !bStr;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  const aMs = parseJqlDateValue(aStr!) ?? 0;
  const bMs = parseJqlDateValue(bStr!) ?? 0;
  return (aMs - bMs) * multiplier;
}

function compareIssuesByOrderSpec(a: Issue, b: Issue, spec: OrderSpec): number {
  const multiplier = spec.dir === 'ASC' ? 1 : -1;
  let cmp = 0;

  switch (spec.field) {
    case 'priority':
      cmp = (PRIORITY_RANK[a.priority] ?? 0) - (PRIORITY_RANK[b.priority] ?? 0);
      return cmp * multiplier;
    case 'created':
      cmp = new Date(a.created).getTime() - new Date(b.created).getTime();
      return cmp * multiplier;
    case 'updated':
      cmp = new Date(a.updated).getTime() - new Date(b.updated).getTime();
      return cmp * multiplier;
    case 'duedate':
    case 'due':
      return compareNullableTimestamp(a.dueDate, b.dueDate, multiplier);
    case 'startdate':
      return compareNullableTimestamp(a.startDate, b.startDate, multiplier);
    case 'resolved':
    case 'resolutiondate':
      return compareNullableTimestamp(a.resolutionDate, b.resolutionDate, multiplier);
    case 'storypoints':
    case 'story_points':
    case 'points': {
      const aMissing = a.storyPoints === undefined;
      const bMissing = b.storyPoints === undefined;
      if (aMissing && bMissing) return 0;
      if (aMissing) return 1;
      if (bMissing) return -1;
      return ((a.storyPoints ?? 0) - (b.storyPoints ?? 0)) * multiplier;
    }
    case 'key':
    case 'issuekey':
      cmp = a.key.localeCompare(b.key, undefined, { numeric: true, sensitivity: 'base' });
      return cmp * multiplier;
    case 'status':
      cmp = a.status.name.localeCompare(b.status.name);
      return cmp * multiplier;
    case 'summary':
      cmp = a.summary.localeCompare(b.summary);
      return cmp * multiplier;
    case 'assignee':
      cmp = (a.assignee?.displayName ?? '').localeCompare(b.assignee?.displayName ?? '');
      return cmp * multiplier;
    case 'reporter':
      cmp = a.reporter.displayName.localeCompare(b.reporter.displayName);
      return cmp * multiplier;
    case 'issuetype':
    case 'type':
      cmp = a.issueType.localeCompare(b.issueType);
      return cmp * multiplier;
    case 'project':
      cmp = a.projectKey.localeCompare(b.projectKey);
      return cmp * multiplier;
    default:
      cmp = new Date(a.updated).getTime() - new Date(b.updated).getTime();
      return cmp * multiplier;
  }
}

function validateClauseSyntax(clauseRaw: string): string | null {
  const trimmed = clauseRaw.trim();
  if (!trimmed) return 'Empty clause in JQL query.';

  if (trimmed === '()') {
    return 'Empty parentheses in JQL query.';
  }

  const hadOuterParens = trimmed.startsWith('(') && trimmed.endsWith(')');
  const clause = unwrapOuterParens(trimmed);
  if (!clause) {
    return hadOuterParens ? 'Empty parentheses in JQL query.' : 'Empty clause in JQL query.';
  }

  if (/^(AND|OR)(?=\s|$|\()/i.test(clause)) {
    return 'Leading logical operator without left operand.';
  }
  if (/(?:^|\s|\))(AND|OR)$/i.test(clause)) {
    return 'Trailing logical operator without right operand.';
  }

  const orParts = splitTopLevel(clause, 'OR');
  if (orParts.length > 1) {
    for (const part of orParts) {
      const err = validateClauseSyntax(part);
      if (err) return err;
    }
    return null;
  }

  const andParts = splitTopLevel(clause, 'AND');
  if (andParts.length > 1) {
    for (const part of andParts) {
      const err = validateClauseSyntax(part);
      if (err) return err;
    }
    return null;
  }

  if (/\b(?:AND|OR)\b/i.test(clause)) {
    // Check if an unquoted AND/OR sits adjacently with no operand on one side (e.g. "project = PLAT OR AND status = Done")
    const strippedOr = clause.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
    if (/(?:^|\s|\))(?:AND|OR)\s+(?:AND|OR)(?=\s|$|\()/i.test(strippedOr)) {
      return 'Adjacent logical operators without an expression between them.';
    }
    if (/(?:^|\s|\))(?:AND|OR)\s*$/i.test(strippedOr) || /^\s*(?:AND|OR)(?=\s|$)/i.test(strippedOr)) {
      return 'Incomplete logical expression.';
    }
  }

  const inHeader = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:NOT\s+IN|IN)(?:\s+(.*))?$/i.exec(clause);
  if (inHeader) {
    const rest = (inHeader[2] ?? '').trim();
    if (!rest.startsWith('(') || !rest.endsWith(')')) {
      return `Incomplete ${inHeader[1]} IN clause: expected (value1, value2).`;
    }
    if (parseList(rest).length === 0) {
      return `Empty list in ${inHeader[1]} IN () clause.`;
    }
    return null;
  }

  const isHeader = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:IS\s+NOT|IS)(?:\s+(.*))?$/i.exec(clause);
  if (isHeader) {
    const rest = (isHeader[2] ?? '').trim().toUpperCase();
    if (rest !== 'EMPTY' && rest !== 'NULL') {
      return `Incomplete ${isHeader[1]} IS clause: expected EMPTY or NULL.`;
    }
    return null;
  }

  const doubleEq = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(==|!==|===)/.exec(clause);
  if (doubleEq) {
    return `Invalid operator "${doubleEq[2]}" (use = or != in JQL).`;
  }

  const opHeader = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(>=|<=|>|<|!=|!~|=|~|!)\s*(.*)$/.exec(clause);
  if (opHeader) {
    const [, field, op, rawVal] = opHeader;
    if (op === '!') {
      return `Invalid operator "!" after ${field} (use != or !~).`;
    }
    const val = rawVal.trim();
    if (!val) {
      return `Missing value after "${field} ${op}".`;
    }
    if (op === '>=' || op === '<=' || op === '>' || op === '<') {
      const f = field.toLowerCase();
      if (DATE_FIELDS.has(f) && parseJqlDateValue(val) === null) {
        return `Invalid date value "${stripQuotes(val)}" for ${field}.`;
      }
      if (NUMERIC_FIELDS.has(f) && !Number.isFinite(Number(stripQuotes(val)))) {
        return `Expected numeric value for ${field} ${op}.`;
      }
      if (f === 'priority' && !PRIORITY_RANK_LOWER[stripQuotes(val).toLowerCase()]) {
        return `Unknown priority "${stripQuotes(val)}" for ${field} ${op}.`;
      }
    }
    return null;
  }

  return null;
}

export function validateJqlSyntax(jql: string): JqlValidationResult {
  const trimmed = jql.trim();
  if (!trimmed) {
    return { valid: true };
  }

  const balanceError = checkBalancedQuotesAndParens(trimmed);
  if (balanceError) {
    return { valid: false, error: balanceError };
  }

  const extracted = extractOrderBy(trimmed);
  if (extracted.error) {
    return { valid: false, error: extracted.error };
  }

  if (extracted.filterPart) {
    const clauseErr = validateClauseSyntax(extracted.filterPart);
    if (clauseErr) {
      return { valid: false, error: clauseErr };
    }
  }

  return { valid: true };
}

export function evaluateJql(
  issues: Issue[],
  jql: string,
  currentUserAccountId: string
): QueryResult<Issue> {
  const trimmed = jql.trim();
  if (!trimmed) {
    return { results: issues };
  }

  const balanceError = checkBalancedQuotesAndParens(trimmed);
  if (balanceError) {
    return {
      results: [],
      error:
        balanceError === 'Unbalanced parentheses in query.'
          ? 'Unbalanced parentheses in JQL query.'
          : balanceError,
    };
  }

  const { filterPart, orderSpecs, hasOrderBy, error: orderError } = extractOrderBy(trimmed);
  if (orderError) {
    return { results: [], error: orderError };
  }

  const nowMs = Date.now();
  const filtered = filterPart
    ? issues.filter((issue) => matchIssueCondition(issue, filterPart, currentUserAccountId, nowMs))
    : [...issues];

  const effectiveSpecs: OrderSpec[] =
    hasOrderBy && orderSpecs.length > 0 ? orderSpecs : [{ field: 'updated', dir: 'DESC' }];

  filtered.sort((a, b) => {
    for (const spec of effectiveSpecs) {
      const cmp = compareIssuesByOrderSpec(a, b, spec);
      if (cmp !== 0) return cmp;
    }
    return 0;
  });

  return { results: filtered };
}

function getAssetFieldValues(obj: AssetObject, schemas: AssetSchema[], fieldRaw: string): string[] {
  const f = stripQuotes(fieldRaw).trim().toLowerCase();
  if (f === 'objectschema' || f === 'schema') {
    const schema = schemas.find((s) => s.id === obj.schemaId);
    return schema ? [schema.name, schema.key, schema.id] : [obj.schemaId];
  }
  if (f === 'objectschemaid' || f === 'schemaid') {
    return [obj.schemaId];
  }
  if (f === 'objecttype' || f === 'type') {
    return [obj.objectTypeName, obj.objectTypeId];
  }
  if (f === 'name' || f === 'label') {
    return [obj.label];
  }
  if (f === 'key' || f === 'objectkey') {
    return [obj.objectKey];
  }
  if (f === 'status') {
    const vals = [
      obj.status,
      ...obj.attributes
        .filter((a) => a.type === 'status' || a.name.toLowerCase() === 'status')
        .map((a) => a.value),
    ].filter((v) => v.trim().length > 0);
    return Array.from(new Set(vals));
  }
  if (f === 'criticality') {
    return obj.criticality ? [obj.criticality] : [];
  }
  if (f === 'owner') {
    return obj.owner ? [obj.owner.displayName, obj.owner.accountId] : [];
  }
  if (f === 'anyattribute') {
    return [
      obj.objectKey,
      obj.label,
      obj.objectTypeName,
      obj.status,
      ...(obj.criticality ? [obj.criticality] : []),
      ...(obj.serialNumber ? [obj.serialNumber] : []),
      ...(obj.assetTag ? [obj.assetTag] : []),
      ...(obj.owner ? [obj.owner.displayName] : []),
      ...obj.attributes.map((a) => a.value),
    ].filter(Boolean);
  }

  const matchedAttrs = obj.attributes.filter((a) => a.name.toLowerCase() === f);
  const values = matchedAttrs.map((a) => a.value);
  if ((f === 'serial number' || f === 'serialnumber') && obj.serialNumber) {
    if (!values.includes(obj.serialNumber)) values.push(obj.serialNumber);
  }
  if ((f === 'asset tag' || f === 'assettag') && obj.assetTag) {
    if (!values.includes(obj.assetTag)) values.push(obj.assetTag);
  }
  return values;
}

const AQL_FIELD_PATTERN =
  '("(?:[^"\\\\]|\\\\.)+"|\'(?:[^\'\\\\]|\\\\.)+\'|[a-zA-Z_][a-zA-Z0-9_\\s]*?)';
const AQL_IN_RE = new RegExp(`^${AQL_FIELD_PATTERN}\\s+(NOT\\s+IN|IN)\\s+(\\([^)]+\\))$`, 'i');
const AQL_LIKE_RE = new RegExp(`^${AQL_FIELD_PATTERN}\\s+(NOT\\s+LIKE|LIKE)\\s+(.+)$`, 'i');
const AQL_EMPTY_RE = new RegExp(
  `^${AQL_FIELD_PATTERN}\\s+(IS\\s+NOT|IS)\\s+(EMPTY|NULL)$`,
  'i'
);
const AQL_BIN_RE = new RegExp(`^${AQL_FIELD_PATTERN}\\s*(!=|=)\\s*(.+)$`);

function matchAssetCondition(obj: AssetObject, schemas: AssetSchema[], clauseRaw: string): boolean {
  const clause = unwrapOuterParens(clauseRaw);
  if (!clause) return true;

  const orParts = splitTopLevel(clause, 'OR');
  if (orParts.length > 1) {
    return orParts.some((p) => matchAssetCondition(obj, schemas, p));
  }

  const andParts = splitTopLevel(clause, 'AND');
  if (andParts.length > 1) {
    return andParts.every((p) => matchAssetCondition(obj, schemas, p));
  }

  const inMatch = AQL_IN_RE.exec(clause);
  if (inMatch) {
    const [, field, op, listRaw] = inMatch;
    const targets = parseList(listRaw).map((x) => x.toLowerCase());
    const fieldVals = getAssetFieldValues(obj, schemas, field).map((v) => v.toLowerCase());
    const hit = fieldVals.some((v) => targets.includes(v));
    return op.toUpperCase().includes('NOT') ? !hit : hit;
  }

  const likeMatch = AQL_LIKE_RE.exec(clause);
  if (likeMatch) {
    const [, field, op, rawVal] = likeMatch;
    const target = stripQuotes(rawVal).toLowerCase();
    const fieldVals = getAssetFieldValues(obj, schemas, field).map((v) => v.toLowerCase());
    const hit = fieldVals.some((v) => v.includes(target));
    return op.toUpperCase().includes('NOT') ? !hit : hit;
  }

  const emptyMatch = AQL_EMPTY_RE.exec(clause);
  if (emptyMatch) {
    const [, field, op] = emptyMatch;
    const vals = getAssetFieldValues(obj, schemas, field).filter((v) => v.trim().length > 0);
    const isEmpty = vals.length === 0;
    return op.toUpperCase().includes('NOT') ? !isEmpty : isEmpty;
  }

  const binMatch = AQL_BIN_RE.exec(clause);
  if (binMatch) {
    const [, field, op, rawVal] = binMatch;
    const target = stripQuotes(rawVal).toLowerCase();
    const fieldVals = getAssetFieldValues(obj, schemas, field).map((v) => v.toLowerCase());
    if (op === '=') return fieldVals.some((v) => v === target);
    if (op === '!=') return !fieldVals.some((v) => v === target);
  }

  const q = stripQuotes(clause).toLowerCase();
  return (
    obj.objectKey.toLowerCase().includes(q) ||
    obj.label.toLowerCase().includes(q) ||
    obj.objectTypeName.toLowerCase().includes(q) ||
    (obj.serialNumber?.toLowerCase().includes(q) ?? false) ||
    (obj.assetTag?.toLowerCase().includes(q) ?? false) ||
    obj.attributes.some((a) => a.value.toLowerCase().includes(q))
  );
}

export function evaluateAql(
  objects: AssetObject[],
  schemas: AssetSchema[],
  aql: string
): QueryResult<AssetObject> {
  const trimmed = aql.trim();
  if (!trimmed) {
    return { results: objects };
  }

  const balanceError = checkBalancedQuotesAndParens(trimmed);
  if (balanceError) {
    return {
      results: [],
      error:
        balanceError === 'Unbalanced parentheses in query.'
          ? 'Unbalanced parentheses in AQL query.'
          : balanceError,
    };
  }

  const results = objects.filter((obj) => matchAssetCondition(obj, schemas, trimmed));
  return { results };
}
