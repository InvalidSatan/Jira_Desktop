import type { AssetObject, AssetSchema, Issue } from '../shared/types';

export interface QueryResult<T> {
  results: T[];
  error?: string;
}

function stripQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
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
        const re = new RegExp(`^\\s+${keyword}\\s+`, 'i');
        const m = re.exec(slice);
        if (m && current.trim().length > 0) {
          parts.push(current.trim());
          current = '';
          i += m[0].length;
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
    if (ch === '"' || ch === "'") {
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
  const trimmed = expr.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return trimmed;
  let depth = 0;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"' || ch === "'") {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
    } else if (!quote) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0 && i < trimmed.length - 1) return trimmed;
      }
    }
  }
  return trimmed.slice(1, -1).trim();
}

const PRIORITY_RANK: Record<string, number> = {
  Highest: 5,
  High: 4,
  Medium: 3,
  Low: 2,
  Lowest: 1,
};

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
      if (issue.reporter.accountId === currentUserAccountId) vals.push('currentUser()');
      return vals;
    }
    case 'labels':
    case 'label':
      return issue.labels.length > 0 ? issue.labels : ['EMPTY'];
    case 'sprint':
      return issue.sprintId ? [issue.sprintId] : ['EMPTY'];
    case 'epic':
      return issue.epicKey ? [issue.epicKey] : ['EMPTY'];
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

function matchIssueCondition(issue: Issue, clauseRaw: string, currentUserAccountId: string): boolean {
  const clause = unwrapOuterParens(clauseRaw);
  if (!clause) return true;

  const orParts = splitTopLevel(clause, 'OR');
  if (orParts.length > 1) {
    return orParts.some((p) => matchIssueCondition(issue, p, currentUserAccountId));
  }

  const andParts = splitTopLevel(clause, 'AND');
  if (andParts.length > 1) {
    return andParts.every((p) => matchIssueCondition(issue, p, currentUserAccountId));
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

  const binMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(!=|!~|=|~)\s*(.+)$/.exec(clause);
  if (binMatch) {
    const [, field, op, rawVal] = binMatch;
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

export function evaluateJql(
  issues: Issue[],
  jql: string,
  currentUserAccountId: string
): QueryResult<Issue> {
  const trimmed = jql.trim();
  if (!trimmed) {
    return { results: issues };
  }

  const orderMatch = /\s+ORDER\s+BY\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(ASC|DESC))?\s*$/i.exec(trimmed);
  let filterPart = trimmed;
  let orderField = 'updated';
  let orderDir: 'ASC' | 'DESC' = 'DESC';

  if (orderMatch) {
    orderField = orderMatch[1].toLowerCase();
    orderDir = (orderMatch[2]?.toUpperCase() as 'ASC' | 'DESC') ?? 'DESC';
    filterPart = trimmed.slice(0, orderMatch.index).trim();
  } else if (/^ORDER\s+BY\s+/i.test(trimmed)) {
    const directOrder = /^ORDER\s+BY\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(ASC|DESC))?\s*$/i.exec(trimmed);
    if (!directOrder) {
      return { results: [], error: 'Invalid ORDER BY clause.' };
    }
    orderField = directOrder[1].toLowerCase();
    orderDir = (directOrder[2]?.toUpperCase() as 'ASC' | 'DESC') ?? 'DESC';
    filterPart = '';
  }

  const openParens = (filterPart.match(/\(/g) ?? []).length;
  const closeParens = (filterPart.match(/\)/g) ?? []).length;
  if (openParens !== closeParens) {
    return { results: [], error: 'Unbalanced parentheses in JQL query.' };
  }

  const filtered = filterPart
    ? issues.filter((issue) => matchIssueCondition(issue, filterPart, currentUserAccountId))
    : [...issues];

  const multiplier = orderDir === 'ASC' ? 1 : -1;
  filtered.sort((a, b) => {
    let cmp = 0;
    switch (orderField) {
      case 'priority':
        cmp = (PRIORITY_RANK[a.priority] ?? 0) - (PRIORITY_RANK[b.priority] ?? 0);
        break;
      case 'created':
        cmp = new Date(a.created).getTime() - new Date(b.created).getTime();
        break;
      case 'updated':
        cmp = new Date(a.updated).getTime() - new Date(b.updated).getTime();
        break;
      case 'key':
        cmp = a.key.localeCompare(b.key);
        break;
      case 'status':
        cmp = a.status.name.localeCompare(b.status.name);
        break;
      case 'summary':
        cmp = a.summary.localeCompare(b.summary);
        break;
      default:
        cmp = new Date(a.updated).getTime() - new Date(b.updated).getTime();
    }
    return cmp * multiplier;
  });

  return { results: filtered };
}

function getAssetFieldValues(obj: AssetObject, schemas: AssetSchema[], fieldRaw: string): string[] {
  const f = fieldRaw.toLowerCase();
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
    return [obj.status];
  }
  if (f === 'criticality') {
    return obj.criticality ? [obj.criticality] : [];
  }
  if (f === 'owner') {
    return obj.owner ? [obj.owner.displayName, obj.owner.accountId] : [];
  }

  const matchedAttrs = obj.attributes.filter((a) => a.name.toLowerCase() === f);
  return matchedAttrs.map((a) => a.value);
}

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

  const inMatch = /^([a-zA-Z_][a-zA-Z0-9_\s]*?)\s+(NOT\s+IN|IN)\s+(\([^)]+\))$/i.exec(clause);
  if (inMatch) {
    const [, field, op, listRaw] = inMatch;
    const targets = parseList(listRaw).map((x) => x.toLowerCase());
    const fieldVals = getAssetFieldValues(obj, schemas, field.trim()).map((v) => v.toLowerCase());
    const hit = fieldVals.some((v) => targets.includes(v));
    return op.toUpperCase().includes('NOT') ? !hit : hit;
  }

  const likeMatch = /^([a-zA-Z_][a-zA-Z0-9_\s]*?)\s+(NOT\s+LIKE|LIKE)\s+(.+)$/i.exec(clause);
  if (likeMatch) {
    const [, field, op, rawVal] = likeMatch;
    const target = stripQuotes(rawVal).toLowerCase();
    const fieldVals = getAssetFieldValues(obj, schemas, field.trim()).map((v) => v.toLowerCase());
    const hit = fieldVals.some((v) => v.includes(target));
    return op.toUpperCase().includes('NOT') ? !hit : hit;
  }

  const binMatch = /^([a-zA-Z_][a-zA-Z0-9_\s]*?)\s*(!=|=)\s*(.+)$/.exec(clause);
  if (binMatch) {
    const [, field, op, rawVal] = binMatch;
    const target = stripQuotes(rawVal).toLowerCase();
    const fieldVals = getAssetFieldValues(obj, schemas, field.trim()).map((v) => v.toLowerCase());
    if (op === '=') return fieldVals.some((v) => v === target);
    if (op === '!=') return !fieldVals.some((v) => v === target);
  }

  const q = stripQuotes(clause).toLowerCase();
  return (
    obj.objectKey.toLowerCase().includes(q) ||
    obj.label.toLowerCase().includes(q) ||
    obj.objectTypeName.toLowerCase().includes(q) ||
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

  const openParens = (trimmed.match(/\(/g) ?? []).length;
  const closeParens = (trimmed.match(/\)/g) ?? []).length;
  if (openParens !== closeParens) {
    return { results: [], error: 'Unbalanced parentheses in AQL query.' };
  }

  const results = objects.filter((obj) => matchAssetCondition(obj, schemas, trimmed));
  return { results };
}
