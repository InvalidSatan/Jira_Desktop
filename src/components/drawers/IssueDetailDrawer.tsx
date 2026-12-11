import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Edit3,
  ExternalLink,
  GitBranch,
  History,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  Paperclip,
  Pause,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Square,
  Tag,
  Trash2,
  UserPlus,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { STATUS_CATALOG } from '../../data/demoData';
import { dataService } from '../../services/dataService';
import type {
  IssueDetailField,
  IssueStatus,
  IssueTransitionOption,
  PriorityName,
  UserRef,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import {
  formatDuration,
  formatRelativeTime,
  parseDurationToSeconds,
} from '../../utils/formatters';
import { AdfRenderer } from '../common/AdfRenderer';
import {
  AssetStatusBadge,
  IssueTypeIcon,
  PriorityBadge,
  SlaCountdownBadge,
  StatusBadge,
  UserAvatar,
} from '../common/Badges';

const DEMO_STATUS_OPTIONS: IssueStatus[] = Object.values(STATUS_CATALOG);
const PRIORITIES: PriorityName[] = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getInitialSelectedIds(field: IssueDetailField): string[] {
  if (Array.isArray(field.rawValue)) {
    return field.rawValue
      .map((item: any) =>
        typeof item === 'string'
          ? item
          : String(item?.id ?? item?.accountId ?? item?.name ?? item?.value ?? '')
      )
      .filter(Boolean);
  }
  return field.displayValue
    ? field.displayValue
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

function getInitialSelectId(field: IssueDetailField): string {
  const rv = field.rawValue as any;
  if (rv && typeof rv === 'object' && !Array.isArray(rv)) {
    return String(rv.id ?? rv.accountId ?? rv.value ?? rv.name ?? '');
  }
  if (typeof rv === 'string' || typeof rv === 'number') return String(rv);
  return field.displayValue ?? '';
}

interface DynamicIssueFieldRowProps {
  field: IssueDetailField;
  users: UserRef[];
  onSave: (
    field: IssueDetailField,
    nextValue: unknown,
    displayValue: string
  ) => Promise<boolean>;
}

const DynamicIssueFieldRow: React.FC<DynamicIssueFieldRowProps> = ({
  field,
  users,
  onSave,
}) => {
  const [editing, setEditing] = useState(false);
  const [textDraft, setTextDraft] = useState(field.displayValue);
  const [multiDraft, setMultiDraft] = useState<string[]>(() => getInitialSelectedIds(field));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEditing(false);
    setTextDraft(field.displayValue);
    setMultiDraft(getInitialSelectedIds(field));
  }, [field.key, field.displayValue]);

  const commitSave = async (nextVal: unknown, nextDisplay: string) => {
    setSaving(true);
    try {
      const ok = await onSave(field, nextVal, nextDisplay);
      if (ok) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (field.kind === 'select' && field.editable && field.allowedValues?.length) {
    const selectedId = getInitialSelectId(field);
    return (
      <div>
        <label className="block text-[11px] text-txt-muted mb-1">
          {field.name}
          {field.required && <span className="ml-0.5 text-rose-400">*</span>}
        </label>
        <select
          value={selectedId}
          disabled={saving}
          onChange={(e) => {
            const val = e.target.value;
            const opt = field.allowedValues?.find((o) => o.id === val || o.value === val);
            void commitSave(val || null, opt?.label ?? val);
          }}
          className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none disabled:opacity-50"
        >
          {!field.required && <option value="">Unset</option>}
          {selectedId &&
            !field.allowedValues.some(
              (o) => o.id === selectedId || o.value === selectedId
            ) && <option value={selectedId}>{field.displayValue || selectedId}</option>}
          {field.allowedValues.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (field.kind === 'user' && field.editable) {
    const userOpts = field.allowedValues?.length
      ? field.allowedValues
      : users.map((u) => ({ id: u.accountId, label: u.displayName }));
    const selectedId = getInitialSelectId(field);
    return (
      <div>
        <label className="block text-[11px] text-txt-muted mb-1">
          {field.name}
          {field.required && <span className="ml-0.5 text-rose-400">*</span>}
        </label>
        <select
          value={selectedId}
          disabled={saving}
          onChange={(e) => {
            const val = e.target.value;
            const opt = userOpts.find((o) => o.id === val);
            void commitSave(val || null, opt?.label ?? '');
          }}
          className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none disabled:opacity-50"
        >
          <option value="">Unassigned</option>
          {userOpts.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (!field.editable || field.kind === 'readonly') {
    return (
      <div>
        <div className="text-[11px] text-txt-muted mb-0.5">{field.name}</div>
        <div className="text-xs text-txt-primary break-words">
          {field.displayValue || <span className="italic text-txt-muted">Unset</span>}
        </div>
      </div>
    );
  }

  const multiOptions =
    field.kind === 'users'
      ? users.map((u) => ({ id: u.accountId, label: u.displayName }))
      : field.allowedValues ?? [];

  if (
    (field.kind === 'multiselect' || field.kind === 'components' || field.kind === 'users') &&
    multiOptions.length > 0
  ) {
    return (
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-[11px] text-txt-muted">
            {field.name}
            {field.required && <span className="ml-0.5 text-rose-400">*</span>}
          </label>
          <button
            type="button"
            onClick={() => {
              setMultiDraft(getInitialSelectedIds(field));
              setEditing((prev) => !prev);
            }}
            className="text-[10px] font-medium text-accent hover:underline"
          >
            {editing ? 'Cancel' : 'Edit'}
          </button>
        </div>

        {editing ? (
          <div className="rounded-lg border border-accent/40 bg-canvas p-2 space-y-1.5">
            <div className="max-h-32 overflow-y-auto space-y-1">
              {multiOptions.map((opt) => {
                const checked = multiDraft.includes(opt.id) || multiDraft.includes(opt.label);
                return (
                  <label
                    key={opt.id}
                    className="flex items-center gap-1.5 text-[11px] text-txt-primary cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setMultiDraft((prev) =>
                          checked
                            ? prev.filter((x) => x !== opt.id && x !== opt.label)
                            : [...prev, opt.id]
                        )
                      }
                      className="rounded border-subtle accent-[var(--accent)]"
                    />
                    <span className="truncate">{opt.label}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-1 pt-1 border-t border-subtle">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const labels = multiDraft.map(
                    (id) => multiOptions.find((o) => o.id === id || o.label === id)?.label ?? id
                  );
                  void commitSave(multiDraft, labels.join(', '));
                }}
                className="rounded bg-accent px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="w-full rounded-lg border border-subtle bg-canvas/50 px-2.5 py-1.5 text-left text-xs text-txt-primary hover:border-strong transition-colors"
          >
            {field.displayValue || <span className="italic text-txt-muted">Add value...</span>}
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <label className="block text-[11px] text-txt-muted mb-1">
        {field.name}
        {field.required && <span className="ml-0.5 text-rose-400">*</span>}
      </label>
      {editing ? (
        <div className="space-y-1.5">
          {field.kind === 'textarea' ? (
            <textarea
              rows={2}
              autoFocus
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
            />
          ) : (
            <input
              type={
                field.kind === 'number'
                  ? 'number'
                  : field.kind === 'date'
                  ? 'date'
                  : field.kind === 'datetime'
                  ? 'datetime-local'
                  : field.kind === 'url'
                  ? 'url'
                  : 'text'
              }
              autoFocus
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commitSave(textDraft, textDraft.trim());
                }
                if (e.key === 'Escape') setEditing(false);
              }}
              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
            />
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => void commitSave(textDraft, textDraft.trim())}
              className="rounded bg-accent px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTextDraft(field.displayValue);
                setEditing(false);
              }}
              className="rounded border border-subtle px-2 py-1 text-[10px] text-txt-secondary hover:text-txt-primary"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setTextDraft(field.displayValue);
            setEditing(true);
          }}
          className="group/fld flex w-full items-center justify-between gap-2 rounded-lg border border-subtle bg-canvas/50 px-2.5 py-1.5 text-left text-xs text-txt-primary hover:border-strong transition-colors"
        >
          <span className={`truncate ${field.displayValue ? '' : 'italic text-txt-muted'}`}>
            {field.displayValue || 'Add value...'}
          </span>
          <Edit3 className="h-3 w-3 shrink-0 text-txt-muted opacity-0 group-hover/fld:opacity-100" />
        </button>
      )}
    </div>
  );
};

interface IssueDetailDrawerProps {
  embedded?: boolean;
}

// Preserves unsaved comment drafts and internal/public toggle across tab switches.
const commentDraftCache = new Map<string, { text: string; isInternal: boolean }>();

export const IssueDetailDrawer: React.FC<IssueDetailDrawerProps> = ({
  embedded = false,
}) => {
  const {
    selectedIssueKey,
    issueDetailLoading,
    issueFullHydrating,
    issueDetailError,
    issueAssignableUsersByKey,
    openIssue,
    openCreateIssueModal,
    loadEpicChildrenLive,
    loadIssueFull,
    issues,
    projects,
    users,
    currentUser,
    sprints,
    assetObjects,
    workspaceMode,
    connection,
    activeTimer,
    transitionIssueStatus,
    updateIssue,
    updateIssueCustomField,
    addComment,
    addWorklog,
    toggleSubtask,
    addSubtask,
    answerApproval,
    linkAssetToIssue,
    unlinkAssetFromIssue,
    openAssetTab,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopAndLogTimer,
    pushToast,
  } = useAppStore();

  const issue = issues.find((i) => i.key === selectedIssueKey);

  const [wide, setWide] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState('');
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [activityTab, setActivityTab] = useState<'comments' | 'worklogs' | 'history'>('comments');
  const [commentDraft, setCommentDraft] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [worklogDuration, setWorklogDuration] = useState('30m');
  const [worklogComment, setWorklogComment] = useState('');
  const [newSubtask, setNewSubtask] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [showEmptyFields, setShowEmptyFields] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [liveTransitions, setLiveTransitions] = useState<IssueTransitionOption[]>([]);

  const issueProject = projects.find((p) => p.key === issue?.projectKey);
  const isJsmIssue = Boolean(
    issue &&
      (issue.serviceDeskId ||
        issue.requestType ||
        issueProject?.projectTypeKey === 'service_desk')
  );

  useEffect(() => {
    if (!issue) return;
    setSummaryDraft(issue.summary);
    setDescDraft(issue.descriptionText);
    setEditingSummary(false);
    setEditingDesc(false);
    const defaultInternal = Boolean(
      issue.serviceDeskId ||
        issue.requestType ||
        projects.find((p) => p.key === issue.projectKey)?.projectTypeKey === 'service_desk'
    );
    const cachedDraft = commentDraftCache.get(issue.key);
    setCommentDraft(cachedDraft?.text ?? '');
    setIsInternalNote(cachedDraft ? cachedDraft.isInternal : defaultInternal);
    setShowEmptyFields(false);
    setAssetPickerOpen(false);
    setLiveTransitions([]);

    if (workspaceMode === 'live') {
      void dataService.getTransitions(issue.key).then(setLiveTransitions);
      void loadIssueFull(issue.key);
      if (issue.issueType === 'Epic') {
        void loadEpicChildrenLive(issue.key);
      }
    }
  }, [issue?.key, issue?.issueType, workspaceMode, loadEpicChildrenLive, loadIssueFull]);

  const assignablePool = useMemo(() => {
    const map = new Map<string, UserRef>();
    if (issue?.key) {
      for (const u of issueAssignableUsersByKey[issue.key] ?? []) {
        map.set(u.accountId, u);
      }
    }
    for (const u of users) map.set(u.accountId, u);
    if (currentUser?.accountId) map.set(currentUser.accountId, currentUser);
    if (issue?.assignee?.accountId) map.set(issue.assignee.accountId, issue.assignee);
    if (issue?.reporter?.accountId) map.set(issue.reporter.accountId, issue.reporter);
    return Array.from(map.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [issue?.key, issue?.assignee, issue?.reporter, issueAssignableUsersByKey, users, currentUser]);

  if (!issue) {
    if (!selectedIssueKey) return null;
    if (issueDetailLoading) {
      const loadingPanel = (
        <div
          className={
            embedded
              ? 'flex h-full w-full flex-col bg-sidebar overflow-hidden'
              : 'flex h-full w-[540px] max-w-[94vw] flex-col border-l border-strong bg-sidebar shadow-2xl'
          }
          onClick={embedded ? undefined : (e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-subtle bg-surface px-5 py-3">
            <span className="font-mono text-xs font-semibold text-accent">{selectedIssueKey}</span>
            <button
              type="button"
              onClick={() => openIssue(null)}
              title={embedded ? 'Close tab (Ctrl+W)' : 'Close (Esc)'}
              className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-secondary hover:text-txt-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-accent" />
            <div className="text-sm font-medium text-txt-primary">
              Loading {selectedIssueKey} from Jira Cloud...
            </div>
            <div className="text-xs text-txt-muted">Fetching full Epic & issue details</div>
          </div>
        </div>
      );
      if (embedded) return loadingPanel;
      return (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[2px]"
          onClick={() => openIssue(null)}
        >
          {loadingPanel}
        </div>
      );
    }

    if (issueDetailError) {
      const errorPanel = (
        <div
          className={
            embedded
              ? 'flex h-full w-full flex-col bg-sidebar overflow-hidden'
              : 'flex h-full w-[540px] max-w-[94vw] flex-col border-l border-strong bg-sidebar shadow-2xl'
          }
          onClick={embedded ? undefined : (e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-subtle bg-surface px-5 py-3">
            <span className="font-mono text-xs font-semibold text-accent">{selectedIssueKey}</span>
            <button
              type="button"
              onClick={() => openIssue(null)}
              title={embedded ? 'Close tab (Ctrl+W)' : 'Close (Esc)'}
              className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-secondary hover:text-txt-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <AlertCircle className="h-6 w-6 text-rose-400" />
            <div className="text-sm font-semibold text-txt-primary">
              Unable to load {selectedIssueKey}
            </div>
            <p className="max-w-sm text-xs text-txt-muted">{issueDetailError}</p>
            <button
              type="button"
              onClick={() => openIssue(null)}
              className="mt-2 rounded-lg border border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-txt-primary hover:bg-hover"
            >
              Close
            </button>
          </div>
        </div>
      );
      if (embedded) return errorPanel;
      return (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[2px]"
          onClick={() => openIssue(null)}
        >
          {errorPanel}
        </div>
      );
    }
    return null;
  }

  const linkedAssets = assetObjects.filter((a) => issue.linkedAssetIds.includes(a.id));
  const availableAssetsToLink = assetObjects.filter((a) => !issue.linkedAssetIds.includes(a.id));
  const epics = issues.filter((i) => i.issueType === 'Epic' && i.key !== issue.key);
  const parentEpic = issue.epicKey ? issues.find((i) => i.key === issue.epicKey) : undefined;
  const childIssues =
    issue.issueType === 'Epic' ? issues.filter((i) => i.epicKey === issue.key) : [];
  const childDoneCount = childIssues.filter((c) => c.status.category === 'done').length;
  const childProgressPct =
    childIssues.length > 0 ? Math.round((childDoneCount / childIssues.length) * 100) : 0;
  const totalLoggedSeconds = issue.worklogs.reduce((sum, w) => sum + w.timeSpentSeconds, 0);
  const isTimerOnThis = activeTimer?.issueKey === issue.key;

  const handleCopyKey = () => {
    void navigator.clipboard?.writeText(issue.key);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1400);
  };

  const handleSaveSummary = () => {
    setEditingSummary(false);
    if (summaryDraft.trim() && summaryDraft.trim() !== issue.summary) {
      void updateIssue(issue.key, { summary: summaryDraft.trim() });
    }
  };

  const handleSaveDescription = () => {
    setEditingDesc(false);
    if (descDraft !== issue.descriptionText) {
      void updateIssue(issue.key, { descriptionText: descDraft });
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentDraft.trim()) return;
    const text = commentDraft;
    setCommentDraft('');
    commentDraftCache.delete(issue.key);
    const internalArg = isJsmIssue ? isInternalNote : isInternalNote ? true : undefined;
    await addComment(issue.key, text, internalArg);
  };

  const handleLogWork = async (e: React.FormEvent) => {
    e.preventDefault();
    const secs = parseDurationToSeconds(worklogDuration);
    if (!secs || secs <= 0) {
      pushToast({
        type: 'warning',
        title: 'Invalid duration format',
        description: 'Use Jira notation such as 1h 30m, 45m, or 2d.',
      });
      return;
    }
    const msg = worklogComment;
    setWorklogComment('');
    await addWorklog(issue.key, secs, msg);
  };

  const handleAddLabel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLabel.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleaned) return;
    if (!issue.labels.includes(cleaned)) {
      void updateIssue(issue.key, { labels: [...issue.labels, cleaned] });
    }
    setNewLabel('');
  };

  const panel = (
    <div
      className={
        embedded
          ? 'flex h-full w-full flex-col bg-sidebar overflow-hidden'
          : `flex h-full flex-col border-l border-strong bg-sidebar shadow-2xl animate-slide-in-right transition-all duration-200 ${
              wide ? 'w-[1060px] max-w-[96vw]' : 'w-[820px] max-w-[94vw]'
            }`
      }
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
        {/* Top Drawer Toolbar */}
        <div className="flex items-center justify-between border-b border-subtle bg-surface px-5 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {issue.epicKey && issue.issueType !== 'Epic' && (
              <>
                <button
                  type="button"
                  onClick={() => openIssue(issue.epicKey!)}
                  title={
                    parentEpic
                      ? `${parentEpic.key}: ${parentEpic.summary}`
                      : `Open Epic ${issue.epicKey}`
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-violet-500/35 bg-violet-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-300 hover:bg-violet-500/25 transition-colors shrink-0"
                >
                  <Zap className="h-3 w-3 text-violet-400" />
                  <span>{issue.epicKey}</span>
                </button>
                <span className="text-xs text-txt-muted shrink-0">/</span>
              </>
            )}
            <IssueTypeIcon type={issue.issueType} className="h-4 w-4 shrink-0" />
            <button
              type="button"
              onClick={handleCopyKey}
              className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-elevated px-2 py-0.5 font-mono text-xs font-semibold text-accent hover:border-accent/50 transition-colors"
              title="Copy issue key"
            >
              <span>{issue.key}</span>
              {copiedKey ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3 text-txt-muted" />}
            </button>

            <span className="text-xs text-txt-muted">·</span>

            {/* Status Transition Dropdown */}
            <select
              value={issue.status.name}
              onChange={(e) => {
                if (workspaceMode === 'live' && liveTransitions.length > 0) {
                  const opt = liveTransitions.find((t) => t.toStatus.name === e.target.value);
                  if (opt) void transitionIssueStatus(issue.key, opt.toStatus, opt.id);
                } else {
                  const found = DEMO_STATUS_OPTIONS.find((s) => s.name === e.target.value);
                  if (found) void transitionIssueStatus(issue.key, found);
                }
              }}
              className="rounded-md border border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-txt-primary focus:border-accent focus:outline-none"
            >
              {workspaceMode === 'live' && liveTransitions.length > 0 ? (
                <>
                  <option value={issue.status.name}>{issue.status.name}</option>
                  {liveTransitions.map((t) => (
                    <option key={t.id} value={t.toStatus.name}>
                      → {t.toStatus.name} ({t.name})
                    </option>
                  ))}
                </>
              ) : (
                DEMO_STATUS_OPTIONS.map((st) => (
                  <option key={st.id} value={st.name}>
                    {st.name}
                  </option>
                ))
              )}
            </select>

            <StatusBadge status={issue.status} compact />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isTimerOnThis ? (
              <div className="flex items-center gap-1 rounded-md border border-accent/40 bg-accent-subtle px-2 py-1 text-xs">
                <button
                  type="button"
                  onClick={activeTimer.running ? pauseTimer : resumeTimer}
                  className="inline-flex items-center gap-1 text-accent font-medium"
                >
                  {activeTimer.running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {activeTimer.running ? 'Pause' : 'Resume'}
                </button>
                <button
                  type="button"
                  onClick={() => void stopAndLogTimer()}
                  className="ml-1 inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  Stop & Log
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => startTimer(issue.key)}
                className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-txt-secondary hover:border-strong hover:text-txt-primary transition-colors"
              >
                <Play className="h-3 w-3 text-accent" />
                Start Timer
              </button>
            )}

            {workspaceMode === 'live' && connection?.siteUrl && (
              <button
                type="button"
                onClick={() => void dataService.openExternal(`${connection.siteUrl}/browse/${issue.key}`)}
                title="Open in Jira Browser"
                className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-secondary hover:text-txt-primary"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}

            {!embedded && (
              <button
                type="button"
                onClick={() => setWide((w) => !w)}
                title={wide ? 'Standard width' : 'Expand drawer'}
                className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-secondary hover:text-txt-primary"
              >
                {wide ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => openIssue(null)}
              title={embedded ? 'Close tab (Ctrl+W)' : 'Close (Esc)'}
              className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-secondary hover:text-txt-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Body Split */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Main Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Summary */}
            <div>
              {editingSummary ? (
                <div className="space-y-2">
                  <input
                    autoFocus
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveSummary();
                      if (e.key === 'Escape') setEditingSummary(false);
                    }}
                    className="w-full rounded-lg border border-accent bg-surface px-3 py-2 text-lg font-semibold text-txt-primary focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleSaveSummary}
                      className="rounded-md bg-accent px-3 py-1 text-xs font-medium text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSummary(false)}
                      className="rounded-md border border-subtle px-3 py-1 text-xs text-txt-secondary"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <h1
                  onClick={() => setEditingSummary(true)}
                  className="group flex items-start gap-2 text-lg font-semibold leading-snug text-txt-primary cursor-pointer rounded-lg p-1 -m-1 hover:bg-hover/60 transition-colors"
                  title="Click to edit summary"
                >
                  <span className="flex-1">{issue.summary}</span>
                  <Edit3 className="h-3.5 w-3.5 mt-1.5 opacity-0 group-hover:opacity-100 text-txt-muted shrink-0" />
                </h1>
              )}
            </div>

            {/* JSM Approvals Banner */}
            {issue.approvals && issue.approvals.length > 0 && (
              <div className="space-y-2">
                {issue.approvals.map((app) => (
                  <div
                    key={app.id}
                    className={`rounded-xl border p-3.5 ${
                      app.finalDecision === 'pending'
                        ? 'border-amber-500/35 bg-amber-500/10'
                        : app.finalDecision === 'approved'
                        ? 'border-emerald-500/30 bg-emerald-500/10'
                        : 'border-rose-500/30 bg-rose-500/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
                        <div>
                          <div className="text-xs font-semibold text-txt-primary">{app.name}</div>
                          <div className="text-[11px] text-txt-secondary">
                            Status:{' '}
                            <span className="font-semibold uppercase">{app.finalDecision}</span>
                          </div>
                        </div>
                      </div>
                      {app.finalDecision === 'pending' && app.canAnswerApproval && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void answerApproval(issue.key, app.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void answerApproval(issue.key, app.id, 'decline')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 transition-colors"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Decline
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* JSM SLAs */}
            {issue.slas && issue.slas.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {issue.slas.map((sla) => (
                  <div
                    key={sla.id}
                    className="flex items-center justify-between rounded-xl border border-subtle bg-surface px-3.5 py-2.5"
                  >
                    <div className="text-xs font-medium text-txt-secondary">{sla.name}</div>
                    <SlaCountdownBadge sla={sla} />
                  </div>
                ))}
              </div>
            )}

            {/* Description */}
            <div className="rounded-xl border border-subtle bg-surface p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                  Description
                </h3>
                {!editingDesc && (
                  <button
                    type="button"
                    onClick={() => setEditingDesc(true)}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-txt-secondary hover:bg-hover hover:text-txt-primary"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                )}
              </div>

              {editingDesc ? (
                <div className="space-y-2.5">
                  <textarea
                    rows={7}
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    className="w-full rounded-lg border border-accent bg-canvas p-3 font-mono text-xs text-txt-primary focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingDesc(false)}
                      className="rounded-lg border border-subtle px-3 py-1.5 text-xs text-txt-secondary hover:bg-hover"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveDescription}
                      className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                    >
                      Save Description
                    </button>
                  </div>
                </div>
              ) : (
                <AdfRenderer adf={issue.descriptionAdf} fallbackText={issue.descriptionText} />
              )}
            </div>

            {/* Linked CMDB Assets */}
            <div className="rounded-xl border border-subtle bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Database className="h-3.5 w-3.5 text-amber-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                    Linked CMDB Assets ({linkedAssets.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAssetPickerOpen((o) => !o)}
                  className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-secondary hover:text-txt-primary"
                >
                  <Plus className="h-3 w-3" />
                  Link Asset
                </button>
              </div>

              {assetPickerOpen && (
                <div className="rounded-lg border border-strong bg-canvas p-2 max-h-40 overflow-y-auto space-y-1">
                  {availableAssetsToLink.length === 0 ? (
                    <div className="py-2 text-center text-xs text-txt-muted">
                      All assets are already linked.
                    </div>
                  ) : (
                    availableAssetsToLink.map((asset) => (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          linkAssetToIssue(issue.key, asset.id);
                          setAssetPickerOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs hover:bg-hover"
                      >
                        <span>
                          <span className="font-mono text-accent mr-2">{asset.objectKey}</span>
                          <span className="text-txt-primary font-medium">{asset.label}</span>
                        </span>
                        <AssetStatusBadge status={asset.status} />
                      </button>
                    ))
                  )}
                </div>
              )}

              {linkedAssets.length === 0 ? (
                <p className="text-xs text-txt-muted">No CMDB configuration items linked to this issue.</p>
              ) : (
                <div className={`grid gap-2 ${embedded || wide ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                  {linkedAssets.map((asset) => (
                    <div
                      key={asset.id}
                      className="group flex items-center justify-between gap-3 rounded-lg border border-subtle bg-elevated px-3 py-2 hover:border-accent/40 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openAssetTab(asset.id)}
                        title="Open asset in a tab alongside this ticket"
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-accent whitespace-nowrap shrink-0">
                            {asset.objectKey}
                          </span>
                          <span className="truncate text-xs font-medium text-txt-primary group-hover:text-accent">
                            {asset.label}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-txt-muted">{asset.objectTypeName}</div>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <AssetStatusBadge status={asset.status} />
                        <button
                          type="button"
                          onClick={() => unlinkAssetFromIssue(issue.key, asset.id)}
                          title="Unlink asset"
                          className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Epic Child Issues */}
            {issue.issueType === 'Epic' && (
              <div className="rounded-xl border border-violet-500/25 bg-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                      Child Issues in Epic ({childDoneCount}/{childIssues.length})
                    </h3>
                    <span className="rounded-full border border-violet-500/30 bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-200 tabular-nums">
                      {childProgressPct}%
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openCreateIssueModal({
                        projectKey: issue.projectKey,
                        epicKey: issue.key,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-txt-primary hover:border-violet-500/40 hover:text-violet-200"
                  >
                    <Plus className="h-3 w-3" />
                    Add Child Issue
                  </button>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                  <div
                    style={{ width: `${childProgressPct}%` }}
                    className={`h-full transition-all duration-300 ${
                      childProgressPct === 100 ? 'bg-emerald-500' : 'bg-violet-500'
                    }`}
                  />
                </div>

                {childIssues.length === 0 ? (
                  <p className="text-xs text-txt-muted">
                    No child issues linked to this Epic yet. Use &ldquo;Add Child Issue&rdquo; to
                    create one.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {childIssues.map((child) => (
                      <button
                        key={child.key}
                        type="button"
                        onClick={() => openIssue(child.key)}
                        className="group flex w-full items-center justify-between gap-3 rounded-lg border border-subtle bg-canvas/60 px-3 py-2 text-left hover:border-violet-500/40 hover:bg-hover/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <IssueTypeIcon type={child.issueType} className="h-3.5 w-3.5 shrink-0" />
                          <span className="font-mono text-[11px] font-semibold text-accent shrink-0">
                            {child.key}
                          </span>
                          <span className="truncate text-xs font-medium text-txt-primary group-hover:text-accent">
                            {child.summary}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge status={child.status} compact />
                          <PriorityBadge priority={child.priority} showLabel={false} />
                          <UserAvatar user={child.assignee} size="xs" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Attachments */}
            {issue.attachments && issue.attachments.length > 0 && (
              <div className="rounded-xl border border-subtle bg-surface p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Paperclip className="h-3.5 w-3.5 text-sky-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                    Attachments ({issue.attachments.length})
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {issue.attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-canvas/50 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-txt-primary">
                          {att.filename}
                        </div>
                        <div className="text-[10px] text-txt-muted">
                          {formatFileSize(att.size)}
                          {att.authorName ? ` · ${att.authorName}` : ''}
                        </div>
                      </div>
                      {att.contentUrl && (
                        <button
                          type="button"
                          onClick={() => void dataService.openExternal(att.contentUrl!)}
                          title="Open attachment"
                          className="rounded p-1 text-txt-muted hover:bg-hover hover:text-accent shrink-0"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Subtasks */}
            <div className="rounded-xl border border-subtle bg-surface p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                  Subtasks ({issue.subtasks.filter((s) => s.status.category === 'done').length}/
                  {issue.subtasks.length})
                </h3>
              </div>

              {issue.subtasks.length > 0 && (
                <div className="space-y-1.5">
                  {issue.subtasks.map((sub) => {
                    const isDone = sub.status.category === 'done';
                    return (
                      <div
                        key={sub.id}
                        className="flex items-center justify-between rounded-lg border border-subtle bg-canvas/50 px-3 py-1.5"
                      >
                        <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={isDone}
                            onChange={() => toggleSubtask(issue.key, sub.id)}
                            className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                          />
                          <span className="font-mono text-[11px] text-txt-muted shrink-0">
                            {sub.key}
                          </span>
                          <span
                            className={`truncate text-xs ${
                              isDone ? 'line-through text-txt-muted' : 'text-txt-primary'
                            }`}
                          >
                            {sub.summary}
                          </span>
                        </label>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge status={sub.status} compact />
                          {sub.assignee && <UserAvatar user={sub.assignee} size="xs" />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addSubtask(issue.key, newSubtask);
                  setNewSubtask('');
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  value={newSubtask}
                  onChange={(e) => setNewSubtask(e.target.value)}
                  placeholder="Add a subtask..."
                  className="flex-1 rounded-lg border border-subtle bg-canvas px-3 py-1.5 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newSubtask.trim()}
                  className="rounded-lg border border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-txt-primary hover:bg-hover disabled:opacity-40"
                >
                  Add
                </button>
              </form>
            </div>

            {/* Linked Issues */}
            {issue.issueLinks.length > 0 && (
              <div className="rounded-xl border border-subtle bg-surface p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                    Linked Issues
                  </h3>
                </div>
                <div className="space-y-1.5">
                  {issue.issueLinks.map((lnk) => (
                    <button
                      key={lnk.id}
                      type="button"
                      onClick={() => openIssue(lnk.issueKey)}
                      className="flex w-full items-center justify-between rounded-lg border border-subtle bg-canvas/50 px-3 py-2 text-left hover:border-accent/40 hover:bg-hover transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] uppercase text-txt-muted">
                          {lnk.type}
                        </span>
                        <span className="font-mono text-xs font-semibold text-accent shrink-0">
                          {lnk.issueKey}
                        </span>
                        <span className="truncate text-xs text-txt-primary">{lnk.summary}</span>
                      </div>
                      <StatusBadge status={lnk.status} compact />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Activity Tabs: Comments / Worklogs / History */}
            <div className="rounded-xl border border-subtle bg-surface p-4 space-y-4">
              <div className="flex items-center gap-1 border-b border-subtle pb-2">
                <button
                  type="button"
                  onClick={() => setActivityTab('comments')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    activityTab === 'comments'
                      ? 'bg-accent-subtle text-accent'
                      : 'text-txt-secondary hover:bg-hover'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Comments ({issue.comments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivityTab('worklogs')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    activityTab === 'worklogs'
                      ? 'bg-accent-subtle text-accent'
                      : 'text-txt-secondary hover:bg-hover'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  Worklogs ({issue.worklogs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivityTab('history')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    activityTab === 'history'
                      ? 'bg-accent-subtle text-accent'
                      : 'text-txt-secondary hover:bg-hover'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  History ({issue.history.length})
                </button>
              </div>

              {activityTab === 'comments' && (
                <div className="space-y-4">
                  <form onSubmit={(e) => void handlePostComment(e)} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsInternalNote(true);
                            commentDraftCache.set(issue.key, {
                              text: commentDraft,
                              isInternal: true,
                            });
                          }}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                            isInternalNote
                              ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                              : 'border-subtle bg-canvas text-txt-muted hover:text-txt-primary'
                          }`}
                        >
                          <Lock className="h-3 w-3" />
                          Internal Note
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsInternalNote(false);
                            commentDraftCache.set(issue.key, {
                              text: commentDraft,
                              isInternal: false,
                            });
                          }}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                            !isInternalNote
                              ? 'border-accent/45 bg-accent-subtle text-accent'
                              : 'border-subtle bg-canvas text-txt-muted hover:text-txt-primary'
                          }`}
                        >
                          <MessageSquare className="h-3 w-3" />
                          {isJsmIssue ? 'Reply to Customer' : 'Public Comment'}
                        </button>
                      </div>
                      <span className="text-[10px] text-txt-muted">
                        {isInternalNote
                          ? 'Visible to internal team only'
                          : isJsmIssue
                          ? 'Visible to customer on portal'
                          : 'Visible on issue'}
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={commentDraft}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCommentDraft(val);
                        commentDraftCache.set(issue.key, {
                          text: val,
                          isInternal: isInternalNote,
                        });
                      }}
                      placeholder={
                        isInternalNote
                          ? 'Add an internal note (visible to team only, hidden from customer)...'
                          : isJsmIssue
                          ? 'Write a public reply to the customer...'
                          : 'Write a comment or update...'
                      }
                      className={`w-full rounded-lg border px-3 py-2 text-xs text-txt-primary placeholder:text-txt-muted focus:outline-none ${
                        isInternalNote
                          ? 'border-amber-500/35 bg-amber-500/5 focus:border-amber-400'
                          : 'border-subtle bg-canvas focus:border-accent'
                      }`}
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={!commentDraft.trim()}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 transition-colors ${
                          isInternalNote
                            ? 'bg-amber-600 hover:bg-amber-500'
                            : 'bg-accent hover:bg-accent-hover'
                        }`}
                      >
                        <Send className="h-3 w-3" />
                        {isInternalNote
                          ? 'Post Internal Note'
                          : isJsmIssue
                          ? 'Reply to Customer'
                          : 'Post Comment'}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-3">
                    {issue.comments.length === 0 ? (
                      <p className="text-xs text-txt-muted">No comments yet.</p>
                    ) : (
                      issue.comments.map((c) => (
                        <div
                          key={c.id}
                          className={`rounded-xl border p-3 ${
                            c.isInternal
                              ? 'border-amber-500/30 bg-amber-500/5'
                              : 'border-subtle bg-canvas/60'
                          }`}
                        >
                          <div className="mb-1.5 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <UserAvatar user={c.author} size="xs" showName />
                              {c.isInternal && (
                                <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                                  <Lock className="h-2.5 w-2.5" />
                                  Internal
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-txt-muted">
                              {formatRelativeTime(c.created)}
                            </span>
                          </div>
                          <AdfRenderer adf={c.bodyAdf} fallbackText={c.bodyText} />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {activityTab === 'worklogs' && (
                <div className="space-y-4">
                  <form
                    onSubmit={(e) => void handleLogWork(e)}
                    className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl border border-subtle bg-canvas/60 p-3"
                  >
                    <input
                      value={worklogDuration}
                      onChange={(e) => setWorklogDuration(e.target.value)}
                      placeholder="e.g. 1h 30m"
                      className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
                    />
                    <input
                      value={worklogComment}
                      onChange={(e) => setWorklogComment(e.target.value)}
                      placeholder="Work description..."
                      className="sm:col-span-2 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                    >
                      Log Time
                    </button>
                  </form>

                  {issue.worklogs.length === 0 ? (
                    <p className="text-xs text-txt-muted">No time logged on this issue yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {issue.worklogs.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-center justify-between rounded-lg border border-subtle bg-canvas/60 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <UserAvatar user={w.author} size="xs" showName />
                              <span className="rounded bg-accent-subtle px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent">
                                {w.timeSpentLabel}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-txt-secondary">{w.comment}</p>
                          </div>
                          <span className="text-[11px] text-txt-muted shrink-0">
                            {formatRelativeTime(w.started)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activityTab === 'history' && (
                <div className="space-y-2">
                  {issue.history.length === 0 ? (
                    <p className="text-xs text-txt-muted">No recent field history recorded in session.</p>
                  ) : (
                    issue.history.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between rounded-lg border border-subtle bg-canvas/60 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <UserAvatar user={h.author} size="xs" showName />
                          <span className="text-txt-secondary">
                            changed <strong className="text-txt-primary">{h.field}</strong>
                            {h.fromValue ? ` from ${h.fromValue}` : ''} to{' '}
                            <strong className="text-accent">{h.toValue}</strong>
                          </span>
                        </div>
                        <span className="text-[11px] text-txt-muted">
                          {formatRelativeTime(h.created)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Metadata Inspector */}
          <aside className="w-[320px] shrink-0 overflow-y-auto border-l border-subtle bg-surface/60 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                Details
              </h3>
              {issueFullHydrating && (
                <span className="inline-flex items-center gap-1 text-[10px] text-txt-muted">
                  <Loader2 className="h-3 w-3 animate-spin text-accent" />
                  Syncing fields
                </span>
              )}
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-txt-muted">Assignee</label>
                  {issue.assignee?.accountId !== currentUser.accountId && (
                    <button
                      type="button"
                      onClick={() => void updateIssue(issue.key, { assignee: currentUser })}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                    >
                      <UserPlus className="h-3 w-3" />
                      Assign to me
                    </button>
                  )}
                </div>
                <select
                  value={issue.assignee?.accountId ?? ''}
                  onChange={(e) => {
                    const user = assignablePool.find((u) => u.accountId === e.target.value);
                    void updateIssue(issue.key, { assignee: user });
                  }}
                  className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {assignablePool.map((u) => (
                    <option key={u.accountId} value={u.accountId}>
                      {u.displayName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-txt-muted mb-1">Reporter</label>
                <select
                  value={issue.reporter.accountId}
                  onChange={(e) => {
                    const user = assignablePool.find((u) => u.accountId === e.target.value);
                    if (user) void updateIssue(issue.key, { reporter: user });
                  }}
                  className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                >
                  {assignablePool.map((u) => (
                    <option key={u.accountId} value={u.accountId}>
                      {u.displayName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-txt-muted mb-1">Priority</label>
                <div className="flex items-center gap-2">
                  <PriorityBadge priority={issue.priority} showLabel={false} />
                  <select
                    value={issue.priority}
                    onChange={(e) =>
                      void updateIssue(issue.key, { priority: e.target.value as PriorityName })
                    }
                    className="flex-1 rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(issue.requestType || issue.resolution) && (
                <div className="grid grid-cols-1 gap-2 rounded-lg border border-subtle bg-canvas/40 p-2.5">
                  {issue.requestType && (
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-txt-muted">
                        Request Type
                      </span>
                      <span className="text-xs font-medium text-txt-primary">
                        {issue.requestType}
                      </span>
                    </div>
                  )}
                  {issue.resolution && (
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-txt-muted">
                        Resolution
                      </span>
                      <span className="text-xs font-medium text-emerald-300">
                        {issue.resolution}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {issue.components && issue.components.length > 0 && (
                <div>
                  <span className="block text-[11px] text-txt-muted mb-1">Components</span>
                  <div className="flex flex-wrap gap-1">
                    {issue.components.map((comp) => (
                      <span
                        key={comp}
                        className="rounded-md border border-subtle bg-elevated px-2 py-0.5 text-[11px] text-txt-primary"
                      >
                        {comp}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(issueProject?.projectTypeKey !== 'service_desk' ||
                issue.hasSprintField ||
                issue.sprintId ||
                issue.epicKey) && (
                <>
                  {(issueProject?.projectTypeKey !== 'service_desk' ||
                    issue.hasSprintField ||
                    issue.sprintId) && (
                    <div>
                      <label className="block text-[11px] text-txt-muted mb-1">Sprint</label>
                      <select
                        value={issue.sprintId ?? ''}
                        onChange={(e) =>
                          void updateIssue(issue.key, {
                            sprintId: e.target.value || undefined,
                          })
                        }
                        className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                      >
                        <option value="">Backlog / None</option>
                        {sprints.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {issue.issueType !== 'Epic' &&
                    (issueProject?.projectTypeKey !== 'service_desk' || issue.epicKey) && (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] text-txt-muted">Parent Epic</label>
                          {issue.epicKey && (
                            <button
                              type="button"
                              onClick={() => openIssue(issue.epicKey!)}
                              className="text-[11px] font-medium text-violet-300 hover:text-violet-200 hover:underline"
                            >
                              Open →
                            </button>
                          )}
                        </div>
                        <select
                          value={issue.epicKey ?? ''}
                          onChange={(e) =>
                            void updateIssue(issue.key, {
                              epicKey: e.target.value || undefined,
                            })
                          }
                          className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                        >
                          <option value="">None</option>
                          {issue.epicKey && !epics.some((ep) => ep.key === issue.epicKey) && (
                            <option value={issue.epicKey}>{issue.epicKey}</option>
                          )}
                          {epics.map((ep) => (
                            <option key={ep.key} value={ep.key}>
                              {ep.key} — {ep.summary.slice(0, 24)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                </>
              )}

              <div className="grid grid-cols-2 gap-2">
                {(issueProject?.projectTypeKey !== 'service_desk' ||
                  issue.hasStoryPointsField ||
                  issue.storyPoints !== undefined) && (
                  <div>
                    <label className="block text-[11px] text-txt-muted mb-1">Story Points</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={issue.storyPoints ?? ''}
                      onChange={(e) =>
                        void updateIssue(issue.key, {
                          storyPoints: e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      placeholder="—"
                      className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
                    />
                  </div>
                )}
                <div
                  className={
                    issueProject?.projectTypeKey !== 'service_desk' ||
                    issue.hasStoryPointsField ||
                    issue.storyPoints !== undefined
                      ? ''
                      : 'col-span-2'
                  }
                >
                  <label className="block text-[11px] text-txt-muted mb-1">Time Tracking</label>
                  <div className="rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 font-mono text-xs text-txt-secondary tabular-nums">
                    {totalLoggedSeconds > 0 ? formatDuration(totalLoggedSeconds) : '0m'} logged
                    {issue.originalEstimateSeconds
                      ? ` / ${formatDuration(issue.originalEstimateSeconds)}`
                      : ''}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-txt-muted mb-1">Due Date</label>
                <input
                  type="date"
                  value={issue.dueDate ?? ''}
                  onChange={(e) =>
                    void updateIssue(issue.key, { dueDate: e.target.value || undefined })
                  }
                  className="w-full rounded-lg border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
              </div>

              {/* Labels */}
              <div>
                <label className="flex items-center gap-1 text-[11px] text-txt-muted mb-1.5">
                  <Tag className="h-3 w-3" />
                  Labels
                </label>
                <div className="flex flex-wrap gap-1 mb-2">
                  {issue.labels.map((lbl) => (
                    <span
                      key={lbl}
                      className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-0.5 text-[11px] text-txt-secondary"
                    >
                      {lbl}
                      <button
                        type="button"
                        onClick={() =>
                          void updateIssue(issue.key, {
                            labels: issue.labels.filter((l) => l !== lbl),
                          })
                        }
                        className="text-txt-muted hover:text-rose-400"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <form onSubmit={handleAddLabel} className="flex gap-1">
                  <input
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Add label..."
                    className="flex-1 min-w-0 rounded-md border border-subtle bg-canvas px-2 py-1 text-[11px] text-txt-primary focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] text-txt-secondary hover:text-txt-primary"
                  >
                    +
                  </button>
                </form>
              </div>

              {/* Dynamic Jira Screen Fields */}
              {(() => {
                const allFields = (issue.customFields ?? []).filter(
                  (f) => f.name.toLowerCase() !== 'request type'
                );
                if (allFields.length === 0) return null;
                const populatedCount = allFields.filter(
                  (f) => f.displayValue.trim().length > 0
                ).length;
                const emptyCount = allFields.length - populatedCount;
                const visibleFields = showEmptyFields
                  ? allFields
                  : allFields.filter((f) => f.displayValue.trim().length > 0);

                return (
                  <div className="border-t border-subtle pt-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                        Ticket Fields ({populatedCount}/{allFields.length})
                      </span>
                      {emptyCount > 0 && (
                        <label className="inline-flex items-center gap-1 text-[10px] text-txt-secondary cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={showEmptyFields}
                            onChange={(e) => setShowEmptyFields(e.target.checked)}
                            className="rounded border-subtle accent-[var(--accent)]"
                          />
                          Show empty ({emptyCount})
                        </label>
                      )}
                    </div>

                    {visibleFields.length === 0 ? (
                      <p className="text-[11px] italic text-txt-muted">
                        All additional fields are empty. Toggle &ldquo;Show empty&rdquo; to set them.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {visibleFields.map((field) => (
                          <DynamicIssueFieldRow
                            key={field.key}
                            field={field}
                            users={assignablePool}
                            onSave={(fld, nextVal, nextDisplay) =>
                              updateIssueCustomField(issue.key, fld, nextVal, nextDisplay)
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="border-t border-subtle pt-3 space-y-1.5">
                <div className="flex justify-between text-[11px] text-txt-muted">
                  <span>Created</span>
                  <span>{formatRelativeTime(issue.created)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-txt-muted">
                  <span>Updated</span>
                  <span>{formatRelativeTime(issue.updated)}</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
  );

  if (embedded) return panel;
  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={() => openIssue(null)}
    >
      {panel}
    </div>
  );
};
