export interface JqlSuggestionItem {
  label: string;
  insertText: string;
  kind: 'field' | 'operator' | 'value' | 'keyword';
  detail?: string;
}

export interface JqlAutocompleteContext {
  projects: string[];
  statuses: string[];
  priorities: string[];
  issueTypes: string[];
  users: Array<{ displayName: string; accountId: string }>;
  labels: string[];
}

export interface JqlAutocompleteResult {
  replaceStart: number;
  replaceEnd: number;
  items: JqlSuggestionItem[];
}

const JQL_FIELDS: Array<{ field: string; detail: string; kind: 'date' | 'num' | 'priority' | 'text' | 'enum' }> = [
  { field: 'assignee', detail: 'Assigned user', kind: 'enum' },
  { field: 'project', detail: 'Project key', kind: 'enum' },
  { field: 'status', detail: 'Workflow status', kind: 'enum' },
  { field: 'statusCategory', detail: 'To Do / In Progress / Done', kind: 'enum' },
  { field: 'priority', detail: 'Issue priority', kind: 'priority' },
  { field: 'issuetype', detail: 'Story, Bug, Incident, Task...', kind: 'enum' },
  { field: 'reporter', detail: 'Issue reporter', kind: 'enum' },
  { field: 'labels', detail: 'Issue label tag', kind: 'enum' },
  { field: 'updated', detail: 'Last updated timestamp', kind: 'date' },
  { field: 'created', detail: 'Created timestamp', kind: 'date' },
  { field: 'duedate', detail: 'Due date', kind: 'date' },
  { field: 'storyPoints', detail: 'Story point estimate', kind: 'num' },
  { field: 'text', detail: 'Full-text search', kind: 'text' },
  { field: 'summary', detail: 'Summary text', kind: 'text' },
  { field: 'description', detail: 'Description text', kind: 'text' },
  { field: 'sprint', detail: 'Sprint ID', kind: 'enum' },
  { field: 'epic', detail: 'Parent Epic key', kind: 'enum' },
  { field: 'resolution', detail: 'Resolution state', kind: 'enum' },
  { field: 'component', detail: 'Project component', kind: 'enum' },
  { field: 'sla', detail: 'SLA state (BREACHED, AT_RISK)', kind: 'enum' },
];

const SORTABLE_FIELDS = [
  'priority',
  'updated',
  'created',
  'duedate',
  'storyPoints',
  'status',
  'key',
  'summary',
  'assignee',
  'issuetype',
  'project',
];

function formatJqlValue(raw: string): string {
  if (/^[a-zA-Z0-9_.:+-]+$/.test(raw) || /\(\)$/.test(raw)) {
    return raw;
  }
  const escaped = raw.replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function findTokenEnd(input: string, cursorPos: number): number {
  let end = cursorPos;
  while (end < input.length && !/[\s(),]/.test(input[end])) {
    end++;
  }
  return end;
}

function findTopLevelOrderByStart(beforeCursor: string): number {
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;

  for (let i = 0; i < beforeCursor.length; i++) {
    const ch = beforeCursor[i];
    if ((ch === '"' || ch === "'") && beforeCursor[i - 1] !== '\\') {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
      continue;
    }
    if (!quote) {
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;

      if (parenDepth === 0) {
        const prev = i > 0 ? beforeCursor[i - 1] : '';
        if (i === 0 || /\s|\)/.test(prev)) {
          const m = /^ORDER\s+BY(?=\s|$)/i.exec(beforeCursor.slice(i));
          if (m && i + m[0].length <= beforeCursor.length && /\s$/.test(beforeCursor.slice(i, i + m[0].length + 1))) {
            return i + m[0].length;
          }
        }
      }
    }
  }
  return -1;
}

