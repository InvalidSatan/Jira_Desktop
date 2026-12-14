import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import {
  classifyAttachmentPreviewKind,
  formatFileSize,
} from '../../shared/attachmentUtils';
import { buildJiraFieldUpdatePayload } from '../../shared/issueFieldUtils';
import {
  extractClipboardFiles,
  readBrowserFileForUpload,
} from '../../utils/attachmentBrowser';
import { getModifierLabels } from '../../utils/platform';
import type {
  AttachmentUploadInput,
  CreateMetaIssueType,
  IssueDetailField,
  IssueTypeName,
  JsmRequestTypeOption,
  PriorityName,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { AssetStatusBadge, IssueTypeIcon } from './Badges';
import { UserPicker } from './UserPicker';

const FALLBACK_ISSUE_TYPES: IssueTypeName[] = [
  'Story',
  'Task',
  'Bug',
  'Incident',
  'Service Request',
  'Change',
  'Epic',
];

const PRIORITIES: PriorityName[] = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];

const CORE_HANDLED_FIELD_KEYS = new Set([
  'project',
  'issuetype',
  'summary',
  'description',
  'priority',
  'assignee',
  'reporter',
  'labels',
  'duedate',
  'parent',
  'attachment',
  'customfield_10010',
  'customfield_10014',
  'customfield_10016',
  'customfield_10020',
]);

function getInitialCreateFieldValue(field: IssueDetailField): unknown {
  const raw = field.rawValue as any;
  if (field.kind === 'multiselect' || field.kind === 'components') {
    if (Array.isArray(raw)) {
      return raw.map((item) => String(item?.id ?? item?.value ?? item?.name ?? item));
    }
    return [];
  }
  if (field.kind === 'user') {
    return typeof raw === 'object' && raw ? String(raw.accountId ?? '') : typeof raw === 'string' ? raw : '';
  }
  if (field.kind === 'select') {
    if (raw && typeof raw === 'object') {
      return String(raw.id ?? raw.value ?? raw.name ?? '');
    }
    if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
    return field.required && field.allowedValues?.[0] ? field.allowedValues[0].id : '';
  }
  return field.displayValue ?? '';
}

function isCreateFieldEmpty(val: unknown): boolean {
  if (Array.isArray(val)) return val.length === 0;
  return String(val ?? '').trim().length === 0;
}

