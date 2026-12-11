import React, { useEffect, useState } from 'react';
import { Database, Plus, X } from 'lucide-react';
import type { IssueTypeName, PriorityName } from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import { AssetStatusBadge, IssueTypeIcon } from './Badges';

const ISSUE_TYPES: IssueTypeName[] = [
  'Story',
  'Task',
  'Bug',
  'Incident',
  'Service Request',
  'Change',
  'Epic',
];

const PRIORITIES: PriorityName[] = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];

export const CreateIssueModal: React.FC = () => {
  const {
    createIssueModalOpen,
    createIssueDefaults,
    closeCreateIssueModal,
    projects,
    users,
    sprints,
    issues,
    assetObjects,
    createIssue,
    openIssue,
  } = useAppStore();

  const [projectKey, setProjectKey] = useState('PLAT');
  const [issueType, setIssueType] = useState<IssueTypeName>('Story');
  const [summary, setSummary] = useState('');
  const [descriptionText, setDescriptionText] = useState('');
  const [priority, setPriority] = useState<PriorityName>('High');
  const [assigneeAccountId, setAssigneeAccountId] = useState('');
  const [sprintId, setSprintId] = useState('');
  const [epicKey, setEpicKey] = useState('');
  const [storyPoints, setStoryPoints] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [labelsInput, setLabelsInput] = useState('');
  const [linkedAssetIds, setLinkedAssetIds] = useState<string[]>([]);
  const [assetFilter, setAssetFilter] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const epics = issues.filter((i) => i.issueType === 'Epic');

  useEffect(() => {
    if (!createIssueModalOpen) return;
    setProjectKey(createIssueDefaults.projectKey ?? projects[0]?.key ?? 'PLAT');
    setIssueType(createIssueDefaults.issueType ?? 'Story');
    setSprintId(createIssueDefaults.sprintId ?? '');
    setEpicKey(createIssueDefaults.epicKey ?? '');
    setLinkedAssetIds(createIssueDefaults.linkedAssetIds ?? []);
    setSummary('');
    setDescriptionText('');
    setPriority('High');
    setAssigneeAccountId('');
    setStoryPoints('');
    setDueDate('');
    setLabelsInput('');
    setAssetFilter('');
  }, [createIssueModalOpen, createIssueDefaults, projects]);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim() || submitting) return;
    setSubmitting(true);
    const created = await createIssue({
      projectKey,
      issueType,
      summary: summary.trim(),
      descriptionText: descriptionText.trim(),
      priority,
      assigneeAccountId: assigneeAccountId || undefined,
      sprintId: sprintId || undefined,
      epicKey: epicKey || undefined,
      storyPoints: storyPoints ? Number(storyPoints) : undefined,
      dueDate: dueDate || undefined,
      labels: labelsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      linkedAssetIds,
    });
    setSubmitting(false);
    if (created) {
      closeCreateIssueModal();
      openIssue(created.key);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={closeCreateIssueModal}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <IssueTypeIcon type={issueType} className="h-4 w-4" />
            <h2 className="text-sm font-semibold text-txt-primary">Create Issue</h2>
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
                onChange={(e) => setIssueType(e.target.value as IssueTypeName)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                {ISSUE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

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

          <div className="grid grid-cols-3 gap-3">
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
              <select
                value={assigneeAccountId}
                onChange={(e) => setAssigneeAccountId(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              >
                <option value="">Unassigned</option>
                {users.map((u) => (
                  <option key={u.accountId} value={u.accountId}>
                    {u.displayName}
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
          </div>

          <div className="grid grid-cols-3 gap-3">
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
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Due Date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
              />
            </div>
          </div>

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
              {submitting ? 'Creating...' : 'Create Issue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
