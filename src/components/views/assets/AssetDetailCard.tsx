import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  AssetReferenceOption,
  AssetStatus,
  AssetTypeAttributeDef,
} from '../../../shared/types';
import { useAppStore } from '../../../store/useAppStore';
import {
  getDisplaySerial,
  getInitialAssetAttributeDraft,
  mergeAssetAttributesWithDefs,
  mergeReferenceOptions,
  resolveAssetAttributeSubmitPayload,
  type MergedAssetAttributeRow,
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
    loadAssetReferenceOptions,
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
  const [editUserAccountId, setEditUserAccountId] = useState('');
  const [savingAttrId, setSavingAttrId] = useState<string | null>(null);

  const [editRefSelection, setEditRefSelection] = useState<AssetReferenceOption[]>([]);
  const [refSearchQuery, setRefSearchQuery] = useState('');
  const [refOptions, setRefOptions] = useState<AssetReferenceOption[]>([]);
  const [refOptionsTotal, setRefOptionsTotal] = useState(0);
  const [refOptionsIsLast, setRefOptionsIsLast] = useState(true);
  const [refOptionsLoading, setRefOptionsLoading] = useState(false);
  const [refOptionsError, setRefOptionsError] = useState<string | null>(null);
  const refFetchSeqRef = useRef(0);
  const didServerRefSearchRef = useRef(false);

  useEffect(() => {
    refFetchSeqRef.current += 1;
    didServerRefSearchRef.current = false;
    setTitleDraft(asset.label);
    setEditingTitle(false);
    setEditingAttrId(null);
    setEditUserAccountId('');
    setAttrFilter('');
    setEditRefSelection([]);
    setRefSearchQuery('');
    setRefOptions([]);
    setRefOptionsTotal(0);
    setRefOptionsIsLast(true);
    setRefOptionsLoading(false);
    setRefOptionsError(null);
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

  const fetchReferenceChoices = useCallback(
    async (def: AssetTypeAttributeDef, query: string) => {
      const seq = ++refFetchSeqRef.current;
      setRefOptionsLoading(true);
      setRefOptionsError(null);

      const res = await loadAssetReferenceOptions(def, query, asset.schemaId);
      if (seq !== refFetchSeqRef.current) return;

      setRefOptionsLoading(false);
      if (!res.ok) {
        setRefOptionsError(res.error ?? 'Failed to load linked objects.');
        return;
      }
      setRefOptions(res.options);
      setRefOptionsTotal(res.total);
      setRefOptionsIsLast(res.isLast);
    },
    [asset.schemaId, loadAssetReferenceOptions]
  );

  const activeEditingRow = useMemo(
    () => (editingAttrId ? mergedRows.find((r) => r.def.id === editingAttrId) ?? null : null),
    [editingAttrId, mergedRows]
  );

  const mergedRefOptions = useMemo(
    () => mergeReferenceOptions([refOptions, editRefSelection]),
    [refOptions, editRefSelection]
  );

  const displayedRefOptions = useMemo(() => {
    const q = refSearchQuery.trim().toLowerCase();
    const filtered = q
      ? mergedRefOptions.filter(
          (opt) =>
            opt.label.toLowerCase().includes(q) ||
            opt.objectKey.toLowerCase().includes(q) ||
            (opt.objectTypeName?.toLowerCase().includes(q) ?? false)
        )
      : mergedRefOptions;
    if (refOptionsIsLast) {
      return [...filtered].sort((a, b) => a.label.localeCompare(b.label));
    }
    return filtered;
  }, [mergedRefOptions, refSearchQuery, refOptionsIsLast]);

  useEffect(() => {
    if (!activeEditingRow || activeEditingRow.def.kind !== 'reference') return;
    if (workspaceMode !== 'live') return;

    const q = refSearchQuery.trim();
    if (!q) {
      if (didServerRefSearchRef.current) {
        didServerRefSearchRef.current = false;
        void fetchReferenceChoices(activeEditingRow.def, '');
      }
      return;
    }

    const lowerQ = q.toLowerCase();
    const hasLocalMatches = refOptions.some(
      (opt) =>
        opt.label.toLowerCase().includes(lowerQ) ||
        opt.objectKey.toLowerCase().includes(lowerQ) ||
        (opt.objectTypeName?.toLowerCase().includes(lowerQ) ?? false)
    );

    if (!refOptionsIsLast || !hasLocalMatches) {
      const timer = window.setTimeout(() => {
        didServerRefSearchRef.current = true;
        void fetchReferenceChoices(activeEditingRow.def, q);
      }, 280);
      return () => window.clearTimeout(timer);
    }
  }, [
    activeEditingRow,
    workspaceMode,
    refSearchQuery,
    refOptions,
    refOptionsIsLast,
    fetchReferenceChoices,
  ]);

  const beginInlineEdit = (row: MergedAssetAttributeRow) => {
    const { def } = row;
    if (!def.editable) return;
    setEditingAttrId(def.id);
    setEditValueDraft(getInitialAssetAttributeDraft(row));
    setEditUserAccountId(def.kind === 'user' ? row.rawValue ?? '' : '');

    if (def.kind === 'reference') {
      let initialSelection: AssetReferenceOption[] = [];
      if (row.refObjects && row.refObjects.length > 0) {
        initialSelection = row.refObjects;
      } else if (row.refObjectId) {
        const existingObj = assetObjects.find((o) => o.id === row.refObjectId);
        initialSelection = [
          existingObj
            ? {
                id: existingObj.id,
                objectKey: existingObj.objectKey,
                label: existingObj.label,
                objectTypeId: existingObj.objectTypeId,
                objectTypeName: existingObj.objectTypeName,
                schemaId: existingObj.schemaId,
              }
            : {
                id: row.refObjectId,
                objectKey: `#${row.refObjectId}`,
                label: row.value || row.refObjectId,
              },
        ];
      }
      didServerRefSearchRef.current = false;
      setEditRefSelection(initialSelection);
      setRefSearchQuery('');
      setRefOptions([]);
      setRefOptionsTotal(0);
      setRefOptionsIsLast(true);
      setRefOptionsError(null);
      void fetchReferenceChoices(def, '');
    }
  };

  const commitInlineEdit = async (
    def: AssetTypeAttributeDef,
    overrideDisplay?: string,
    overrideRaw?: string,
    extra?: { rawValues?: string[]; refObjects?: AssetReferenceOption[] }
  ) => {
    const submitted = resolveAssetAttributeSubmitPayload(def, editValueDraft);
    const nextDisplay = overrideDisplay !== undefined ? overrideDisplay : submitted.displayValue;
    const nextRaw =
      overrideRaw !== undefined
        ? overrideRaw
        : overrideDisplay !== undefined
        ? overrideDisplay
        : submitted.rawValue;
    setSavingAttrId(def.id);
    try {
      const ok = await saveAssetAttributeValue(asset.id, def, nextDisplay, nextRaw, extra);
      if (ok) {
        setEditingAttrId(null);
      }
    } finally {
      setSavingAttrId(null);
    }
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
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setEditingTitle(false);
                  }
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
                              value={editUserAccountId}
                              onChange={(e) => {
                                setEditUserAccountId(e.target.value);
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
                            <div className="space-y-1.5">
                              {row.def.multiValue && editRefSelection.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {editRefSelection.map((sel) => (
                                    <span
                                      key={sel.id}
                                      className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent-subtle px-1.5 py-0.5 text-[11px] font-medium text-accent"
                                    >
                                      <span className="font-mono text-[10px] opacity-80">
                                        {sel.objectKey}
                                      </span>
                                      <span className="truncate max-w-[140px]">{sel.label}</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditRefSelection((prev) =>
                                            prev.filter((x) => x.id !== sel.id)
                                          )
                                        }
                                        title={`Remove ${sel.label}`}
                                        className="rounded hover:text-txt-primary"
                                      >
                                        <X className="h-2.5 w-2.5" />
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="relative">
                                <Search className="absolute left-2.5 top-2 h-3 w-3 text-txt-muted" />
                                <input
                                  autoFocus
                                  value={refSearchQuery}
                                  onChange={(e) => setRefSearchQuery(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      e.stopPropagation();
                                      refFetchSeqRef.current += 1;
                                      setEditingAttrId(null);
                                    }
                                  }}
                                  placeholder={`Search ${
                                    row.def.referenceObjectTypeName || row.def.name
                                  }...`}
                                  className="w-full rounded-lg border border-accent bg-canvas pl-7 pr-7 py-1.5 text-xs text-txt-primary placeholder:text-txt-muted focus:outline-none"
                                />
                                {refOptionsLoading ? (
                                  <Loader2 className="absolute right-2.5 top-2 h-3 w-3 animate-spin text-accent" />
                                ) : (
                                  refSearchQuery && (
                                    <button
                                      type="button"
                                      onClick={() => setRefSearchQuery('')}
                                      title="Clear filter"
                                      className="absolute right-2 top-1.5 rounded p-0.5 text-txt-muted hover:text-txt-primary"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  )
                                )}
                              </div>

                              <div className="max-h-52 overflow-y-auto rounded-lg border border-subtle bg-canvas divide-y divide-white/[0.04]">
                                {refOptionsLoading && displayedRefOptions.length === 0 ? (
                                  <div className="flex items-center justify-center gap-2 py-4 text-[11px] text-txt-muted">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                                    Loading {row.def.referenceObjectTypeName || row.def.name}...
                                  </div>
                                ) : refOptionsError && displayedRefOptions.length === 0 ? (
                                  <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-[11px] text-rose-400">
                                    <span className="truncate" title={refOptionsError}>
                                      {refOptionsError}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void fetchReferenceChoices(
                                          row.def,
                                          refSearchQuery.trim()
                                        )
                                      }
                                      className="shrink-0 rounded border border-rose-400/40 px-2 py-0.5 text-[10px] font-medium hover:bg-rose-500/10"
                                    >
                                      Retry
                                    </button>
                                  </div>
                                ) : !refOptionsLoading && displayedRefOptions.length === 0 ? (
                                  <div className="py-3 text-center text-[11px] text-txt-muted">
                                    {refSearchQuery.trim()
                                      ? `No matches for "${refSearchQuery.trim()}"`
                                      : `No ${
                                          row.def.referenceObjectTypeName || row.def.name
                                        } objects found`}
                                  </div>
                                ) : (
                                  displayedRefOptions.map((opt) => {
                                    const isSelected = editRefSelection.some(
                                      (s) => s.id === opt.id
                                    );
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        disabled={isSaving}
                                        onClick={() => {
                                          if (row.def.multiValue) {
                                            setEditRefSelection((prev) =>
                                              prev.some((s) => s.id === opt.id)
                                                ? prev.filter((s) => s.id !== opt.id)
                                                : [...prev, opt]
                                            );
                                          } else {
                                            void commitInlineEdit(row.def, opt.label, opt.id, {
                                              rawValues: [opt.id],
                                              refObjects: [opt],
                                            });
                                          }
                                        }}
                                        className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                                          isSelected
                                            ? 'bg-accent-subtle text-txt-primary'
                                            : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                                        }`}
                                      >
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-1.5">
                                            <span className="font-mono text-[10px] font-semibold text-accent shrink-0">
                                              {opt.objectKey}
                                            </span>
                                            <span className="truncate font-medium text-txt-primary">
                                              {opt.label}
                                            </span>
                                          </div>
                                          {opt.objectTypeName &&
                                            opt.objectTypeName !==
                                              row.def.referenceObjectTypeName && (
                                              <div className="text-[10px] text-txt-muted truncate">
                                                {opt.objectTypeName}
                                              </div>
                                            )}
                                        </div>
                                        {isSelected && (
                                          <Check className="h-3.5 w-3.5 text-accent shrink-0" />
                                        )}
                                      </button>
                                    );
                                  })
                                )}
                              </div>

                              {!refOptionsIsLast && refOptionsTotal > refOptions.length && (
                                <div className="text-[10px] text-txt-muted px-0.5">
                                  Showing {refOptions.length} of{' '}
                                  {refOptionsTotal.toLocaleString()} · Type to search all in Jira
                                </div>
                              )}
                            </div>
                          ) : row.def.kind === 'textarea' ? (
                            <textarea
                              autoFocus
                              disabled={isSaving}
                              rows={3}
                              value={editValueDraft}
                              onChange={(e) => setEditValueDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isSaving) {
                                  e.preventDefault();
                                  void commitInlineEdit(row.def);
                                }
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setEditingAttrId(null);
                                }
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none disabled:opacity-60"
                            />
                          ) : (
                            <input
                              autoFocus
                              disabled={isSaving}
                              type={
                                row.def.kind === 'date'
                                  ? 'date'
                                  : row.def.kind === 'datetime'
                                  ? 'datetime-local'
                                  : row.def.kind === 'number'
                                  ? 'number'
                                  : row.def.kind === 'url'
                                  ? 'url'
                                  : row.def.kind === 'email'
                                  ? 'email'
                                  : 'text'
                              }
                              step={row.def.kind === 'number' ? 'any' : undefined}
                              value={editValueDraft}
                              onChange={(e) => setEditValueDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !isSaving) {
                                  e.preventDefault();
                                  void commitInlineEdit(row.def);
                                }
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setEditingAttrId(null);
                                }
                              }}
                              className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none disabled:opacity-60"
                            />
                          )}

                          {row.def.kind !== 'boolean' && (
                            <div className="flex items-center justify-end gap-1.5">
                              {!row.def.required &&
                                (row.def.kind === 'reference'
                                  ? editRefSelection.length > 0 || !row.isEmpty
                                  : !row.isEmpty) && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() =>
                                      row.def.kind === 'reference'
                                        ? void commitInlineEdit(row.def, '', '', {
                                            rawValues: [],
                                            refObjects: [],
                                          })
                                        : void commitInlineEdit(row.def, '', '')
                                    }
                                    className="mr-auto text-[11px] text-rose-400 hover:underline"
                                  >
                                    Clear
                                  </button>
                                )}
                              <button
                                type="button"
                                onClick={() => {
                                  refFetchSeqRef.current += 1;
                                  setEditingAttrId(null);
                                }}
                                className="rounded-md border border-subtle px-2 py-0.5 text-[11px] text-txt-muted hover:text-txt-primary"
                              >
                                <X className="inline h-3 w-3 mr-0.5" />
                                Cancel
                              </button>
                              {((!(row.def.kind === 'select' && row.def.options?.length) &&
                                row.def.kind !== 'status' &&
                                row.def.kind !== 'user' &&
                                row.def.kind !== 'reference') ||
                                (row.def.kind === 'reference' && row.def.multiValue)) && (
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => {
                                    if (row.def.kind === 'reference') {
                                      void commitInlineEdit(
                                        row.def,
                                        editRefSelection.map((o) => o.label).join(', '),
                                        editRefSelection[0]?.id ?? '',
                                        {
                                          rawValues: editRefSelection.map((o) => o.id),
                                          refObjects: editRefSelection,
                                        }
                                      );
                                    } else {
                                      void commitInlineEdit(row.def);
                                    }
                                  }}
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
                            onClick={() => beginInlineEdit(row)}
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
                            ) : row.def.kind === 'reference' &&
                              ((row.refObjects && row.refObjects.length > 0) ||
                                row.refObjectId) ? (
                              row.refObjects && row.refObjects.length > 1 ? (
                                <span className="flex flex-wrap gap-1">
                                  {row.refObjects.map((refObj) => (
                                    <span
                                      key={refObj.id}
                                      className="inline-flex items-center gap-1 rounded bg-accent-subtle/60 px-1.5 py-0.5 text-[11px] font-medium text-accent"
                                    >
                                      <Link2 className="h-2.5 w-2.5 shrink-0" />
                                      <span>{refObj.label}</span>
                                    </span>
                                  ))}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
                                  <Link2 className="h-3 w-3 shrink-0" />
                                  <span>{row.value}</span>
                                </span>
                              )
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
                              onClick={() => beginInlineEdit(row)}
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
                const displayKey = target?.objectKey ?? ref.targetKey ?? `#${ref.targetObjectId}`;
                const displayLabel = target?.label ?? ref.targetLabel ?? ref.targetObjectId;
                return target ? (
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
                        <span className="font-mono text-accent mr-1.5">{displayKey}</span>
                        {displayLabel}
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-txt-muted shrink-0" />
                  </button>
                ) : (
                  <div
                    key={`${ref.targetObjectId}-${idx}`}
                    className="flex w-full items-center justify-between rounded-xl border border-subtle bg-surface px-3 py-2.5 text-left"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-[10px] uppercase tracking-wider text-txt-muted">
                        {ref.direction === 'outbound'
                          ? `→ ${ref.label}`
                          : `← ${ref.label} (Impacted)`}
                      </div>
                      <div className="truncate text-xs font-medium text-txt-primary mt-0.5">
                        <span className="font-mono text-accent mr-1.5">{displayKey}</span>
                        {displayLabel}
                      </div>
                    </div>
                    <Link2 className="h-3.5 w-3.5 text-txt-muted shrink-0" />
                  </div>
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