function findCurrentClauseStart(beforeCursor: string): { clauseStart: number; inQuote: '"' | "'" | null; openQuoteIndex: number } {
  let quote: '"' | "'" | null = null;
  let openQuoteIndex = -1;
  let parenDepth = 0;
  let lastBoundary = 0;

  for (let i = 0; i < beforeCursor.length; i++) {
    const ch = beforeCursor[i];
    if ((ch === '"' || ch === "'") && beforeCursor[i - 1] !== '\\') {
      if (quote === ch) {
        quote = null;
        openQuoteIndex = -1;
      } else if (!quote) {
        quote = ch;
        openQuoteIndex = i;
      }
      continue;
    }
    if (!quote) {
      if (ch === '(') {
        parenDepth++;
        // Check if "(" starts a grouping or an IN (...) list
        const preceding = beforeCursor.slice(lastBoundary, i).trim();
        if (!/\b(?:NOT\s+IN|IN)$/i.test(preceding)) {
          lastBoundary = i + 1;
        }
      } else if (ch === ')') {
        if (parenDepth > 0) parenDepth--;
      } else if (i === 0 || /\s|\)/.test(beforeCursor[i - 1])) {
        const opMatch = /^(?:AND|OR)(?=\s|$|\()/i.exec(beforeCursor.slice(i));
        if (opMatch) {
          const afterOp = i + opMatch[0].length;
          if (afterOp < beforeCursor.length && /[\s(]/.test(beforeCursor[afterOp])) {
            lastBoundary = afterOp;
          }
        }
      }
    }
  }

  return { clauseStart: lastBoundary, inQuote: quote, openQuoteIndex };
}

function getValueSuggestionsForField(fieldLower: string, ctx: JqlAutocompleteContext): JqlSuggestionItem[] {
  const pushUnique = (
    out: JqlSuggestionItem[],
    seen: Set<string>,
    label: string,
    insertText: string,
    detail?: string
  ) => {
    const key = `${label.toLowerCase()}::${insertText.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ label, insertText, kind: 'value', detail });
  };

  const items: JqlSuggestionItem[] = [];
  const seen = new Set<string>();

  switch (fieldLower) {
    case 'project':
      for (const p of ctx.projects) pushUnique(items, seen, p, formatJqlValue(p), 'Project');
      break;
    case 'status':
      for (const s of ctx.statuses) pushUnique(items, seen, s, formatJqlValue(s), 'Status');
      break;
    case 'statuscategory':
      pushUnique(items, seen, 'To Do', '"To Do"', 'Category');
      pushUnique(items, seen, 'In Progress', '"In Progress"', 'Category');
      pushUnique(items, seen, 'Done', '"Done"', 'Category');
      break;
    case 'priority':
      for (const pr of ctx.priorities.length ? ctx.priorities : ['Highest', 'High', 'Medium', 'Low', 'Lowest']) {
        pushUnique(items, seen, pr, pr, 'Priority');
      }
      break;
    case 'issuetype':
    case 'type':
      for (const t of ctx.issueTypes) pushUnique(items, seen, t, formatJqlValue(t), 'Issue type');
      break;
    case 'assignee':
      pushUnique(items, seen, 'currentUser()', 'currentUser()', 'Logged-in user');
      pushUnique(items, seen, 'EMPTY', 'EMPTY', 'Unassigned');
      for (const u of ctx.users) {
        pushUnique(items, seen, u.displayName, formatJqlValue(u.displayName), 'User');
      }
      break;
    case 'reporter':
      pushUnique(items, seen, 'currentUser()', 'currentUser()', 'Logged-in user');
      for (const u of ctx.users) {
        pushUnique(items, seen, u.displayName, formatJqlValue(u.displayName), 'User');
      }
      break;
    case 'labels':
    case 'label':
      pushUnique(items, seen, 'EMPTY', 'EMPTY', 'No labels');
      for (const l of ctx.labels) pushUnique(items, seen, l, formatJqlValue(l), 'Label');
      break;
    case 'updated':
    case 'created':
    case 'duedate':
    case 'due':
      pushUnique(items, seen, '-7d', '-7d', 'Last 7 days');
      pushUnique(items, seen, '-30d', '-30d', 'Last 30 days');
      pushUnique(items, seen, '-90d', '-90d', 'Last 90 days');
      pushUnique(items, seen, '-24h', '-24h', 'Last 24 hours');
      pushUnique(items, seen, 'startOfDay()', 'startOfDay()', 'Start of today (UTC)');
      pushUnique(items, seen, 'startOfWeek()', 'startOfWeek()', 'Start of week (UTC)');
      pushUnique(items, seen, 'now()', 'now()', 'Current time');
      break;
    case 'sla':
      pushUnique(items, seen, 'BREACHED', 'BREACHED', 'SLA breached');
      pushUnique(items, seen, 'AT_RISK', 'AT_RISK', '< 1h remaining');
      pushUnique(items, seen, 'ON_TRACK', 'ON_TRACK', 'Within SLA');
      break;
    case 'resolution':
      pushUnique(items, seen, 'EMPTY', 'EMPTY', 'Unresolved');
      pushUnique(items, seen, 'Done', 'Done', 'Resolved');
      pushUnique(items, seen, "Won't Do", '"Won\'t Do"', 'Resolved');
      pushUnique(items, seen, 'Duplicate', 'Duplicate', 'Resolved');
      break;
    case 'storypoints':
    case 'story_points':
    case 'points':
      for (const pt of ['1', '2', '3', '5', '8', '13', 'EMPTY']) {
        pushUnique(items, seen, pt, pt, pt === 'EMPTY' ? 'Unestimated' : 'Points');
      }
      break;
    default:
      pushUnique(items, seen, 'EMPTY', 'EMPTY');
      break;
  }

  return items;
}

function getOperatorsForField(fieldLower: string): JqlSuggestionItem[] {
  const meta = JQL_FIELDS.find((f) => f.field.toLowerCase() === fieldLower);
  const ops: JqlSuggestionItem[] = [];

  if (meta?.kind === 'text') {
    ops.push(
      { label: '~', insertText: '~ ', kind: 'operator', detail: 'Contains text' },
      { label: '!~', insertText: '!~ ', kind: 'operator', detail: 'Does not contain' },
      { label: 'IS EMPTY', insertText: 'IS EMPTY ', kind: 'operator', detail: 'Blank' }
    );
    return ops;
  }

  ops.push(
    { label: '=', insertText: '= ', kind: 'operator', detail: 'Equals' },
    { label: '!=', insertText: '!= ', kind: 'operator', detail: 'Not equals' }
  );

  if (meta?.kind === 'date' || meta?.kind === 'num' || meta?.kind === 'priority') {
    ops.push(
      { label: '>=', insertText: '>= ', kind: 'operator', detail: 'Greater or equal' },
      { label: '<=', insertText: '<= ', kind: 'operator', detail: 'Less or equal' },
      { label: '>', insertText: '> ', kind: 'operator', detail: 'Greater than' },
      { label: '<', insertText: '< ', kind: 'operator', detail: 'Less than' }
    );
  }

  if (meta?.kind !== 'date') {
    ops.push(
      { label: 'IN (...)', insertText: 'IN (', kind: 'operator', detail: 'Matches list' },
      { label: 'NOT IN (...)', insertText: 'NOT IN (', kind: 'operator', detail: 'Excludes list' }
    );
  }

  ops.push(
    { label: 'IS EMPTY', insertText: 'IS EMPTY ', kind: 'operator', detail: 'Field unset' },
    { label: 'IS NOT EMPTY', insertText: 'IS NOT EMPTY ', kind: 'operator', detail: 'Field set' }
  );

  return ops;
}

function filterSuggestions(items: JqlSuggestionItem[], partial: string, limit = 12): JqlSuggestionItem[] {
  const q = partial.trim().replace(/^["']|["']$/g, '').toLowerCase();
  if (!q) return items.slice(0, limit);
  const startsWith = items.filter((item) => item.label.toLowerCase().startsWith(q));
  const contains = items.filter(
    (item) => !item.label.toLowerCase().startsWith(q) && item.label.toLowerCase().includes(q)
  );
  return [...startsWith, ...contains].slice(0, limit);
}

export function getJqlSuggestions(
  input: string,
  cursorPos: number,
  ctx: JqlAutocompleteContext
): JqlAutocompleteResult {
  const clampedCursor = Math.max(0, Math.min(cursorPos, input.length));
  const beforeCursor = input.slice(0, clampedCursor);
  const replaceEnd = findTokenEnd(input, clampedCursor);

  // 1. Check ORDER BY context
  const orderBodyStart = findTopLevelOrderByStart(beforeCursor);
  if (orderBodyStart !== -1) {
    const orderTail = beforeCursor.slice(orderBodyStart);
    const lastCommaOffset = orderTail.lastIndexOf(',');
    const currentTermStart =
      lastCommaOffset === -1 ? orderBodyStart : orderBodyStart + lastCommaOffset + 1;
    const termRaw = beforeCursor.slice(currentTermStart);
    const leadingSpaces = termRaw.length - termRaw.trimStart().length;
    const term = termRaw.trimStart();

    // Check if field + whitespace (+ partial direction) is already typed
    const dirMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+([a-zA-Z]*)$/.exec(term);
    if (dirMatch) {
      const partialDir = dirMatch[2];
      const replaceStart = clampedCursor - partialDir.length;
      const items = filterSuggestions(
        [
          { label: 'DESC', insertText: 'DESC', kind: 'keyword', detail: 'Descending order' },
          { label: 'ASC', insertText: 'ASC', kind: 'keyword', detail: 'Ascending order' },
        ],
        partialDir
      );
      return { replaceStart, replaceEnd, items };
    }

    const partialField = term.trim();
    const replaceStart = currentTermStart + leadingSpaces;
    const items = filterSuggestions(
      SORTABLE_FIELDS.map((f) => ({
        label: f,
        insertText: `${f} `,
        kind: 'field' as const,
        detail: 'Sort field',
      })),
      partialField
    );
    return { replaceStart, replaceEnd, items };
  }

  // 2. Analyze current clause
  const { clauseStart, inQuote, openQuoteIndex } = findCurrentClauseStart(beforeCursor);
  const clauseSlice = beforeCursor.slice(clauseStart);
  const trimmedClause = clauseSlice.trimStart();

  // Value inside IN (...) list
  const inListMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:NOT\s+IN|IN)\s*\((.*)$/i.exec(trimmedClause);
  if (inListMatch) {
    const [, field, insideParen] = inListMatch;
    if (!inQuote && insideParen.includes(')')) {
      // Closed IN list with trailing space -> logical connectors
      const afterParen = insideParen.slice(insideParen.lastIndexOf(')') + 1);
      const partialKw = afterParen.trimStart();
      if (/^\s/.test(afterParen)) {
        const replaceStart = clampedCursor - partialKw.length;
        const items = filterSuggestions(
          [
            { label: 'AND', insertText: 'AND ', kind: 'keyword', detail: 'Logical AND' },
            { label: 'OR', insertText: 'OR ', kind: 'keyword', detail: 'Logical OR' },
            { label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword', detail: 'Sort results' },
          ],
          partialKw
        );
        return { replaceStart, replaceEnd, items };
      }
      return { replaceStart: clampedCursor, replaceEnd: clampedCursor, items: [] };
    }

    let lastComma = -1;
    let listQuote: '"' | "'" | null = null;
    for (let i = 0; i < insideParen.length; i++) {
      const ch = insideParen[i];
      if ((ch === '"' || ch === "'") && insideParen[i - 1] !== '\\') {
        if (listQuote === ch) listQuote = null;
        else if (!listQuote) listQuote = ch;
      } else if (ch === ',' && !listQuote) {
        lastComma = i;
      }
    }
    const rawItem = lastComma === -1 ? insideParen : insideParen.slice(lastComma + 1);
    const partialVal = rawItem.trimStart();
    const replaceStart = inQuote ? openQuoteIndex : clampedCursor - partialVal.length;
    const endQuotePos =
      inQuote && input[replaceEnd] === inQuote ? replaceEnd + 1 : replaceEnd;
    const candidates = getValueSuggestionsForField(field.toLowerCase(), ctx);
    return {
      replaceStart,
      replaceEnd: endQuotePos,
      items: filterSuggestions(candidates, partialVal),
    };
  }

  // Value after IS / IS NOT
  const isOpMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:IS\s+NOT|IS)\s+([^\s]*)$/i.exec(trimmedClause);
  if (isOpMatch) {
    const partialVal = isOpMatch[2];
    const replaceStart = clampedCursor - partialVal.length;
    const items = filterSuggestions(
      [
        { label: 'EMPTY', insertText: 'EMPTY ', kind: 'value', detail: 'No value set' },
        { label: 'NULL', insertText: 'NULL ', kind: 'value', detail: 'Alias for EMPTY' },
      ],
      partialVal
    );
    return { replaceStart, replaceEnd, items };
  }

  // Value after binary operator (when expecting RHS value)
  const binValMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(>=|<=|>|<|!=|!~|=|~)\s*(.*)$/.exec(trimmedClause);
  if (binValMatch) {
    const [, field, , rawRhs] = binValMatch;
    // Check if value is already completed and trailing space is typed -> suggest AND / OR / ORDER BY
    if (!inQuote && /\s$/.test(rawRhs) && rawRhs.trim().length > 0) {
      return {
        replaceStart: clampedCursor,
        replaceEnd: clampedCursor,
        items: [
          { label: 'AND', insertText: 'AND ', kind: 'keyword', detail: 'Combine filter' },
          { label: 'OR', insertText: 'OR ', kind: 'keyword', detail: 'Alternative filter' },
          { label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword', detail: 'Sort results' },
        ],
      };
    }

    // Completed RHS followed by space and partial keyword like `status = Done AN`
    const completedPlusKw = /^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s]+)\s+([a-zA-Z]*)$/.exec(
      rawRhs.trimStart()
    );
    if (!inQuote && completedPlusKw) {
      const partialKw = completedPlusKw[2];
      const replaceStart = clampedCursor - partialKw.length;
      const items = filterSuggestions(
        [
          { label: 'AND', insertText: 'AND ', kind: 'keyword', detail: 'Combine filter' },
          { label: 'OR', insertText: 'OR ', kind: 'keyword', detail: 'Alternative filter' },
          { label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword', detail: 'Sort results' },
        ],
        partialKw
      );
      return { replaceStart, replaceEnd, items };
    }

    const partialVal = rawRhs.trimStart();
    const replaceStart = inQuote ? openQuoteIndex : clampedCursor - partialVal.length;
    const endQuotePos =
      inQuote && input[replaceEnd] === inQuote ? replaceEnd + 1 : replaceEnd;
    const candidates = getValueSuggestionsForField(field.toLowerCase(), ctx);
    return {
      replaceStart,
      replaceEnd: endQuotePos,
      items: filterSuggestions(candidates, partialVal),
    };
  }

  // Check `IS [NOT] EMPTY` completed -> suggest AND / OR / ORDER BY
  const isCompletedMatch =
    /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:IS\s+NOT|IS)\s+(?:EMPTY|NULL)\s+([a-zA-Z]*)$/i.exec(
      trimmedClause
    );
  if (isCompletedMatch) {
    const partialKw = isCompletedMatch[2];
    const replaceStart = clampedCursor - partialKw.length;
    const items = filterSuggestions(
      [
        { label: 'AND', insertText: 'AND ', kind: 'keyword', detail: 'Combine filter' },
        { label: 'OR', insertText: 'OR ', kind: 'keyword', detail: 'Alternative filter' },
        { label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword', detail: 'Sort results' },
      ],
      partialKw
    );
    return { replaceStart, replaceEnd, items };
  }

  // Field + space (+ partial operator)
  const opPrefixMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+(.*)$/.exec(trimmedClause);
  if (opPrefixMatch) {
    const [, field, partialOp] = opPrefixMatch;
    const isKnownField = JQL_FIELDS.some((f) => f.field.toLowerCase() === field.toLowerCase());
    if (isKnownField) {
      const replaceStart = clampedCursor - partialOp.length;
      const ops = getOperatorsForField(field.toLowerCase());
      return {
        replaceStart,
        replaceEnd,
        items: filterSuggestions(ops, partialOp),
      };
    }
  }

  // Otherwise suggest JQL fields (+ ORDER BY when at clause start)
  const partialField = trimmedClause;
  const replaceStart = clampedCursor - partialField.length;
  const fieldItems: JqlSuggestionItem[] = [
    ...JQL_FIELDS.map((f) => ({
      label: f.field,
      insertText: `${f.field} `,
      kind: 'field' as const,
      detail: f.detail,
    })),
    { label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword', detail: 'Sort results' },
  ];
  return {
    replaceStart,
    replaceEnd,
    items: filterSuggestions(fieldItems, partialField),
  };
}
