import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clipboard,
  Clock,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode,
  FileText,
  GitBranch,
  History,
  Image as ImageIcon,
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
  Sparkles,
  Square,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { STATUS_CATALOG } from '../../data/demoData';
import { dataService } from '../../services/dataService';
import {
  adfToPlainText,
  appendMarkdownToAdf,
  detectLossyAdfNodes,
  extractMentionsFromAdf,
  mergePreservedMediaIntoAdf,
  textToAdf,
  type AdfMentionCandidate,
} from '../../shared/adf';
import {
  expandCannedResponseTemplate,
  resolveCannedResponses,
} from '../../shared/cannedResponses';
import {
  classifyAttachmentPreviewKind,
  formatFileSize,
  isImageAttachment,
} from '../../shared/attachmentUtils';
import {
  extractClipboardFiles,
  readBrowserFileForUpload,
} from '../../utils/attachmentBrowser';
import type {
  Issue,
  IssueAttachment,
  IssueDetailField,
  IssueLinkTypeOption,
  IssueStatus,
  IssueTransitionOption,
  PriorityName,
  UserRef,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import {
  evictAttachmentPreview,
  getCachedAttachmentPreview,
  loadAttachmentPreview,
} from '../../utils/attachmentPreviewCache';
import {
  copyTextToClipboard,
  formatDuration,
  formatRelativeTime,
  parseDurationToSeconds,
} from '../../utils/formatters';
import { getDisplaySerialInfo } from '../../utils/assetUtils';
import { getModifierLabels } from '../../utils/platform';
import { AdfRenderer } from '../common/AdfRenderer';
import { RichAdfComposer } from '../common/RichAdfComposer';
import { TransitionFieldsModal } from '../common/TransitionFieldsModal';
import { UserPicker } from '../common/UserPicker';
import { AttachmentPreviewModal } from '../common/AttachmentPreviewModal';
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

interface AttachmentCardProps {
  attachment: IssueAttachment;
  onPreview: (attachmentId: string) => void;
  onDelete: (attachmentId: string) => Promise<boolean>;
}

const AttachmentCard: React.FC<AttachmentCardProps> = ({
  attachment,
  onPreview,
  onDelete,
}) => {
  const isImage = isImageAttachment(attachment);
  const previewKind = classifyAttachmentPreviewKind(attachment.mimeType, attachment.filename);
  const [thumbSrc, setThumbSrc] = useState<string | null>(() =>
    isImage ? getCachedAttachmentPreview(attachment, true)?.dataUrl ?? null : null
  );
  const [thumbLoading, setThumbLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!isImage) {
      setThumbSrc(null);
      return;
    }
    const cached = getCachedAttachmentPreview(attachment, true)?.dataUrl;
    if (cached) {
      setThumbSrc(cached);
      return;
    }
    let cancelled = false;
    setThumbLoading(true);
    void loadAttachmentPreview(attachment, true).then((res) => {
      if (cancelled) return;
      setThumbLoading(false);
      if (res.ok && res.dataUrl) {
        setThumbSrc(res.dataUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [attachment.id, attachment.thumbnailUrl, attachment.contentUrl, attachment.previewDataUrl, isImage]);

  const handleSave = (e: React.MouseEvent) => {
    e.stopPropagation();
    const cachedFull = getCachedAttachmentPreview(attachment, false);
    void dataService.saveAttachmentFile({
      filename: attachment.filename,
      contentUrl: attachment.contentUrl,
      base64: cachedFull?.ok ? cachedFull.base64 : undefined,
      mimeType: cachedFull?.mimeType ?? attachment.mimeType,
    });
  };

  return (
    <div
      onClick={() => onPreview(attachment.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPreview(attachment.id);
        }
      }}
      title={`Preview ${attachment.filename}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-subtle bg-canvas/60 text-left hover:border-accent/50 hover:bg-hover/40 transition-colors cursor-pointer"
    >
      {isImage && (
        <div className="relative flex h-28 w-full items-center justify-center overflow-hidden border-b border-subtle bg-black/25">
          {thumbSrc ? (
            <img
              src={thumbSrc}
              alt={attachment.filename}
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
            />
          ) : thumbLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
          ) : (
            <ImageIcon className="h-5 w-5 text-txt-muted" />
          )}
          <span className="absolute right-2 top-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1">
            <Eye className="h-2.5 w-2.5" />
            View
          </span>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          {!isImage && (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-subtle bg-elevated">
              {previewKind === 'text' ? (
                <FileCode className="h-3.5 w-3.5 text-sky-400" />
              ) : previewKind === 'pdf' ? (
                <FileText className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <Paperclip className="h-3.5 w-3.5 text-txt-muted" />
              )}
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-txt-primary group-hover:text-accent">
              {attachment.filename}
            </div>
            <div className="text-[10px] text-txt-muted truncate">
              {formatFileSize(attachment.size)}
              {attachment.authorName ? ` · ${attachment.authorName}` : ''}
            </div>
          </div>
        </div>

        <div
          className="flex items-center gap-0.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {confirmDelete ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  await onDelete(attachment.id);
                  setDeleting(false);
                  setConfirmDelete(false);
                }}
                className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {deleting ? '...' : 'Delete'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded px-1 py-0.5 text-[10px] text-txt-muted hover:text-txt-primary"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onPreview(attachment.id)}
                title="Preview attachment"
                className="rounded p-1 text-txt-muted hover:bg-hover hover:text-accent"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleSave}
                title="Save file to computer"
                className="rounded p-1 text-txt-muted hover:bg-hover hover:text-accent"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              {attachment.contentUrl && (
                <button
                  type="button"
                  onClick={() => void dataService.openExternal(attachment.contentUrl!)}
                  title="Open in Jira Browser"
                  className="rounded p-1 text-txt-muted hover:bg-hover hover:text-accent"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                title="Delete attachment"
                className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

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

// Preserves unsaved comment drafts, mentions, and internal/public toggle across tab switches.
const commentDraftCache = new Map<
  string,
  { text: string; isInternal: boolean; mentions: AdfMentionCandidate[] }
>();

function mergeMentionCandidate(
  prev: AdfMentionCandidate[],
  candidate: AdfMentionCandidate
): AdfMentionCandidate[] {
  if (prev.some((m) => m.accountId === candidate.accountId)) return prev;
  return [...prev, candidate];
}

const DEFAULT_DEMO_LINK_TYPES: IssueLinkTypeOption[] = [
  { id: 'lt-blocks', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
  { id: 'lt-relates', name: 'Relates', inward: 'relates to', outward: 'relates to' },
  { id: 'lt-dup', name: 'Duplicate', inward: 'is duplicated by', outward: 'duplicates' },
  { id: 'lt-cloners', name: 'Cloners', inward: 'is cloned by', outward: 'clones' },
];

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export const IssueDetailDrawer: React.FC<IssueDetailDrawerProps> = ({
  embedded = false,
}) => {
  const mods = getModifierLabels();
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
    preferences,
    updatePreferences,
    activeTimer,
    transitionIssueStatus,
    moveIssueToSprint,
    updateIssue,
    updateIssueCustomField,
    addComment,
    addIssueAttachments,
    deleteIssueAttachment,
    addWorklog,
    updateWorklog,
    deleteWorklog,
    loadIssueWatchers,
    toggleIssueWatch,
    addIssueLink,
    removeIssueLink,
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
  const [descEditMode, setDescEditMode] = useState<'append' | 'replace'>('replace');
  const [descAppendDraft, setDescAppendDraft] = useState('');
  const [descPreserveMedia, setDescPreserveMedia] = useState(true);
  const [descMentions, setDescMentions] = useState<AdfMentionCandidate[]>([]);
  const [activityTab, setActivityTab] = useState<'comments' | 'worklogs' | 'history'>('comments');
  const [commentDraft, setCommentDraft] = useState('');
  const [commentMentions, setCommentMentions] = useState<AdfMentionCandidate[]>([]);
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templateSearch, setTemplateSearch] = useState('');
  const [savingTemplateOpen, setSavingTemplateOpen] = useState(false);
  const [newTemplateTitle, setNewTemplateTitle] = useState('');
  const [worklogDuration, setWorklogDuration] = useState('30m');
  const [worklogComment, setWorklogComment] = useState('');
  const [worklogStarted, setWorklogStarted] = useState('');
  const [editingWorklogId, setEditingWorklogId] = useState<string | null>(null);
  const [editWorklogDuration, setEditWorklogDuration] = useState('');
  const [editWorklogComment, setEditWorklogComment] = useState('');
  const [editWorklogStarted, setEditWorklogStarted] = useState('');
  const [pendingTransition, setPendingTransition] = useState<IssueTransitionOption | null>(null);
  const [watchersOpen, setWatchersOpen] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkTypes, setLinkTypes] = useState<IssueLinkTypeOption[]>([]);
  const [selectedLinkOption, setSelectedLinkOption] = useState('Blocks::outward::blocks');
  const [linkSearch, setLinkSearch] = useState('');
  const [remoteLinkMatches, setRemoteLinkMatches] = useState<Issue[]>([]);
  const [searchingLinks, setSearchingLinks] = useState(false);
  const [newSubtask, setNewSubtask] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [showEmptyFields, setShowEmptyFields] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [liveTransitions, setLiveTransitions] = useState<IssueTransitionOption[]>([]);
  const [previewAttachmentId, setPreviewAttachmentId] = useState<string | null>(null);
  const [copiedLinkedSerialId, setCopiedLinkedSerialId] = useState<string | null>(null);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [storyPointsDraft, setStoryPointsDraft] = useState<string>('');
  const skipStoryPointsBlurRef = useRef(false);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const uploadFilesRef = useRef<(files: File[], isClipboardScreenshot?: boolean) => Promise<void>>(
    async () => {}
  );

  const issueProject = projects.find((p) => p.key === issue?.projectKey);
  const isJsmIssue = Boolean(
    issue &&
      (issue.serviceDeskId ||
        issue.requestType ||
        issueProject?.projectTypeKey === 'service_desk')
  );

  useEffect(() => {
    setStoryPointsDraft(
      issue?.storyPoints !== undefined ? String(issue.storyPoints) : ''
    );
  }, [issue?.key, issue?.storyPoints]);

  useEffect(() => {
    if (!issue) return;
    setSummaryDraft(issue.summary);
    setDescDraft(issue.descriptionText);
    setDescAppendDraft('');
    setDescEditMode('replace');
    setDescPreserveMedia(true);
    setDescMentions(extractMentionsFromAdf(issue.descriptionAdf));
    setEditingSummary(false);
    setEditingDesc(false);
    const defaultInternal = Boolean(
      issue.serviceDeskId ||
        issue.requestType ||
        projects.find((p) => p.key === issue.projectKey)?.projectTypeKey === 'service_desk'
    );
    const cachedDraft = commentDraftCache.get(issue.key);
    setCommentDraft(cachedDraft?.text ?? '');
    setCommentMentions(cachedDraft?.mentions ?? []);
    setIsInternalNote(cachedDraft ? cachedDraft.isInternal : defaultInternal);
    setTemplatesOpen(false);
    setTemplateSearch('');
    setSavingTemplateOpen(false);
    setNewTemplateTitle('');
    setPendingTransition(null);
    setWatchersOpen(false);
    setLinkPickerOpen(false);
    setLinkSearch('');
    setRemoteLinkMatches([]);
    setWorklogStarted('');
    setEditingWorklogId(null);
    setShowEmptyFields(false);
    setAssetPickerOpen(false);
    setLiveTransitions([]);
    setPreviewAttachmentId(null);
    setDraggingFiles(false);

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

  const lossyDescNodes = useMemo(
    () => detectLossyAdfNodes(issue?.descriptionAdf),
    [issue?.descriptionAdf]
  );

  const cannedTemplates = useMemo(
    () => resolveCannedResponses(preferences),
    [preferences]
  );

  const filteredCannedTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    if (!q) return cannedTemplates;
    return cannedTemplates.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.category ?? '').toLowerCase().includes(q) ||
        t.body.toLowerCase().includes(q)
    );
  }, [cannedTemplates, templateSearch]);

  const searchMentionUsers = useCallback(
    async (query: string) => {
      if (workspaceMode !== 'live' || !issue?.key) return [];
      const res = await dataService.searchAssignableUsersLive(issue.key, query);
      return res.ok ? res.users : [];
    },
    [workspaceMode, issue?.key]
  );

  const searchAllUsers = useCallback(
    async (query: string) => {
      if (workspaceMode !== 'live') return [];
      const res = await dataService.searchUsersLive(query);
      return res.ok ? res.users : [];
    },
    [workspaceMode]
  );

  useEffect(() => {
    if (!linkPickerOpen || workspaceMode !== 'live') {
      setRemoteLinkMatches([]);
      setSearchingLinks(false);
      return;
    }
    const q = linkSearch.trim();
    if (q.length < 2) {
      setRemoteLinkMatches([]);
      setSearchingLinks(false);
      return;
    }
    let cancelled = false;
    setSearchingLinks(true);
    const timer = window.setTimeout(() => {
      const sanitized = q.replace(/"/g, '\\"');
      const jql = /^[A-Z][A-Z0-9_]*-\d+$/i.test(q)
        ? `key = "${q.toUpperCase()}"`
        : `text ~ "${sanitized}" ORDER BY updated DESC`;
      void dataService
        .searchIssuesLive(jql, 10)
        .then((res) => {
          if (cancelled) return;
          setRemoteLinkMatches(res.ok ? res.issues : []);
          setSearchingLinks(false);
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteLinkMatches([]);
            setSearchingLinks(false);
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [linkPickerOpen, linkSearch, workspaceMode]);

  const uploadFilesToIssue = useCallback(
    async (files: File[], isClipboardScreenshot = false) => {
      if (!issue || !files || files.length === 0 || uploadingAttachments) return;
      setUploadingAttachments(true);
      try {
        const prepared = await Promise.all(
          files.map((file) => readBrowserFileForUpload(file, isClipboardScreenshot))
        );
        await addIssueAttachments(issue.key, prepared);
      } finally {
        setUploadingAttachments(false);
      }
    },
    [issue, uploadingAttachments, addIssueAttachments]
  );

  uploadFilesRef.current = uploadFilesToIssue;

  useEffect(() => {
    if (!issue) return;
    const onWindowPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const store = useAppStore.getState();
      if (
        store.createIssueModalOpen ||
        store.commandPaletteOpen ||
        store.shortcutsModalOpen ||
        previewAttachmentId
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target !== document.body &&
        panelRef.current &&
        !panelRef.current.contains(target)
      ) {
        return;
      }
      const isEditableTarget = Boolean(
        target &&
          (['input', 'textarea', 'select'].includes(target.tagName.toLowerCase()) ||
            target.isContentEditable)
      );
      const files = extractClipboardFiles(e.clipboardData, isEditableTarget);
      if (files.length === 0) return;
      e.preventDefault();
      void uploadFilesRef.current(files, true);
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [issue?.key, previewAttachmentId]);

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
              title={embedded ? `Close tab (${mods.closeTab})` : 'Close (Esc)'}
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
              title={embedded ? `Close tab (${mods.closeTab})` : 'Close (Esc)'}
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

  const startEditingDescription = () => {
    if (!issue) return;
    const hasLossy = lossyDescNodes.length > 0;
    setDescEditMode(hasLossy ? 'append' : 'replace');
    setDescAppendDraft('');
    setDescDraft(issue.descriptionText);
    setDescPreserveMedia(true);
    setDescMentions(extractMentionsFromAdf(issue.descriptionAdf));
    setEditingDesc(true);
  };

  const handleSaveDescription = () => {
    setEditingDesc(false);
    if (descEditMode === 'append') {
      if (!descAppendDraft.trim()) return;
      const nextAdf = appendMarkdownToAdf(issue.descriptionAdf, descAppendDraft, {
        mentionUsers: descMentions,
      });
      void updateIssue(issue.key, {
        descriptionAdf: nextAdf,
        descriptionText: adfToPlainText(nextAdf),
      });
      setDescAppendDraft('');
      return;
    }

    let nextAdf = textToAdf(descDraft, { mentionUsers: descMentions });
    if (descPreserveMedia && lossyDescNodes.includes('embedded media/images')) {
      nextAdf = mergePreservedMediaIntoAdf(issue.descriptionAdf, nextAdf);
    }
    const nextPlain = adfToPlainText(nextAdf);
    if (descDraft !== issue.descriptionText || nextAdf !== issue.descriptionAdf) {
      void updateIssue(issue.key, {
        descriptionAdf: nextAdf,
        descriptionText: nextPlain,
      });
    }
  };

  const submitComment = async () => {
    if (!commentDraft.trim()) return;
    const text = commentDraft;
    const mentions = commentMentions;
    const bodyAdf = textToAdf(text, { mentionUsers: mentions });
    setCommentDraft('');
    setCommentMentions([]);
    commentDraftCache.delete(issue.key);
    const internalArg = isJsmIssue ? isInternalNote : isInternalNote ? true : undefined;
    await addComment(issue.key, text, internalArg, bodyAdf);
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitComment();
  };

  const handleApplyCannedTemplate = (tplId: string) => {
    const tpl = cannedTemplates.find((t) => t.id === tplId);
    if (!tpl || !issue) return;
    const expanded = expandCannedResponseTemplate(tpl.body, {
      issueKey: issue.key,
      summary: issue.summary,
      reporterName: issue.reporter?.displayName,
      assigneeName: issue.assignee?.displayName,
      currentUserName: currentUser?.displayName,
    });
    const wasEmpty = !commentDraft.trim();
    const nextText = wasEmpty ? expanded : `${commentDraft.trimEnd()}\n\n${expanded}`;
    const nextInternal =
      wasEmpty && tpl.isInternalDefault !== undefined ? tpl.isInternalDefault : isInternalNote;
    setCommentDraft(nextText);
    setIsInternalNote(nextInternal);
    commentDraftCache.set(issue.key, {
      text: nextText,
      isInternal: nextInternal,
      mentions: commentMentions,
    });
    setTemplatesOpen(false);
  };

  const handleSaveDraftAsTemplate = () => {
    const title = newTemplateTitle.trim();
    const body = commentDraft.trim();
    if (!title || !body) return;
    const next = [
      ...cannedTemplates,
      {
        id: `canned-${Date.now().toString(36)}`,
        title,
        body,
        category: isInternalNote ? 'Internal' : 'Support',
        isInternalDefault: isInternalNote,
        updatedAt: new Date().toISOString(),
      },
    ];
    updatePreferences({ cannedResponses: next });
    setNewTemplateTitle('');
    setSavingTemplateOpen(false);
    pushToast({
      type: 'success',
      title: 'Template saved',
      description: `"${title}" added to canned responses.`,
    });
  };

  const handleDeleteTemplate = (tplId: string) => {
    updatePreferences({
      cannedResponses: cannedTemplates.filter((t) => t.id !== tplId),
    });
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
    const startedArg = worklogStarted || undefined;
    const ok = await addWorklog(issue.key, secs, msg, startedArg);
    if (ok) {
      setWorklogComment('');
      setWorklogStarted('');
    }
  };

  const handleSaveEditedWorklog = async (worklogId: string) => {
    const secs = parseDurationToSeconds(editWorklogDuration);
    if (!secs || secs <= 0) {
      pushToast({
        type: 'warning',
        title: 'Invalid duration format',
        description: 'Use Jira notation such as 1h 30m, 45m, or 2d.',
      });
      return;
    }
    const ok = await updateWorklog(
      issue.key,
      worklogId,
      secs,
      editWorklogComment,
      editWorklogStarted || undefined
    );
    if (ok) {
      setEditingWorklogId(null);
    }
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

  const handlePasteFromClipboardButton = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.read === 'function') {
        const items = await navigator.clipboard.read();
        const imageFiles: File[] = [];
        for (const item of items) {
          const imageType = item.types.find((t) => t.startsWith('image/'));
          if (imageType) {
            const blob = await item.getType(imageType);
            imageFiles.push(new File([blob], 'image.png', { type: imageType }));
          }
        }
        if (imageFiles.length > 0) {
          await uploadFilesToIssue(imageFiles, true);
          return;
        }
      }
      pushToast({
        type: 'info',
        title: 'No image found in clipboard',
        description: `Copy a screenshot (${mods.screenshot}), then click Paste or press ${mods.paste} on the ticket.`,
      });
    } catch {
      pushToast({
        type: 'info',
        title: `Press ${mods.paste} to paste screenshot`,
        description: `Direct clipboard read requires focus; press ${mods.paste} while viewing this ticket.`,
      });
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    const ok = await deleteIssueAttachment(issue.key, attachmentId);
    if (ok) {
      evictAttachmentPreview(attachmentId);
      if (previewAttachmentId === attachmentId) {
        setPreviewAttachmentId(null);
      }
    }
    return ok;
  };

  const panel = (
    <div
      ref={panelRef}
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
                  if (!opt) return;
                  const needsScreen =
                    (opt.fields ?? []).some((f) => f.required) ||
                    (Boolean(opt.hasScreen) && (opt.fields?.length ?? 0) > 0);
                  if (needsScreen) {
                    setPendingTransition(opt);
                  } else {
                    void transitionIssueStatus(issue.key, opt.toStatus, opt.id);
                  }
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

            {/* Watchers Toggle & List */}
            <div className="relative flex items-center">
              <button
                type="button"
                onClick={() => void toggleIssueWatch(issue.key)}
                title={issue.watching ? 'Unwatch issue' : 'Watch issue'}
                className={`inline-flex items-center gap-1 rounded-l-md border px-2 py-1 text-xs font-medium transition-colors ${
                  issue.watching
                    ? 'border-accent/45 bg-accent-subtle text-accent'
                    : 'border-subtle bg-elevated text-txt-secondary hover:text-txt-primary'
                }`}
              >
                {issue.watching ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span className="font-mono text-[11px] tabular-nums">
                  {issue.watchersCount ?? issue.watchers?.length ?? (issue.watching ? 1 : 0)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !watchersOpen;
                  setWatchersOpen(nextOpen);
                  if (nextOpen) void loadIssueWatchers(issue.key);
                }}
                title="Show watchers"
                className="rounded-r-md border border-l-0 border-subtle bg-elevated px-1.5 py-1 text-txt-secondary hover:text-txt-primary"
              >
                <Users className="h-3.5 w-3.5" />
              </button>

              {watchersOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-30 w-60 rounded-xl border border-strong bg-surface p-2.5 shadow-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                      Watchers ({issue.watchersCount ?? issue.watchers?.length ?? 0})
                    </span>
                    <button
                      type="button"
                      onClick={() => setWatchersOpen(false)}
                      className="rounded p-0.5 text-txt-muted hover:text-txt-primary"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  {(issue.watchers ?? []).length === 0 ? (
                    <p className="text-[11px] text-txt-muted py-1">No watchers loaded.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto space-y-1.5">
                      {(issue.watchers ?? []).map((w) => (
                        <div key={w.accountId} className="flex items-center gap-2 text-xs text-txt-primary">
                          <UserAvatar user={w} size="xs" showName />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                openCreateIssueModal({
                  projectKey: issue.projectKey,
                  issueType: issue.issueType,
                  sprintId: issue.sprintId,
                  epicKey: issue.epicKey,
                  linkedAssetIds: issue.linkedAssetIds,
                  summary: `CLONE - ${issue.summary}`,
                  descriptionText: issue.descriptionText,
                  priority: issue.priority,
                  labels: issue.labels,
                  storyPoints: issue.storyPoints,
                  dueDate: issue.dueDate,
                  assigneeAccountId: issue.assignee?.accountId,
                  reporterAccountId: issue.reporter?.accountId,
                  isClone: true,
                  cloneSourceKey: issue.key,
                })
              }
              title="Clone issue"
              className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-xs font-medium text-txt-secondary hover:border-strong hover:text-txt-primary transition-colors"
            >
              <Copy className="h-3 w-3" />
              <span className="hidden sm:inline">Clone</span>
            </button>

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
              title={embedded ? `Close tab (${mods.closeTab})` : 'Close (Esc)'}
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
                    onClick={startEditingDescription}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-txt-secondary hover:bg-hover hover:text-txt-primary"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                )}
              </div>

              {editingDesc ? (
                <div className="space-y-3">
                  {lossyDescNodes.length > 0 && (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 space-y-2 text-xs">
                      <div className="flex items-start gap-2 text-amber-200">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                        <div>
                          <div className="font-semibold text-amber-100">
                            Rich formatting detected ({lossyDescNodes.join(', ')})
                          </div>
                          <p className="text-[11px] text-amber-200/80 mt-0.5">
                            Appending adds a divider and preserves existing Jira formatting.
                            Replacing overwrites the full description with Markdown.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDescEditMode('append')}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            descEditMode === 'append'
                              ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                              : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                          }`}
                        >
                          Append Update (Safe)
                        </button>
                        <button
                          type="button"
                          onClick={() => setDescEditMode('replace')}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            descEditMode === 'replace'
                              ? 'border-amber-500/50 bg-amber-500/20 text-amber-100'
                              : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                          }`}
                        >
                          Replace Full Description
                        </button>
                      </div>
                      {descEditMode === 'replace' &&
                        lossyDescNodes.includes('embedded media/images') && (
                          <label className="flex items-center gap-2 cursor-pointer text-[11px] text-amber-100">
                            <input
                              type="checkbox"
                              checked={descPreserveMedia}
                              onChange={(e) => setDescPreserveMedia(e.target.checked)}
                              className="h-3.5 w-3.5 rounded accent-amber-400"
                            />
                            <span>Preserve embedded Jira screenshots/media</span>
                          </label>
                        )}
                    </div>
                  )}

                  <RichAdfComposer
                    autoFocus
                    rows={descEditMode === 'append' ? 5 : 7}
                    mentionPlacement="bottom"
                    value={descEditMode === 'append' ? descAppendDraft : descDraft}
                    onChange={(next) =>
                      descEditMode === 'append' ? setDescAppendDraft(next) : setDescDraft(next)
                    }
                    users={assignablePool}
                    onSearchUsers={workspaceMode === 'live' ? searchMentionUsers : undefined}
                    mentionedUsers={descMentions}
                    onMentionUser={(u) => setDescMentions((prev) => mergeMentionCandidate(prev, u))}
                    attachments={issue.attachments}
                    onSubmit={handleSaveDescription}
                    placeholder={
                      descEditMode === 'append'
                        ? 'Write an update to append cleanly below the existing description...'
                        : 'Edit issue description (supports Markdown tables, checklists, code blocks, and @mentions)...'
                    }
                    rightFooterSlot={
                      <>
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
                          disabled={descEditMode === 'append' && !descAppendDraft.trim()}
                          className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
                        >
                          {descEditMode === 'append' ? 'Append Update' : 'Save Description'}
                        </button>
                      </>
                    }
                  />
                </div>
              ) : (
                <AdfRenderer
                  adf={issue.descriptionAdf}
                  fallbackText={issue.descriptionText}
                  attachments={issue.attachments}
                  onPreviewAttachment={(att) => setPreviewAttachmentId(att.id)}
                />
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
                          void linkAssetToIssue(issue.key, asset.id);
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
                  {linkedAssets.map((asset) => {
                    const serialInfo = getDisplaySerialInfo(asset);
                    const serialCopied = copiedLinkedSerialId === asset.id;
                    return (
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
                          {serialInfo && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void copyTextToClipboard(serialInfo.value).then((ok) => {
                                  if (ok) {
                                    setCopiedLinkedSerialId(asset.id);
                                    setTimeout(() => {
                                      setCopiedLinkedSerialId((cur) =>
                                        cur === asset.id ? null : cur
                                      );
                                    }, 1400);
                                    pushToast({
                                      type: 'success',
                                      title: `Copied ${serialInfo.label}`,
                                      description: serialInfo.value,
                                      durationMs: 2200,
                                    });
                                  } else {
                                    pushToast({
                                      type: 'warning',
                                      title: 'Could not copy to clipboard',
                                    });
                                  }
                                });
                              }}
                              title={`Copy ${serialInfo.label}: ${serialInfo.value}`}
                              aria-label={`Copy ${serialInfo.label} ${serialInfo.value}`}
                              className="inline-flex items-center gap-1 rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-txt-secondary hover:border-accent/50 hover:text-accent transition-colors"
                            >
                              <span className="max-w-[120px] truncate">{serialInfo.value}</span>
                              {serialCopied ? (
                                <Check className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                              ) : (
                                <Copy className="h-2.5 w-2.5 opacity-75 shrink-0" />
                              )}
                            </button>
                          )}
                          {asset.status && (
                            <AssetStatusBadge status={asset.status} category={asset.statusCategory} />
                          )}
                          <button
                            type="button"
                            onClick={() => void unlinkAssetFromIssue(issue.key, asset.id)}
                            title="Unlink asset"
                            className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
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
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!draggingFiles) setDraggingFiles(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                setDraggingFiles(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingFiles(false);
                const dropped = Array.from(e.dataTransfer?.files ?? []);
                if (dropped.length > 0) {
                  void uploadFilesToIssue(dropped, false);
                }
              }}
              className={`rounded-xl border p-4 space-y-3 transition-colors ${
                draggingFiles
                  ? 'border-accent bg-accent-subtle/20'
                  : 'border-subtle bg-surface'
              }`}
            >
              <input
                ref={attachmentInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const selected = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (selected.length > 0) {
                    void uploadFilesToIssue(selected, false);
                  }
                }}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Paperclip className="h-3.5 w-3.5 text-sky-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                    Attachments ({issue.attachments?.length ?? 0})
                  </h3>
                  {uploadingAttachments && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-accent">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Uploading...
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingAttachments}
                    onClick={() => void handlePasteFromClipboardButton()}
                    title={`Paste screenshot from clipboard (or press ${mods.paste})`}
                    className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-secondary hover:border-strong hover:text-txt-primary disabled:opacity-50"
                  >
                    <Clipboard className="h-3 w-3" />
                    Paste Screenshot
                  </button>
                  <button
                    type="button"
                    disabled={uploadingAttachments}
                    onClick={() => attachmentInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2.5 py-1 text-[11px] font-medium text-txt-primary hover:border-accent/50 hover:text-accent disabled:opacity-50"
                  >
                    <Upload className="h-3 w-3" />
                    Attach Files
                  </button>
                </div>
              </div>

              {issue.attachments && issue.attachments.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {issue.attachments.map((att) => (
                    <AttachmentCard
                      key={att.id}
                      attachment={att}
                      onPreview={setPreviewAttachmentId}
                      onDelete={handleDeleteAttachment}
                    />
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingAttachments}
                  onClick={() => attachmentInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-subtle bg-canvas/40 px-4 py-4 text-xs text-txt-muted hover:border-accent/50 hover:text-txt-primary transition-colors"
                >
                  <Upload className="h-3.5 w-3.5 text-accent" />
                  <span>Drop files here, paste a screenshot ({mods.paste}), or click to attach</span>
                </button>
              )}
            </div>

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
                            onChange={() => void toggleSubtask(issue.key, sub.id)}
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
                  void addSubtask(issue.key, newSubtask);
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
            <div className="rounded-xl border border-subtle bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-txt-muted">
                    Linked Issues ({issue.issueLinks.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !linkPickerOpen;
                    setLinkPickerOpen(nextOpen);
                    if (nextOpen && linkTypes.length === 0) {
                      if (workspaceMode === 'live') {
                        void dataService.getIssueLinkTypesLive().then((res) => {
                          const loaded = res.ok && res.linkTypes.length > 0 ? res.linkTypes : DEFAULT_DEMO_LINK_TYPES;
                          setLinkTypes(loaded);
                          setSelectedLinkOption(`${loaded[0].name}::outward::${loaded[0].outward}`);
                        });
                      } else {
                        setLinkTypes(DEFAULT_DEMO_LINK_TYPES);
                        setSelectedLinkOption('Blocks::outward::blocks');
                      }
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-secondary hover:text-txt-primary"
                >
                  <Plus className="h-3 w-3" />
                  Link Issue
                </button>
              </div>

              {linkPickerOpen && (
                <div className="rounded-lg border border-strong bg-canvas p-2.5 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={selectedLinkOption}
                      onChange={(e) => setSelectedLinkOption(e.target.value)}
                      className="rounded-md border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                    >
                      {(linkTypes.length > 0 ? linkTypes : DEFAULT_DEMO_LINK_TYPES).flatMap((lt) => {
                        const opts = [
                          {
                            value: `${lt.name}::outward::${lt.outward}`,
                            label: `${lt.name} — this issue ${lt.outward}`,
                          },
                        ];
                        if (lt.inward.toLowerCase() !== lt.outward.toLowerCase()) {
                          opts.push({
                            value: `${lt.name}::inward::${lt.inward}`,
                            label: `${lt.name} — this issue ${lt.inward}`,
                          });
                        }
                        return opts.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ));
                      })}
                    </select>
                    <div className="relative flex items-center">
                      <input
                        value={linkSearch}
                        onChange={(e) => setLinkSearch(e.target.value)}
                        placeholder="Search key or summary..."
                        className="w-full rounded-md border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
                      />
                      {searchingLinks && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent absolute right-2" />
                      )}
                    </div>
                  </div>

                  {(() => {
                    const q = linkSearch.trim().toLowerCase();
                    const merged = new Map<string, Issue>();
                    for (const candidate of issues) {
                      if (candidate.key !== issue.key) merged.set(candidate.key, candidate);
                    }
                    for (const candidate of remoteLinkMatches) {
                      if (candidate.key !== issue.key && !merged.has(candidate.key)) {
                        merged.set(candidate.key, candidate);
                      }
                    }
                    const matches = Array.from(merged.values())
                      .filter(
                        (cand) =>
                          !q ||
                          cand.key.toLowerCase().includes(q) ||
                          cand.summary.toLowerCase().includes(q)
                      )
                      .slice(0, 8);

                    const [typeName, dirRaw, labelText] = selectedLinkOption.split('::');
                    const direction: 'outward' | 'inward' =
                      dirRaw === 'inward' ? 'inward' : 'outward';

                    return matches.length === 0 ? (
                      <div className="py-2 text-center text-xs text-txt-muted">
                        No matching issues found.
                      </div>
                    ) : (
                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {matches.map((cand) => (
                          <button
                            key={cand.key}
                            type="button"
                            onClick={() => {
                              void addIssueLink(
                                issue.key,
                                cand.key,
                                typeName || 'Relates',
                                direction,
                                labelText || typeName
                              ).then((ok) => {
                                if (ok) {
                                  setLinkPickerOpen(false);
                                  setLinkSearch('');
                                }
                              });
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs hover:bg-hover"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="font-mono text-accent shrink-0">{cand.key}</span>
                              <span className="truncate text-txt-primary">{cand.summary}</span>
                            </span>
                            <StatusBadge status={cand.status} compact />
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}

              {issue.issueLinks.length === 0 ? (
                <p className="text-xs text-txt-muted">No linked issues yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {issue.issueLinks.map((lnk) => (
                    <div
                      key={lnk.id}
                      className="group flex items-center justify-between gap-2 rounded-lg border border-subtle bg-canvas/50 px-3 py-2 hover:border-accent/40 hover:bg-hover transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openIssue(lnk.issueKey)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] uppercase text-txt-muted shrink-0">
                          {lnk.type}
                        </span>
                        <span className="font-mono text-xs font-semibold text-accent shrink-0">
                          {lnk.issueKey}
                        </span>
                        <span className="truncate text-xs text-txt-primary">{lnk.summary}</span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <StatusBadge status={lnk.status} compact />
                        <button
                          type="button"
                          onClick={() => void removeIssueLink(issue.key, lnk.id)}
                          title="Remove issue link"
                          className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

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
                              mentions: commentMentions,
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
                              mentions: commentMentions,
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
                          ? `Visible to internal team only · ${mods.submit} to post`
                          : isJsmIssue
                          ? `Visible to customer on portal · ${mods.submit} to post`
                          : `Visible on issue · ${mods.submit} to post`}
                      </span>
                    </div>

                    <RichAdfComposer
                      rows={4}
                      tone={isInternalNote ? 'internal' : 'default'}
                      value={commentDraft}
                      onChange={(val) => {
                        setCommentDraft(val);
                        commentDraftCache.set(issue.key, {
                          text: val,
                          isInternal: isInternalNote,
                          mentions: commentMentions,
                        });
                      }}
                      users={assignablePool}
                      onSearchUsers={workspaceMode === 'live' ? searchMentionUsers : undefined}
                      mentionedUsers={commentMentions}
                      onMentionUser={(u) => {
                        const updated = mergeMentionCandidate(commentMentions, u);
                        setCommentMentions(updated);
                        commentDraftCache.set(issue.key, {
                          text: commentDraft,
                          isInternal: isInternalNote,
                          mentions: updated,
                        });
                      }}
                      attachments={issue.attachments}
                      onSubmit={() => void submitComment()}
                      placeholder={
                        isInternalNote
                          ? `Add an internal note (@mention teammates, Markdown, or ${mods.paste} screenshot)...`
                          : isJsmIssue
                          ? `Write a public reply to the customer (use Templates, @mention, or ${mods.paste} screenshot)...`
                          : `Write a comment or update (@mention teammates, Markdown, or ${mods.paste} screenshot)...`
                      }
                      leftFooterSlot={
                        <div className="relative flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={uploadingAttachments}
                            onClick={() => attachmentInputRef.current?.click()}
                            className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-txt-secondary hover:border-strong hover:text-txt-primary disabled:opacity-50"
                          >
                            <Paperclip className="h-3 w-3" />
                            Attach File
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTemplatesOpen((o) => !o);
                              setSavingTemplateOpen(false);
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                              templatesOpen
                                ? 'border-accent bg-accent-subtle text-accent'
                                : 'border-subtle bg-canvas text-txt-secondary hover:border-strong hover:text-txt-primary'
                            }`}
                          >
                            <Sparkles className="h-3 w-3" />
                            Templates
                          </button>

                          {templatesOpen && (
                            <div className="absolute left-0 bottom-full mb-2 z-30 w-80 max-w-[85vw] rounded-xl border border-strong bg-surface p-2.5 shadow-2xl space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                                  Canned Responses
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setTemplatesOpen(false)}
                                  className="rounded p-0.5 text-txt-muted hover:text-txt-primary"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <input
                                value={templateSearch}
                                onChange={(e) => setTemplateSearch(e.target.value)}
                                placeholder="Filter templates..."
                                className="w-full rounded-lg border border-subtle bg-canvas px-2.5 py-1 text-xs text-txt-primary focus:border-accent focus:outline-none"
                              />
                              <div className="max-h-52 overflow-y-auto space-y-1">
                                {filteredCannedTemplates.length === 0 ? (
                                  <p className="py-3 text-center text-xs text-txt-muted">
                                    No matching templates.
                                  </p>
                                ) : (
                                  filteredCannedTemplates.map((tpl) => (
                                    <div
                                      key={tpl.id}
                                      className="group flex items-start justify-between gap-1.5 rounded-lg border border-subtle/60 bg-canvas/50 p-2 hover:border-accent/40 hover:bg-hover transition-colors"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleApplyCannedTemplate(tpl.id)}
                                        className="min-w-0 flex-1 text-left"
                                      >
                                        <div className="flex items-center gap-1.5">
                                          <span className="truncate text-xs font-medium text-txt-primary">
                                            {tpl.title}
                                          </span>
                                          {tpl.isInternalDefault && (
                                            <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-semibold uppercase text-amber-300">
                                              Internal
                                            </span>
                                          )}
                                        </div>
                                        <div className="mt-0.5 line-clamp-2 text-[10px] text-txt-muted">
                                          {tpl.body}
                                        </div>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTemplate(tpl.id)}
                                        title="Delete template"
                                        className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:text-rose-400"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>

                              <div className="border-t border-subtle pt-2">
                                {savingTemplateOpen ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      value={newTemplateTitle}
                                      onChange={(e) => setNewTemplateTitle(e.target.value)}
                                      placeholder="Template name..."
                                      className="min-w-0 flex-1 rounded-md border border-subtle bg-canvas px-2 py-1 text-xs text-txt-primary focus:border-accent focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={!newTemplateTitle.trim() || !commentDraft.trim()}
                                      onClick={handleSaveDraftAsTemplate}
                                      className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                                    >
                                      Save
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!commentDraft.trim()}
                                    onClick={() => setSavingTemplateOpen(true)}
                                    className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-subtle py-1 text-[11px] font-medium text-txt-secondary hover:border-accent/50 hover:text-accent disabled:opacity-40"
                                  >
                                    <Plus className="h-3 w-3" />
                                    Save draft as template
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      }
                      rightFooterSlot={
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
                      }
                    />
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
                          <AdfRenderer
                            adf={c.bodyAdf}
                            fallbackText={c.bodyText}
                            attachments={issue.attachments}
                            onPreviewAttachment={(att) => setPreviewAttachmentId(att.id)}
                          />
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
                    className="space-y-2 rounded-xl border border-subtle bg-canvas/60 p-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                      <input
                        value={worklogDuration}
                        onChange={(e) => setWorklogDuration(e.target.value)}
                        placeholder="e.g. 1h 30m"
                        className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
                      />
                      <input
                        type="datetime-local"
                        value={worklogStarted}
                        onChange={(e) => setWorklogStarted(e.target.value)}
                        title="Date & time started (optional backfill)"
                        className="sm:col-span-2 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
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
                    </div>
                  </form>

                  {issue.worklogs.length === 0 ? (
                    <p className="text-xs text-txt-muted">No time logged on this issue yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {issue.worklogs.map((w) =>
                        editingWorklogId === w.id ? (
                          <div
                            key={w.id}
                            className="rounded-lg border border-accent/50 bg-canvas p-3 space-y-2"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                              <input
                                value={editWorklogDuration}
                                onChange={(e) => setEditWorklogDuration(e.target.value)}
                                placeholder="Duration (e.g. 45m)"
                                className="rounded-md border border-subtle bg-surface px-2.5 py-1 font-mono text-xs text-txt-primary focus:border-accent focus:outline-none"
                              />
                              <input
                                type="datetime-local"
                                value={editWorklogStarted}
                                onChange={(e) => setEditWorklogStarted(e.target.value)}
                                className="sm:col-span-2 rounded-md border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-primary focus:border-accent focus:outline-none"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedWorklog(w.id)}
                                  className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingWorklogId(null)}
                                  className="rounded-md border border-subtle px-2 py-1 text-[11px] text-txt-secondary hover:bg-hover"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                            <input
                              value={editWorklogComment}
                              onChange={(e) => setEditWorklogComment(e.target.value)}
                              placeholder="Work description..."
                              className="w-full rounded-md border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-primary focus:border-accent focus:outline-none"
                            />
                          </div>
                        ) : (
                          <div
                            key={w.id}
                            className="group flex items-center justify-between gap-2 rounded-lg border border-subtle bg-canvas/60 px-3 py-2"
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
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] text-txt-muted">
                                {formatRelativeTime(w.started)}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingWorklogId(w.id);
                                  setEditWorklogDuration(
                                    w.timeSpentLabel || formatDuration(w.timeSpentSeconds)
                                  );
                                  setEditWorklogComment(w.comment ?? '');
                                  setEditWorklogStarted(toDatetimeLocalValue(w.started));
                                }}
                                title="Edit worklog"
                                className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-txt-primary"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteWorklog(issue.key, w.id)}
                                title="Delete worklog"
                                className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-rose-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        )
                      )}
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
                <UserPicker
                  selectedAccountId={issue.assignee?.accountId}
                  selectedUser={issue.assignee}
                  users={assignablePool}
                  allowUnassigned
                  unassignedLabel="Unassigned"
                  onSearchRemote={workspaceMode === 'live' ? searchMentionUsers : undefined}
                  onSelect={(user) => void updateIssue(issue.key, { assignee: user })}
                />
              </div>

              <div>
                <label className="block text-[11px] text-txt-muted mb-1">Reporter</label>
                <UserPicker
                  selectedAccountId={issue.reporter.accountId}
                  selectedUser={issue.reporter}
                  users={assignablePool}
                  onSearchRemote={workspaceMode === 'live' ? searchAllUsers : undefined}
                  onSelect={(user) => {
                    if (user) void updateIssue(issue.key, { reporter: user });
                  }}
                />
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
                          void moveIssueToSprint(issue.key, e.target.value || undefined)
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
                      value={storyPointsDraft}
                      onChange={(e) => setStoryPointsDraft(e.target.value)}
                      onBlur={() => {
                        if (skipStoryPointsBlurRef.current) {
                          skipStoryPointsBlurRef.current = false;
                          return;
                        }
                        const trimmed = storyPointsDraft.trim();
                        const parsed = trimmed === '' ? undefined : Number(trimmed);
                        if (parsed !== undefined && (!Number.isFinite(parsed) || parsed < 0)) {
                          setStoryPointsDraft(
                            issue.storyPoints !== undefined ? String(issue.storyPoints) : ''
                          );
                          return;
                        }
                        const bounded = parsed !== undefined ? Math.min(100, parsed) : undefined;
                        if (bounded !== issue.storyPoints) {
                          void updateIssue(issue.key, { storyPoints: bounded });
                        }
                        setStoryPointsDraft(bounded !== undefined ? String(bounded) : '');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          skipStoryPointsBlurRef.current = true;
                          setStoryPointsDraft(
                            issue.storyPoints !== undefined ? String(issue.storyPoints) : ''
                          );
                          e.currentTarget.blur();
                        }
                      }}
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

  const modalOverlay = (
    <>
      <AttachmentPreviewModal
        attachments={issue.attachments ?? []}
        activeAttachmentId={previewAttachmentId}
        onSelectAttachment={setPreviewAttachmentId}
        onClose={() => setPreviewAttachmentId(null)}
      />
      <TransitionFieldsModal
        open={Boolean(pendingTransition)}
        issueKey={issue.key}
        transition={pendingTransition}
        users={assignablePool}
        onSearchUsers={workspaceMode === 'live' ? searchAllUsers : undefined}
        onCancel={() => setPendingTransition(null)}
        onConfirm={async (fieldsPayload, comment) => {
          if (!pendingTransition) return;
          const tr = pendingTransition;
          setPendingTransition(null);
          await transitionIssueStatus(issue.key, tr.toStatus, tr.id, fieldsPayload, comment);
        }}
      />
    </>
  );

  if (embedded) {
    return (
      <>
        {panel}
        {modalOverlay}
      </>
    );
  }
  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[2px]"
        onClick={() => openIssue(null)}
      >
        {panel}
      </div>
      {modalOverlay}
    </>
  );
};