export const CreateIssueModal: React.FC = () => {
  const mods = getModifierLabels();
  const {
    createIssueModalOpen,
    createIssueDefaults,
    closeCreateIssueModal,
    projects,
    users,
    currentUser,
    sprints,
    issues,
    assetObjects,
    workspaceMode,
    createIssue,
    addIssueAttachments,
    openIssue,
  } = useAppStore();

  const [projectKey, setProjectKey] = useState('PLAT');
  const [issueType, setIssueType] = useState<IssueTypeName>('Story');
  const [issueTypeId, setIssueTypeId] = useState<string>('');
  const [requestTypeId, setRequestTypeId] = useState<string>('');
  const [serviceDeskId, setServiceDeskId] = useState<string>('');
  const [summary, setSummary] = useState('');
  const [descriptionText, setDescriptionText] = useState('');
  const [priority, setPriority] = useState<PriorityName>('High');
  const [assigneeAccountId, setAssigneeAccountId] = useState('');
  const [reporterAccountId, setReporterAccountId] = useState('');
  const [sprintId, setSprintId] = useState('');
  const [epicKey, setEpicKey] = useState('');
  const [storyPoints, setStoryPoints] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [labelsInput, setLabelsInput] = useState('');
  const [linkedAssetIds, setLinkedAssetIds] = useState<string[]>([]);
  const [assetFilter, setAssetFilter] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentUploadInput[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [metaIssueTypes, setMetaIssueTypes] = useState<CreateMetaIssueType[]>([]);
  const [metaRequestTypes, setMetaRequestTypes] = useState<JsmRequestTypeOption[]>([]);
  const [metaFields, setMetaFields] = useState<IssueDetailField[]>([]);
  const [loadingProjectMeta, setLoadingProjectMeta] = useState(false);
  const [loadingFieldsMeta, setLoadingFieldsMeta] = useState(false);
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, unknown>>({});
  const [missingFieldKeys, setMissingFieldKeys] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectMetaSeqRef = useRef(0);
  const fieldMetaSeqRef = useRef(0);

  const epics = useMemo(() => issues.filter((i) => i.issueType === 'Epic'), [issues]);

  useEffect(() => {
    if (!createIssueModalOpen) return;
    setProjectKey(createIssueDefaults.projectKey ?? projects[0]?.key ?? 'PLAT');
    setIssueType(createIssueDefaults.issueType ?? 'Story');
    setIssueTypeId('');
    setRequestTypeId('');
    setServiceDeskId('');
    setSprintId(createIssueDefaults.sprintId ?? '');
    setEpicKey(createIssueDefaults.epicKey ?? '');
    setLinkedAssetIds(createIssueDefaults.linkedAssetIds ?? []);
    setSummary(createIssueDefaults.summary ?? '');
    setDescriptionText(createIssueDefaults.descriptionText ?? '');
    setPriority(createIssueDefaults.priority ?? 'High');
    setAssigneeAccountId(createIssueDefaults.assigneeAccountId ?? '');
    setReporterAccountId(createIssueDefaults.reporterAccountId ?? currentUser.accountId ?? '');
    setStoryPoints(
      createIssueDefaults.storyPoints !== undefined
        ? String(createIssueDefaults.storyPoints)
        : ''
    );
    setDueDate(createIssueDefaults.dueDate ?? '');
    setLabelsInput((createIssueDefaults.labels ?? []).join(', '));
    setAssetFilter('');
    setPendingAttachments([]);
    setDraggingFiles(false);
    setShowOptionalFields(false);
    setCustomFieldValues({});
    setMissingFieldKeys([]);
  }, [createIssueModalOpen, createIssueDefaults, projects, currentUser.accountId]);

  useEffect(() => {
    if (!createIssueModalOpen || workspaceMode !== 'live' || !projectKey) {
      setMetaIssueTypes([]);
      setMetaRequestTypes([]);
      setMetaFields([]);
      return;
    }

    const seq = ++projectMetaSeqRef.current;
    setLoadingProjectMeta(true);
    setMetaFields([]);

    void dataService
      .getProjectCreateMetaLive(projectKey)
      .then((res) => {
        if (seq !== projectMetaSeqRef.current) return;
        setLoadingProjectMeta(false);
        if (!res.ok) {
          setMetaIssueTypes([]);
          setMetaRequestTypes([]);
          return;
        }
        setMetaIssueTypes(res.issueTypes);
        setMetaRequestTypes(res.requestTypes);

        const preferredName = (createIssueDefaults.issueType ?? issueType).toLowerCase();
        const matched =
          res.issueTypes.find((t) => t.name.toLowerCase() === preferredName) ??
          res.issueTypes[0];
        if (matched) {
          setIssueType(matched.name);
          setIssueTypeId(matched.id);
        } else {
          setIssueTypeId('');
        }

        if (res.requestTypes.length > 0) {
          const rtMatch = matched
            ? res.requestTypes.find((rt) => rt.issueTypeId === matched.id) ?? res.requestTypes[0]
            : res.requestTypes[0];
          setRequestTypeId(rtMatch.id);
          setServiceDeskId(rtMatch.serviceDeskId);
          if (rtMatch.issueTypeId) {
            const linkedType = res.issueTypes.find((t) => t.id === rtMatch.issueTypeId);
            if (linkedType) {
              setIssueType(linkedType.name);
              setIssueTypeId(linkedType.id);
            }
          }
        } else {
          setRequestTypeId('');
          setServiceDeskId('');
        }
      })
      .catch(() => {
        if (seq === projectMetaSeqRef.current) {
          setLoadingProjectMeta(false);
        }
      });
  }, [createIssueModalOpen, workspaceMode, projectKey]);

  useEffect(() => {
    if (!createIssueModalOpen || workspaceMode !== 'live' || !projectKey || !issueTypeId) {
      setMetaFields([]);
      return;
    }

    const seq = ++fieldMetaSeqRef.current;
    setLoadingFieldsMeta(true);
    void dataService
      .getCreateMetaFieldsLive(projectKey, issueTypeId)
      .then((res) => {
        if (seq !== fieldMetaSeqRef.current) return;
        setLoadingFieldsMeta(false);
        if (!res.ok) {
          setMetaFields([]);
          return;
        }
        const filtered = res.fields.filter(
          (f) => f.editable && !CORE_HANDLED_FIELD_KEYS.has(f.key.toLowerCase())
        );
        setMetaFields(filtered);
        const defaults: Record<string, unknown> = {};
        for (const f of filtered) {
          defaults[f.key] = getInitialCreateFieldValue(f);
        }
        setCustomFieldValues(defaults);
        setMissingFieldKeys([]);
      })
      .catch(() => {
        if (seq === fieldMetaSeqRef.current) {
          setLoadingFieldsMeta(false);
        }
      });
  }, [createIssueModalOpen, workspaceMode, projectKey, issueTypeId]);

  const searchRemoteUsers = useCallback(
    async (query: string) => {
      if (workspaceMode !== 'live') return [];
      const res = await dataService.searchUsersLive(query);
      return res.ok ? res.users : [];
    },
    [workspaceMode]
  );

  if (!createIssueModalOpen) return null;

  const toggleAsset = (id: string) => {
    setLinkedAssetIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const filteredAssets = assetObjects.filter(
    (a) =>
      !assetFilter.trim() ||
      a.label.toLowerCase().includes(assetFilter.toLowerCase()) ||
      a.objectKey.toLowerCase().includes(assetFilter.toLowerCase())
  );

  const stageFiles = async (files: File[], isClipboardScreenshot = false) => {
    if (files.length === 0) return;
    const prepared = await Promise.all(
      files.map((f) => readBrowserFileForUpload(f, isClipboardScreenshot))
    );
    setPendingAttachments((prev) => [...prev, ...prepared]);
  };

  const handleModalPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const isEditable = Boolean(
      target &&
        (['input', 'textarea', 'select'].includes(target.tagName.toLowerCase()) ||
          target.isContentEditable)
    );
    const files = extractClipboardFiles(e.clipboardData, isEditable);
    if (files.length === 0) return;
    e.preventDefault();
    void stageFiles(files, true);
  };

  const requiredMetaFields = metaFields.filter((f) => f.required);
  const optionalMetaFields = metaFields.filter((f) => !f.required);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim() || submitting) return;

    const missing = requiredMetaFields
      .filter((f) => isCreateFieldEmpty(customFieldValues[f.key]))
      .map((f) => f.key);
    if (missing.length > 0) {
      setMissingFieldKeys(missing);
      return;
    }

    const customPayload: Record<string, unknown> = {};
    for (const f of metaFields) {
      const val = customFieldValues[f.key];
      if (!f.required && isCreateFieldEmpty(val)) continue;
      const built =
        f.kind === 'users'
          ? buildJiraFieldUpdatePayload(
              f,
              String(val ?? '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            )
          : buildJiraFieldUpdatePayload(f, val);
      if (built !== undefined && built !== null) {
        customPayload[f.key] = built;
      }
    }

    setSubmitting(true);
    const created = await createIssue({
      projectKey,
      issueType,
      issueTypeId: issueTypeId || undefined,
      summary: summary.trim(),
      descriptionText: descriptionText.trim(),
      priority,
      assigneeAccountId: assigneeAccountId || undefined,
      reporterAccountId: reporterAccountId || undefined,
      sprintId: sprintId || undefined,
      epicKey: epicKey || undefined,
      storyPoints: storyPoints ? Number(storyPoints) : undefined,
      dueDate: dueDate || undefined,
      labels: labelsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      linkedAssetIds,
      requestTypeId: requestTypeId || undefined,
      serviceDeskId: serviceDeskId || undefined,
      customFields: Object.keys(customPayload).length > 0 ? customPayload : undefined,
    });
    if (created && pendingAttachments.length > 0) {
      await addIssueAttachments(created.key, pendingAttachments);
    }
    setSubmitting(false);
    if (created) {
      closeCreateIssueModal();
      openIssue(created.key);
    }
  };

  const renderMetaField = (field: IssueDetailField) => {
    const val = customFieldValues[field.key];
    const hasError = missingFieldKeys.includes(field.key);
    const borderCls = hasError
      ? 'border-rose-500 focus:border-rose-400'
      : 'border-subtle focus:border-accent';
    const updateVal = (next: unknown) => {
      setCustomFieldValues((prev) => ({ ...prev, [field.key]: next }));
      setMissingFieldKeys((prev) => prev.filter((k) => k !== field.key));
    };

    return (
      <div key={field.key}>
        <label className="block text-[11px] font-medium text-txt-muted mb-1">
          {field.name} {field.required && <span className="text-rose-400">*</span>}
        </label>
        {field.kind === 'select' && field.allowedValues ? (
          <select
            value={String(val ?? '')}
            onChange={(e) => updateVal(e.target.value)}
            className={`w-full rounded-lg border bg-surface px-3 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
          >
            <option value="">Select {field.name}...</option>
            {field.allowedValues.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : (field.kind === 'multiselect' || field.kind === 'components') &&
          field.allowedValues ? (
          <div className="flex flex-wrap gap-1.5 rounded-lg border border-subtle bg-surface p-2 max-h-28 overflow-y-auto">
            {field.allowedValues.map((opt) => {
              const currentArr = Array.isArray(val) ? (val as string[]) : [];
              const checked = currentArr.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    updateVal(
                      checked
                        ? currentArr.filter((x) => x !== opt.id)
                        : [...currentArr, opt.id]
                    )
                  }
                  className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                    checked
                      ? 'border-accent bg-accent-subtle text-accent'
                      : 'border-subtle bg-canvas text-txt-secondary hover:text-txt-primary'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        ) : field.kind === 'user' ? (
          <UserPicker
            selectedAccountId={String(val ?? '') || undefined}
            users={users}
            onSearchRemote={workspaceMode === 'live' ? searchRemoteUsers : undefined}
            allowUnassigned={!field.required}
            onSelect={(u) => updateVal(u?.accountId ?? '')}
          />
        ) : field.kind === 'textarea' ? (
          <textarea
            rows={2}
            value={String(val ?? '')}
            onChange={(e) => updateVal(e.target.value)}
            className={`w-full rounded-lg border bg-surface px-3 py-1.5 text-xs text-txt-primary focus:outline-none ${borderCls}`}
          />
        ) : field.kind === 'date' ? (
          <input
            type="date"
            value={String(val ?? '')}
            onChange={(e) => updateVal(e.target.value)}
            className={`w-full rounded-lg border bg-surface px-3 py-1.5 text-xs text-txt-primary focus:outline-none ${borderCls}`}
          />
        ) : field.kind === 'datetime' ? (
          <input
            type="datetime-local"
            value={String(val ?? '')}
            onChange={(e) => updateVal(e.target.value)}
            className={`w-full rounded-lg border bg-surface px-3 py-1.5 text-xs text-txt-primary focus:outline-none ${borderCls}`}
          />
        ) : field.kind === 'number' ? (
          <input
            type="number"
            step="any"
            value={String(val ?? '')}
            onChange={(e) => updateVal(e.target.value)}
            className={`w-full rounded-lg border bg-surface px-3 py-1.5 font-mono text-xs text-txt-primary focus:outline-none ${borderCls}`}
          />
        ) : (
          <input
            type={field.kind === 'url' ? 'url' : 'text'}
            value={String(val ?? '')}
            onChange={(e) => updateVal(e.target.value)}
            className={`w-full rounded-lg border bg-surface px-3 py-1.5 text-xs text-txt-primary focus:outline-none ${borderCls}`}
          />
        )}
        {hasError && (
          <p className="mt-1 text-[10px] text-rose-400">{field.name} is required.</p>
        )}
      </div>
    );
  };

  const issueTypeOptions: Array<{ id?: string; name: IssueTypeName }> =
    metaIssueTypes.length > 0
      ? metaIssueTypes.map((t) => ({ id: t.id, name: t.name }))
      : FALLBACK_ISSUE_TYPES.map((t) => ({ name: t }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={closeCreateIssueModal}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale"
        onClick={(e) => e.stopPropagation()}
        onPaste={handleModalPaste}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <IssueTypeIcon type={issueType} className="h-4 w-4" />
            <h2 className="text-sm font-semibold text-txt-primary">
              {createIssueDefaults.isClone && createIssueDefaults.cloneSourceKey
                ? `Clone ${createIssueDefaults.cloneSourceKey}`
                : 'Create Issue'}
            </h2>
            {(loadingProjectMeta || loadingFieldsMeta) && (
              <span className="inline-flex items-center gap-1 text-[11px] text-txt-muted">
                <Loader2 className="h-3 w-3 animate-spin text-accent" />
                Loading Jira schema
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={closeCreateIssueModal}
            className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Project</label>
              <select
                value={projectKey}
                onChange={(e) => setProjectKey(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                {projects.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.key} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Issue Type</label>
              <select
                value={issueType}
                onChange={(e) => {
                  const nextName = e.target.value as IssueTypeName;
                  setIssueType(nextName);
                  const found = metaIssueTypes.find((t) => t.name === nextName);
                  setIssueTypeId(found?.id ?? '');
                }}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                {issueTypeOptions.map((t) => (
                  <option key={t.id ?? t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {metaRequestTypes.length > 0 && (
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                JSM Request Type
              </label>
              <select
                value={requestTypeId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setRequestTypeId(nextId);
                  const rt = metaRequestTypes.find((r) => r.id === nextId);
                  if (rt) {
                    setServiceDeskId(rt.serviceDeskId);
                    if (rt.issueTypeId) {
                      const matched = metaIssueTypes.find((t) => t.id === rt.issueTypeId);
                      if (matched) {
                        setIssueType(matched.name);
                        setIssueTypeId(matched.id);
                      }
                    }
                  }
                }}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                {metaRequestTypes.map((rt) => (
                  <option key={rt.id} value={rt.id}>
                    {rt.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-txt-muted mb-1">
              Summary <span className="text-rose-400">*</span>
            </label>
            <input
              required
              autoFocus
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Concise, action-oriented issue summary..."
              className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-sm text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-txt-muted mb-1">
              Description (Markdown / ADF)
            </label>
            <textarea
              rows={4}
              value={descriptionText}
              onChange={(e) => setDescriptionText(e.target.value)}
              placeholder="Supports # Headings, - bullet lists, **bold**, and `inline code`..."
              className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none font-sans"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityName)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Assignee</label>
              <UserPicker
                selectedAccountId={assigneeAccountId || undefined}
                users={users}
                allowUnassigned
                unassignedLabel="Unassigned"
                onSearchRemote={workspaceMode === 'live' ? searchRemoteUsers : undefined}
                onSelect={(u) => setAssigneeAccountId(u?.accountId ?? '')}
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Reporter</label>
              <UserPicker
                selectedAccountId={reporterAccountId || undefined}
                selectedUser={
                  users.find((u) => u.accountId === reporterAccountId) ??
                  (currentUser.accountId === reporterAccountId ? currentUser : undefined)
                }
                users={users}
                onSearchRemote={workspaceMode === 'live' ? searchRemoteUsers : undefined}
                onSelect={(u) => setReporterAccountId(u?.accountId ?? '')}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Sprint</label>
              <select
                value={sprintId}
                onChange={(e) => setSprintId(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                <option value="">Backlog</option>
                {sprints
                  .filter((s) => s.state !== 'closed')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Parent Epic</label>
              <select
                value={epicKey}
                onChange={(e) => setEpicKey(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                <option value="">None</option>
                {epics.map((ep) => (
                  <option key={ep.key} value={ep.key}>
                    {ep.key} — {ep.summary.slice(0, 32)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Story Points</label>
              <input
                type="number"
                min={0}
                max={100}
                value={storyPoints}
                onChange={(e) => setStoryPoints(e.target.value)}
                placeholder="e.g. 5"
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Due Date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {requiredMetaFields.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-surface p-3 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                Required Jira Screen Fields
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {requiredMetaFields.map(renderMetaField)}
              </div>
            </div>
          )}

          {optionalMetaFields.length > 0 && (
            <div className="rounded-xl border border-subtle bg-surface/60 p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowOptionalFields((o) => !o)}
                className="flex w-full items-center justify-between text-xs font-medium text-txt-secondary hover:text-txt-primary"
              >
                <span>Show optional Jira fields ({optionalMetaFields.length})</span>
                {showOptionalFields ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
              {showOptionalFields && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {optionalMetaFields.map(renderMetaField)}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-txt-muted mb-1">
              Labels (comma separated)
            </label>
            <input
              value={labelsInput}
              onChange={(e) => setLabelsInput(e.target.value)}
              placeholder="e.g. production, postgres, hotfix"
              className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
            />
          </div>

          {/* Linked Assets Picker */}
          <div className="rounded-xl border border-subtle bg-surface p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-txt-primary">
                <Database className="h-3.5 w-3.5 text-amber-400" />
                <span>Affected CMDB Assets ({linkedAssetIds.length} selected)</span>
              </div>
              <input
                value={assetFilter}
                onChange={(e) => setAssetFilter(e.target.value)}
                placeholder="Filter assets..."
                className="w-44 rounded-md border border-subtle bg-canvas px-2 py-1 text-[11px] text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
              />
            </div>
            <div className="grid max-h-32 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
              {filteredAssets.slice(0, 14).map((asset) => {
                const selected = linkedAssetIds.includes(asset.id);
                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => toggleAsset(asset.id)}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      selected
                        ? 'border-accent bg-accent-subtle text-txt-primary'
                        : 'border-subtle bg-canvas/60 text-txt-secondary hover:bg-hover'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{asset.label}</div>
                      <div className="font-mono text-[10px] text-txt-muted">{asset.objectKey}</div>
                    </div>
                    <AssetStatusBadge status={asset.status} />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Attachments & Screenshots */}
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
              if (dropped.length > 0) void stageFiles(dropped, false);
            }}
            className={`rounded-xl border p-3 space-y-2 transition-colors ${
              draggingFiles ? 'border-accent bg-accent-subtle/20' : 'border-subtle bg-surface'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const selected = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (selected.length > 0) void stageFiles(selected, false);
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-txt-primary">
                <Paperclip className="h-3.5 w-3.5 text-sky-400" />
                <span>Attachments & Screenshots ({pendingAttachments.length})</span>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md border border-subtle bg-canvas px-2.5 py-1 text-[11px] font-medium text-txt-primary hover:border-accent/50 hover:text-accent"
              >
                <Upload className="h-3 w-3" />
                Attach Files
              </button>
            </div>

            {pendingAttachments.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-subtle bg-canvas/40 px-3 py-2.5 text-[11px] text-txt-muted hover:border-accent/50 hover:text-txt-primary"
              >
                <ImageIcon className="h-3.5 w-3.5 text-accent" />
                <span>Drop files, paste a screenshot ({mods.paste}), or click to attach</span>
              </button>
            ) : (
              <div className="flex flex-wrap gap-2">
                {pendingAttachments.map((att, idx) => {
                  const isImg = classifyAttachmentPreviewKind(att.mimeType, att.name) === 'image';
                  return (
                    <div
                      key={`${att.name}-${idx}`}
                      className="flex items-center gap-2 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-[11px]"
                    >
                      {isImg ? (
                        <img
                          src={`data:${att.mimeType};base64,${att.base64}`}
                          alt={att.name}
                          className="h-7 w-7 rounded object-cover border border-subtle"
                        />
                      ) : (
                        <Paperclip className="h-3.5 w-3.5 text-txt-muted shrink-0" />
                      )}
                      <div className="min-w-0 max-w-[160px]">
                        <div className="truncate font-medium text-txt-primary">{att.name}</div>
                        <div className="text-[10px] text-txt-muted">
                          {formatFileSize(att.size ?? 0)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Remove attachment"
                        className="rounded p-0.5 text-txt-muted hover:text-rose-400"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle pt-3">
            <button
              type="button"
              onClick={closeCreateIssueModal}
              className="rounded-lg border border-subtle bg-surface px-4 py-2 text-xs font-medium text-txt-secondary hover:bg-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!summary.trim() || submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {submitting ? 'Creating...' : createIssueDefaults.isClone ? 'Create Clone' : 'Create Issue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
