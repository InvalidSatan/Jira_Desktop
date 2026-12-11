import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Database,
  Edit3,
  ExternalLink,
  GitBranch,
  Link2,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Pin,
  RefreshCw,
  Search,
  Ticket,
  X,
} from 'lucide-react';
import { dataService } from '../../../services/dataService';
import type {
  AssetObject,
  AssetStatus,
  AssetTypeAttributeDef,
} from '../../../shared/types';
import { useAppStore } from '../../../store/useAppStore';
import {
  getDisplaySerial,
  mergeAssetAttributesWithDefs,
} from '../../../utils/assetUtils';
import { formatRelativeTime } from '../../../utils/formatters';
import {
  AssetStatusBadge,
  CriticalityBadge,
  StatusBadge,
  UserAvatar,
} from '../../common/Badges';

interface Props {
  asset: AssetObject;
  onSelectAsset: (id: string) => void;
  embeddedInTab?: boolean;
  onOpenInTab?: () => void;
  onOpenInCmdb?: () => void;
  onCloseTab?: () => void;
}

type CardTab = 'attributes' | 'references' | 'tickets';

export const AssetDetailCard: React.FC<Props> = ({
  asset,
  onSelectAsset,
  embeddedInTab = false,
  onOpenInTab,
  onOpenInCmdb,
  onCloseTab,
}) => {
  const {
    workspaceMode,
    connection,
    assetObjects,
    assetTypeAttributes,
    assetDetailLoading,
    issues,
    users,
    loadAssetDetails,
    saveAssetAttributeValue,
    updateAssetObject,
    openIssue,
    openAssetTab,
    openCreateIssueModal,
  } = useAppStore();

  const [wide, setWide] = useState(false);
  const [tab, setTab] = useState<CardTab>('attributes');
  const [attrFilter, setAttrFilter] = useState('');
  const [showEmpty, setShowEmpty] = useState(true);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedSerial, setCopiedSerial] = useState(false);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(asset.label);

  const [editingAttrId, setEditingAttrId] = useState<string | null>(null);
  const [editValueDraft, setEditValueDraft] = useState('');
  const [editRawDraft, setEditRawDraft] = useState<string | undefined>(undefined);
  const [savingAttrId, setSavingAttrId] = useState<string | null>(null);

  useEffect(() => {
    setTitleDraft(asset.label);
    setEditingTitle(false);
    setEditingAttrId(null);
    setAttrFilter('');
    void loadAssetDetails(asset.id);
  }, [asset.id, loadAssetDetails]);

  const typeDefs = assetTypeAttributes[asset.objectTypeId] ?? [];

  const mergedRows = useMemo(
    () => mergeAssetAttributesWithDefs(asset, typeDefs),
    [asset, typeDefs]
  );

  const visibleRows = useMemo(() => {
    const q = attrFilter.trim().toLowerCase();
    return mergedRows.filter((row) => {
      if (!showEmpty && row.isEmpty) return false;
      if (
        q &&
        !row.def.name.toLowerCase().includes(q) &&
        !row.value.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mergedRows, showEmpty, attrFilter]);

  const populatedCount = mergedRows.filter((r) => !r.isEmpty).length;

  const connectedIssues = useMemo(
    () =>
      issues.filter(
        (i) =>
          asset.connectedIssueKeys.includes(i.key) ||
          i.linkedAssetIds.includes(asset.id)
      ),
    [asset.connectedIssueKeys, asset.id, issues]
  );

  const serial = getDisplaySerial(asset);

  const statusRow = mergedRows.find(
    (r) => r.def.kind === 'status' || r.def.name.toLowerCase() === 'status'
  );
  const statusChoices =
    statusRow?.def.statusOptions && statusRow.def.statusOptions.length > 0
      ? statusRow.def.statusOptions
      : [
          { id: 'Operational', name: 'Operational' },
          { id: 'Degraded', name: 'Degraded' },
          { id: 'Maintenance', name: 'Maintenance' },
          { id: 'Retired', name: 'Retired' },
        ];

  const beginInlineEdit = (
    def: AssetTypeAttributeDef,
    currentVal: string,
    currentRaw?: string
  ) => {
    if (!def.editable) return;
    setEditingAttrId(def.id);
    setEditValueDraft(currentVal);
    setEditRawDraft(currentRaw);
  };

  const commitInlineEdit = async (
    def: AssetTypeAttributeDef,
    overrideDisplay?: string,
    overrideRaw?: string
  ) => {
    const nextDisplay = overrideDisplay !== undefined ? overrideDisplay : editValueDraft;
    const nextRaw = overrideRaw !== undefined ? overrideRaw : editRawDraft;
    setSavingAttrId(def.id);
    await saveAssetAttributeValue(asset.id, def, nextDisplay, nextRaw);
    setSavingAttrId(null);
    setEditingAttrId(null);
  };

  const handleSaveTitle = async () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === asset.label) return;
    const nameDef = typeDefs.find((d) => d.name.toLowerCase() === 'name') ?? {
      id: 'Name',
      objectTypeId: asset.objectTypeId,
      name: 'Name',
      kind: 'text' as const,
      editable: true,
      required: true,
      multiValue: false,
    };
    await saveAssetAttributeValue(asset.id, nameDef, trimmed, trimmed);
  };

  const openInJiraWebUrl =
    workspaceMode === 'live' && connection?.siteUrl
      ? `${connection.siteUrl}/jira/assets/object/${encodeURIComponent(asset.objectKey)}`
      : null;

  return (
    <aside
      className={
        embeddedInTab
          ? 'flex h-full w-full flex-col overflow-hidden bg-sidebar/90'
          : `shrink-0 border-l border-subtle bg-sidebar/90 flex flex-col overflow-hidden transition-all duration-200 ${
              wide ? 'w-[580px] max-w-[48vw]' : 'w-[390px]'
            }`
      }
    >
      {/* Card Header */}
      <div className="border-b border-subtle bg-surface/80 p-4 space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(asset.objectKey);
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 1400);
              }}
              title="Copy Object Key"
              className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent-subtle px-2 py-0.5 font-mono text-xs font-semibold text-accent hover:bg-accent/20"
            >
              <span>{asset.objectKey}</span>
              {copiedKey ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3 opacity-70" />
              )}
            </button>
            <span className="truncate rounded bg-elevated px-2 py-0.5 text-[11px] text-txt-secondary border border-subtle">
              {asset.objectTypeName}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadAssetDetails(asset.id)}
              disabled={assetDetailLoading}
              title="Reload full attributes from Jira"
              className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-muted hover:text-txt-primary"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${assetDetailLoading ? 'animate-spin text-accent' : ''}`}
              />
            </button>
            {openInJiraWebUrl && (
              <button
                type="button"
                onClick={() => void dataService.openExternal(openInJiraWebUrl)}
                title="Open Object in Jira Web"
                className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-muted hover:text-txt-primary"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}
            {embeddedInTab ? (
              <>
                {onOpenInCmdb && (
                  <button
                    type="button"
                    onClick={onOpenInCmdb}
                    title="View this object in Assets CMDB"
                    className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-secondary hover:border-accent/40 hover:text-txt-primary"
                  >
                    <Database className="h-3 w-3 text-amber-400" />
                    <span>View in CMDB</span>
                  </button>
                )}
                {onCloseTab && (
                  <button
                    type="button"
                    onClick={onCloseTab}
                    title="Close tab (Ctrl+W)"
                    className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-muted hover:text-txt-primary"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => (onOpenInTab ? onOpenInTab() : openAssetTab(asset.id))}
                  title="Open this asset in its own top tab alongside tickets"
                  className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-txt-secondary hover:border-accent/40 hover:text-txt-primary"
                >
                  <Pin className="h-3 w-3 text-accent" />
                  <span>Tab</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWide((w) => !w)}
                  title={wide ? 'Standard card width' : 'Expand asset card'}
                  className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-muted hover:text-txt-primary"
                >
                  {wide ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Inline Editable Title */}
        <div>
          {editingTitle ? (
            <div className="flex items-center gap-1.5">
              <input
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                className="flex-1 rounded-lg border border-accent bg-canvas px-2.5 py-1 text-sm font-semibold text-txt-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSaveTitle()}
                className="rounded-md bg-accent px-2 py-1 text-xs font-semibold text-white"
              >
                Save
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(asset.label);
                setEditingTitle(true);
              }}
              title="Click to edit Name inline"
              className="group flex w-full items-start justify-between gap-2 rounded-lg p-1 -m-1 text-left hover:bg-hover/60 transition-colors"
            >
              <h2 className="text-base font-semibold text-txt-primary leading-snug group-hover:text-accent">
                {asset.label}
              </h2>
              <Edit3 className="h-3.5 w-3.5 mt-1 shrink-0 text-txt-muted opacity-0 group-hover:opacity-100" />
            </button>
          )}
        </div>

        {/* Status + Criticality + Owner Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <select
              value={statusRow?.value || asset.status}
              onChange={(e) => {
                const chosenName = e.target.value;
                const matchedChoice = statusChoices.find((c) => c.name === chosenName);
                if (statusRow) {
                  void saveAssetAttributeValue(
                    asset.id,
                    statusRow.def,
                    chosenName,
                    matchedChoice?.id ?? chosenName
                  );
                } else {
                  void updateAssetObject(asset.id, { status: chosenName as AssetStatus });
                }
              }}
              className="rounded-lg border border-subtle bg-canvas px-2 py-1 text-xs font-medium text-txt-primary focus:border-accent focus:outline-none"
            >
              {!statusChoices.some((c) => c.name === (statusRow?.value || asset.status)) && (
                <option value={statusRow?.value || asset.status}>
                  {statusRow?.value || asset.status}
                </option>
              )}
              {statusChoices.map((opt) => (
                <option key={opt.id} value={opt.name}>
                  {opt.name}
                </option>
              ))}
            </select>
            <CriticalityBadge criticality={asset.criticality} />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-txt-muted">
            <UserAvatar user={asset.owner} size="xs" showName />
            <span>· {formatRelativeTime(asset.updated)}</span>
          </div>
        </div>

        {/* Highlighted Copyable Serial Number */}
        {serial && (
          <div className="flex items-center justify-between rounded-lg border border-accent/30 bg-accent-subtle/45 px-2.5 py-1.5">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-txt-muted">
                Serial Number
              </div>
              <div className="truncate font-mono text-xs font-semibold text-txt-primary">
                {serial}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(serial);
                setCopiedSerial(true);
                setTimeout(() => setCopiedSerial(false), 1400);
              }}
              title="Copy Serial Number"
              className="rounded p-1 text-accent hover:bg-hover"
            >
              {copiedSerial ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        )}

        {/* Card Section Tabs */}
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-subtle bg-canvas p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setTab('attributes')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition-colors ${
              tab === 'attributes'
                ? 'bg-accent text-white'
                : 'text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <Database className="h-3 w-3" />
            Attributes ({populatedCount}/{mergedRows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('references')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition-colors ${
              tab === 'references'
                ? 'bg-accent text-white'
                : 'text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <GitBranch className="h-3 w-3" />
            Refs ({asset.references.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('tickets')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition-colors ${
              tab === 'tickets'
                ? 'bg-accent text-white'
                : 'text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <Ticket className="h-3 w-3" />
            Issues ({connectedIssues.length || asset.connectedIssueKeys.length})
          </button>
        </div>
      </div>

      {/* Card Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {tab === 'attributes' && (
          <>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2 h-3 w-3 text-txt-muted" />
                <input
                  value={attrFilter}
                  onChange={(e) => setAttrFilter(e.target.value)}
                  placeholder="Filter attributes..."
                  className="w-full rounded-lg border border-subtle bg-canvas pl-7 pr-2.5 py-1 text-[11px] text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-txt-secondary cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showEmpty}
                  onChange={(e) => setShowEmpty(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                />
                Show empty
              </label>
            </div>

            {assetDetailLoading && mergedRows.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-txt-muted">
                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                Loading object attributes...
              </div>
            ) : visibleRows.length === 0 ? (
              <p className="py-6 text-center text-xs text-txt-muted">
                No attributes match your filter.
              </p>
            ) : (
              <div
                className={
                  embeddedInTab
                    ? 'grid grid-cols-1 lg:grid-cols-2 gap-2.5'
                    : 'divide-y divide-white/[0.06] rounded-xl border border-subtle bg-surface overflow-hidden'
                }
              >
                {visibleRows.map((row) => {
                  const isEditing = editingAttrId === row.def.id;
                  const isSaving = savingAttrId === row.def.id;

                  return (
                    <div
                      key={`${row.def.id}-${row.def.name}`}
                      className={
                        embeddedInTab
                          ? 'rounded-xl border border-subtle bg-surface px-3.5 py-2.5'
                          : 'px-3 py-2.5'
                      }
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="flex items-center gap-1 text-[11px] font-medium text-txt-muted">
                          <span>{row.def.name}</span>
                          {row.def.required && <span className="text-rose-400">*</span>}
                          {!row.def.editable && (
                            <span title="System read-only attribute">
                              <Lock className="h-2.5 w-2.5 text-txt-muted" />
                            </span>
                          )}
                        </span>
                        <span className="rounded bg-canvas px-1.5 py-0.2 font-mono text-[9px] uppercase text-txt-muted border border-subtle">
                          {row.def.kind}
                        </span>
                      </div>

                      {isEditing ? (
                        <div className="space-y-1.5">
                          {row.def.kind === 'boolean' ? (
                            <div className="flex items-center gap-1.5">
                              {['true', 'false'].map((boolVal) => (
                                <button
                                  key={boolVal}
                                  type="button"
                                  onClick={() =>
                                    void commitInlineEdit(
                                      row.def,
                                      boolVal === 'true' ? 'Yes' : 'No',
                                      boolVal
                                    )
                                  }
                                  className="rounded-lg border border-subtle bg-canvas px-3 py-1 text-xs font-medium text-txt-primary hover:border-accent hover:text-accent"
                                >
                                  {boolVal === 'true' ? 'Yes (true)' : 'No (false)'}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => setEditingAttrId(null)}
                                className="ml-auto rounded px-2 py-1 text-[11px] text-txt-muted hover:text-txt-primary"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : row.def.kind === 'select' && row.def.options?.length ? (
                            <select
                              autoFocus
                              value={editValueDraft}
                              onChange={(e) => {
                                setEditValueDraft(e.target.value);
                                void commitInlineEdit(row.def, e.target.value, e.target.value);
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
                            >
                              <option value="">— Clear —</option>
                              {row.def.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : row.def.kind === 'status' ? (
                            <select
                              autoFocus
                              value={editValueDraft}
                              onChange={(e) => {
                                const val = e.target.value;
                                const st = statusChoices.find((s) => s.name === val);
                                void commitInlineEdit(row.def, val, st?.id ?? val);
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
                            >
                              {statusChoices.map((st) => (
                                <option key={st.id} value={st.name}>
                                  {st.name}
                                </option>
                              ))}
                            </select>
                          ) : row.def.kind === 'user' ? (
                            <select
                              autoFocus
                              value={editRawDraft ?? ''}
                              onChange={(e) => {
                                const u = users.find((x) => x.accountId === e.target.value);
                                void commitInlineEdit(
                                  row.def,
                                  u ? u.displayName : '',
                                  u ? u.accountId : ''
                                );
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
                            >
                              <option value="">Unassigned</option>
                              {users.map((u) => (
                                <option key={u.accountId} value={u.accountId}>
                                  {u.displayName}
                                </option>
                              ))}
                            </select>
                          ) : row.def.kind === 'reference' ? (
                            <select
                              autoFocus
                              value={editRawDraft ?? row.refObjectId ?? ''}
                              onChange={(e) => {
                                const target = assetObjects.find((o) => o.id === e.target.value);
                                void commitInlineEdit(
                                  row.def,
                                  target ? target.label : '',
                                  target ? target.id : ''
                                );
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
                            >
                              <option value="">None</option>
                              {assetObjects
                                .filter(
                                  (o) =>
                                    !row.def.referenceObjectTypeId ||
                                    o.objectTypeId === row.def.referenceObjectTypeId
                                )
                                .concat(
                                  assetObjects.filter(
                                    (o) =>
                                      Boolean(row.def.referenceObjectTypeId) &&
                                      o.objectTypeId !== row.def.referenceObjectTypeId
                                  )
                                )
                                .slice(0, 60)
                                .map((o) => (
                                  <option key={o.id} value={o.id}>
                                    {o.objectKey} — {o.label}
                                  </option>
                                ))}
                            </select>
                          ) : row.def.kind === 'textarea' ? (
                            <textarea
                              autoFocus
                              rows={3}
                              value={editValueDraft}
                              onChange={(e) => setEditValueDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setEditingAttrId(null);
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
                            />
                          ) : (
                            <input
                              autoFocus
                              type={
                                row.def.kind === 'date'
                                  ? 'date'
                                  : row.def.kind === 'number'
                                  ? 'number'
                                  : row.def.kind === 'url'
                                  ? 'url'
                                  : row.def.kind === 'email'
                                  ? 'email'
                                  : 'text'
                              }
                              value={editValueDraft}
                              onChange={(e) => setEditValueDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void commitInlineEdit(row.def);
                                if (e.key === 'Escape') setEditingAttrId(null);
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
                            />
                          )}

                          {row.def.kind !== 'boolean' && (
                            <div className="flex items-center justify-end gap-1.5">
                              {!row.def.required && !row.isEmpty && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => void commitInlineEdit(row.def, '', '')}
                                  className="mr-auto text-[11px] text-rose-400 hover:underline"
                                >
                                  Clear
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setEditingAttrId(null)}
                                className="rounded-md border border-subtle px-2 py-0.5 text-[11px] text-txt-muted hover:text-txt-primary"
                              >
                                <X className="inline h-3 w-3 mr-0.5" />
                                Cancel
                              </button>
                              {row.def.kind !== 'select' &&
                                row.def.kind !== 'status' &&
                                row.def.kind !== 'user' &&
                                row.def.kind !== 'reference' && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => void commitInlineEdit(row.def)}
                                    className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                                  >
                                    {isSaving ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Check className="h-3 w-3" />
                                    )}
                                    Save
                                  </button>
                                )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="group flex items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={!row.def.editable}
                            onClick={() =>
                              beginInlineEdit(row.def, row.value, row.rawValue ?? row.refObjectId)
                            }
                            className={`flex-1 min-w-0 text-left rounded-md px-1.5 py-1 -mx-1.5 transition-colors ${
                              row.def.editable
                                ? 'hover:bg-hover cursor-pointer'
                                : 'cursor-default'
                            }`}
                          >
                            {row.isEmpty ? (
                              <span className="text-xs italic text-txt-muted group-hover:text-accent">
                                {row.def.editable ? 'Add value...' : '—'}
                              </span>
                            ) : row.def.kind === 'status' ? (
                              <AssetStatusBadge
                                status={
                                  row.value === 'Degraded' ||
                                  row.value === 'Maintenance' ||
                                  row.value === 'Retired'
                                    ? row.value
                                    : 'Operational'
                                }
                              />
                            ) : row.def.kind === 'reference' && row.refObjectId ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
                                <Link2 className="h-3 w-3" />
                                {row.value}
                              </span>
                            ) : (
                              <span className="block break-words text-xs font-medium text-txt-primary">
                                {row.value}
                              </span>
                            )}
                          </button>

                          {row.def.kind === 'url' && !row.isEmpty && (
                            <button
                              type="button"
                              onClick={() => void dataService.openExternal(row.value)}
                              title="Open URL"
                              className="rounded p-1 text-txt-muted hover:text-accent shrink-0"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}

                          {row.def.editable && (
                            <button
                              type="button"
                              onClick={() =>
                                beginInlineEdit(row.def, row.value, row.rawValue ?? row.refObjectId)
                              }
                              title={`Edit ${row.def.name}`}
                              className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-accent shrink-0"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'references' && (
          <div className="space-y-2">
            {asset.references.length === 0 ? (
              <p className="py-8 text-center text-xs text-txt-muted">
                No upstream or downstream object references.
              </p>
            ) : (
              asset.references.map((ref, idx) => {
                const target = assetObjects.find((o) => o.id === ref.targetObjectId);
                if (!target) return null;
                return (
                  <button
                    key={`${ref.targetObjectId}-${idx}`}
                    type="button"
                    onClick={() => onSelectAsset(target.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-subtle bg-surface px-3 py-2.5 text-left hover:border-accent/40 transition-colors"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-[10px] uppercase tracking-wider text-txt-muted">
                        {ref.direction === 'outbound'
                          ? `→ ${ref.label}`
                          : `← ${ref.label} (Impacted)`}
                      </div>
                      <div className="truncate text-xs font-medium text-txt-primary mt-0.5">
                        <span className="font-mono text-accent mr-1.5">{target.objectKey}</span>
                        {target.label}
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-txt-muted shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        )}

        {tab === 'tickets' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-txt-secondary">
                Linked Jira Incidents & Changes
              </span>
              <button
                type="button"
                onClick={() =>
                  openCreateIssueModal({
                    projectKey: 'ITSD',
                    issueType: 'Incident',
                    linkedAssetIds: [asset.id],
                  })
                }
                className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-hover"
              >
                + Log Incident
              </button>
            </div>

            {connectedIssues.length === 0 && asset.connectedIssueKeys.length === 0 ? (
              <p className="py-8 text-center text-xs text-txt-muted">
                No Jira issues linked to this asset.
              </p>
            ) : connectedIssues.length > 0 ? (
              <div className="space-y-2">
                {connectedIssues.map((iss) => (
                  <button
                    key={iss.key}
                    type="button"
                    onClick={() => openIssue(iss.key)}
                    className="w-full rounded-xl border border-subtle bg-surface p-3 text-left hover:border-accent/40 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-accent">
                        {iss.key}
                      </span>
                      <StatusBadge status={iss.status} compact />
                    </div>
                    <div className="mt-1 text-xs font-medium text-txt-primary">
                      {iss.summary}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {asset.connectedIssueKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => openIssue(k)}
                    className="rounded-lg border border-subtle bg-surface px-2.5 py-1 font-mono text-xs text-accent hover:border-accent/40"
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
