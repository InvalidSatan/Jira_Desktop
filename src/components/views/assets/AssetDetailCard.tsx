import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Database,
  Edit3,
  ExternalLink,
  GitBranch,
  History,
  Link2,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Paperclip,
  Pin,
  RefreshCw,
  Search,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { dataService } from '../../../services/dataService';
import { formatFileSize } from '../../../shared/attachmentUtils';
import type {
  AssetAttachment,
  AssetHistoryEntry,
  AssetObject,
  AssetReferenceOption,
  AssetStatus,
  AssetTypeAttributeDef,
} from '../../../shared/types';
import { useAppStore } from '../../../store/useAppStore';
import {
  ASSET_COPY_PROMINENT_ATTR_REGEX,
  DEMO_DEFAULT_STATUS_OPTIONS,
  findMatchingStatusOption,
  getDisplaySerialInfo,
  getInitialAssetAttributeDraft,
  mergeAssetAttributesWithDefs,
  mergeReferenceOptions,
  resolveAssetAttributeSubmitPayload,
  type MergedAssetAttributeRow,
} from '../../../utils/assetUtils';
import { copyTextToClipboard, formatRelativeTime } from '../../../utils/formatters';
import { getModifierLabels } from '../../../utils/platform';
import {
  AssetStatusBadge,
  CriticalityBadge,
  StatusBadge,
  UserAvatar,
} from '../../common/Badges';
import { ConfirmDialog } from '../../common/ConfirmDialog';
import { UserPicker } from '../../common/UserPicker';

interface Props {
  asset: AssetObject;
  onSelectAsset: (id: string) => void;
  embeddedInTab?: boolean;
  onOpenInTab?: () => void;
  onOpenInCmdb?: () => void;
  onCloseTab?: () => void;
}

type CardTab = 'attributes' | 'references' | 'tickets' | 'history' | 'attachments';

export const AssetDetailCard: React.FC<Props> = ({
  asset,
  onSelectAsset,
  embeddedInTab = false,
  onOpenInTab,
  onOpenInCmdb,
  onCloseTab,
}) => {
  const mods = getModifierLabels();
  const {
    workspaceMode,
    connection,
    assetObjects,
    inspectedAssetById,
    assetTypeAttributes,
    assetDetailLoading,
    issues,
    users,
    serviceDesks,
    projects,
    loadAssetDetails,
    loadAssetReferenceOptions,
    saveAssetAttributeValue,
    updateAssetObject,
    deleteAssetObject,
    openIssue,
    openAssetTab,
    openCreateIssueModal,
    pushToast,
  } = useAppStore();

  const [wide, setWide] = useState(false);
  const [tab, setTab] = useState<CardTab>('attributes');
  const [attrFilter, setAttrFilter] = useState('');
  const [showEmpty, setShowEmpty] = useState(true);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedSerial, setCopiedSerial] = useState(false);
  const [copiedAttrId, setCopiedAttrId] = useState<string | null>(null);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingAsset, setDeletingAsset] = useState(false);

  const [historyEntries, setHistoryEntries] = useState<AssetHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyFetchedForRef = useRef<string | null>(null);
  const historySeqRef = useRef(0);

  const [attachments, setAttachments] = useState<AssetAttachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachmentsError, setAttachmentsError] = useState<string | null>(null);
  const attachmentsFetchedForRef = useRef<string | null>(null);
  const attachmentsSeqRef = useRef(0);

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

  const searchAllUsers = useCallback(
    async (query: string) => {
      if (workspaceMode !== 'live') return [];
      const res = await dataService.searchUsersLive(query);
      return res.ok ? res.users : [];
    },
    [workspaceMode]
  );

  const fetchLiveHistory = useCallback(
    async (objectId: string) => {
      if (workspaceMode !== 'live') return;
      const seq = ++historySeqRef.current;
      setHistoryLoading(true);
      setHistoryError(null);
      const res = await dataService.getAssetHistoryLive(
        objectId,
        connection?.assetsWorkspaceId
      );
      if (seq !== historySeqRef.current) return;
      setHistoryLoading(false);
      historyFetchedForRef.current = objectId;
      if (!res.ok) {
        setHistoryError(res.error ?? 'Failed to load object history.');
        return;
      }
      setHistoryEntries(res.entries);
    },
    [workspaceMode, connection?.assetsWorkspaceId]
  );

  const fetchLiveAttachments = useCallback(
    async (objectId: string) => {
      if (workspaceMode !== 'live') return;
      const seq = ++attachmentsSeqRef.current;
      setAttachmentsLoading(true);
      setAttachmentsError(null);
      const res = await dataService.getAssetAttachmentsLive(
        objectId,
        connection?.assetsWorkspaceId
      );
      if (seq !== attachmentsSeqRef.current) return;
      setAttachmentsLoading(false);
      attachmentsFetchedForRef.current = objectId;
      if (!res.ok) {
        setAttachmentsError(res.error ?? 'Failed to load attachments.');
        return;
      }
      setAttachments(res.attachments);
    },
    [workspaceMode, connection?.assetsWorkspaceId]
  );

  useEffect(() => {
    refFetchSeqRef.current += 1;
    historySeqRef.current += 1;
    attachmentsSeqRef.current += 1;
    historyFetchedForRef.current = null;
    attachmentsFetchedForRef.current = null;
    didServerRefSearchRef.current = false;
    setTitleDraft(asset.label);
    setEditingTitle(false);
    setEditingAttrId(null);
    setEditUserAccountId('');
    setAttrFilter('');
    setCopiedSerial(false);
    setCopiedAttrId(null);
    setEditRefSelection([]);
    setRefSearchQuery('');
    setRefOptions([]);
    setRefOptionsTotal(0);
    setRefOptionsIsLast(true);
    setRefOptionsLoading(false);
    setRefOptionsError(null);
    setHistoryEntries([]);
    setHistoryLoading(false);
    setHistoryError(null);
    setAttachments([]);
    setAttachmentsLoading(false);
    setAttachmentsError(null);
    setConfirmDeleteOpen(false);
    void loadAssetDetails(asset.id);
  }, [asset.id, loadAssetDetails]);

  useEffect(() => {
    if (workspaceMode !== 'live') return;
    if (tab === 'history' && historyFetchedForRef.current !== asset.id) {
      void fetchLiveHistory(asset.id);
    }
    if (tab === 'attachments' && attachmentsFetchedForRef.current !== asset.id) {
      void fetchLiveAttachments(asset.id);
    }
  }, [tab, asset.id, workspaceMode, fetchLiveHistory, fetchLiveAttachments]);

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

  const serialInfo = getDisplaySerialInfo(asset);

  const statusRow =
    mergedRows.find((r) => r.def.name.toLowerCase() === 'status') ??
    mergedRows.find((r) => r.def.kind === 'status');
  const headerStatusChoices =
    statusRow?.def.statusOptions && statusRow.def.statusOptions.length > 0
      ? statusRow.def.statusOptions
      : workspaceMode !== 'live'
      ? DEMO_DEFAULT_STATUS_OPTIONS
      : [];
  const showHeaderStatusControl =
    Boolean(statusRow) ||
    (typeDefs.length === 0 && Boolean(asset.status)) ||
    workspaceMode !== 'live';
  const currentHeaderStatusName = statusRow ? statusRow.value : asset.status;
  const currentHeaderStatusRawId = statusRow?.rawValue;
  const matchedHeaderStatus = findMatchingStatusOption(
    headerStatusChoices,
    currentHeaderStatusName,
    currentHeaderStatusRawId
  );
  const headerSelectValue = matchedHeaderStatus
    ? matchedHeaderStatus.id
    : currentHeaderStatusName
    ? `__current__:${currentHeaderStatusName}`
    : '';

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
                void copyTextToClipboard(asset.objectKey).then((ok) => {
                  if (ok) {
                    setCopiedKey(true);
                    setTimeout(() => setCopiedKey(false), 1400);
                    pushToast({
                      type: 'success',
                      title: 'Copied Object Key',
                      description: asset.objectKey,
                      durationMs: 2000,
                    });
                  }
                });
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
            <button
              type="button"
              disabled={deletingAsset}
              onClick={() => setConfirmDeleteOpen(true)}
              title="Delete asset object"
              className="rounded-md border border-subtle bg-elevated p-1.5 text-txt-muted hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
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
                    title={`Close tab (${mods.closeTab})`}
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
            {showHeaderStatusControl &&
              (statusRow && !statusRow.def.editable ? (
                <AssetStatusBadge
                  status={statusRow.value}
                  category={statusRow.statusCategory}
                />
              ) : (
                <select
                  value={headerSelectValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith('__current__:')) return;
                    if (val === '') {
                      if (statusRow) {
                        void saveAssetAttributeValue(asset.id, statusRow.def, '', '');
                      } else {
                        void updateAssetObject(asset.id, {
                          status: '',
                          objectTypeId: asset.objectTypeId,
                          schemaId: asset.schemaId,
                        });
                      }
                      return;
                    }
                    const chosen = headerStatusChoices.find((c) => c.id === val);
                    if (!chosen) return;
                    if (statusRow) {
                      void saveAssetAttributeValue(
                        asset.id,
                        statusRow.def,
                        chosen.name,
                        chosen.id
                      );
                    } else {
                      void updateAssetObject(asset.id, {
                        status: chosen.name as AssetStatus,
                        statusCategory: chosen.category,
                        objectTypeId: asset.objectTypeId,
                        schemaId: asset.schemaId,
                      });
                    }
                  }}
                  className="rounded-lg border border-subtle bg-canvas px-2 py-1 text-xs font-medium text-txt-primary focus:border-accent focus:outline-none"
                >
                  {(!statusRow?.def.required || !currentHeaderStatusName) && (
                    <option value="" disabled={Boolean(statusRow?.def.required)}>
                      — No Status —
                    </option>
                  )}
                  {!matchedHeaderStatus && currentHeaderStatusName && (
                    <option value={`__current__:${currentHeaderStatusName}`}>
                      {currentHeaderStatusName}
                    </option>
                  )}
                  {headerStatusChoices.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              ))}
            <CriticalityBadge criticality={asset.criticality} />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-txt-muted">
            <UserAvatar user={asset.owner} size="xs" showName />
            <span>· {formatRelativeTime(asset.updated)}</span>
          </div>
        </div>

        {/* Highlighted Copyable Serial / Service Tag */}
        {serialInfo && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent-subtle/45 px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => {
                void copyTextToClipboard(serialInfo.value).then((ok) => {
                  if (ok) {
                    setCopiedSerial(true);
                    setTimeout(() => setCopiedSerial(false), 1400);
                    pushToast({
                      type: 'success',
                      title: `Copied ${serialInfo.label}`,
                      description: serialInfo.value,
                      durationMs: 2200,
                    });
                  } else {
                    pushToast({ type: 'warning', title: 'Could not copy to clipboard' });
                  }
                });
              }}
              title={`Click to copy ${serialInfo.label}`}
              className="min-w-0 flex-1 text-left group/serial"
            >
              <div className="text-[10px] uppercase tracking-wider text-txt-muted">
                {serialInfo.label}
              </div>
              <div className="truncate font-mono text-xs font-semibold text-txt-primary group-hover/serial:text-accent transition-colors">
                {serialInfo.value}
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                void copyTextToClipboard(serialInfo.value).then((ok) => {
                  if (ok) {
                    setCopiedSerial(true);
                    setTimeout(() => setCopiedSerial(false), 1400);
                    pushToast({
                      type: 'success',
                      title: `Copied ${serialInfo.label}`,
                      description: serialInfo.value,
                      durationMs: 2200,
                    });
                  } else {
                    pushToast({ type: 'warning', title: 'Could not copy to clipboard' });
                  }
                });
              }}
              title={`Copy ${serialInfo.label}`}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-accent hover:bg-hover shrink-0"
            >
              {copiedSerial ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                </>
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        )}

        {/* Card Section Tabs */}
        <div className="grid grid-cols-5 gap-0.5 rounded-xl border border-subtle bg-canvas p-0.5 text-[10.5px]">
          <button
            type="button"
            onClick={() => setTab('attributes')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition-colors ${
              tab === 'attributes'
                ? 'bg-accent text-white'
                : 'text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <Database className="h-3 w-3 shrink-0" />
            <span className="truncate">Attrs ({populatedCount}/{mergedRows.length})</span>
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
            <GitBranch className="h-3 w-3 shrink-0" />
            <span className="truncate">Refs ({asset.references.length})</span>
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
            <Ticket className="h-3 w-3 shrink-0" />
            <span className="truncate">
              Issues ({connectedIssues.length || asset.connectedIssueKeys.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition-colors ${
              tab === 'history'
                ? 'bg-accent text-white'
                : 'text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <History className="h-3 w-3 shrink-0" />
            <span className="truncate">History</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('attachments')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-medium transition-colors ${
              tab === 'attachments'
                ? 'bg-accent text-white'
                : 'text-txt-secondary hover:text-txt-primary'
            }`}
          >
            <Paperclip className="h-3 w-3 shrink-0" />
            <span className="truncate">Files</span>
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
                    : 'divide-y divide-subtle rounded-xl border border-subtle bg-surface overflow-hidden'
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
                            (() => {
                              const rowChoices =
                                row.def.statusOptions && row.def.statusOptions.length > 0
                                  ? row.def.statusOptions
                                  : workspaceMode !== 'live'
                                  ? DEMO_DEFAULT_STATUS_OPTIONS
                                  : [];
                              const matchedRowChoice = findMatchingStatusOption(
                                rowChoices,
                                editValueDraft,
                                row.rawValue
                              );
                              const rowSelectValue = matchedRowChoice
                                ? matchedRowChoice.id
                                : editValueDraft
                                ? `__current__:${editValueDraft}`
                                : '';
                              return (
                                <select
                                  autoFocus
                                  value={rowSelectValue}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val.startsWith('__current__:')) return;
                                    if (val === '') {
                                      void commitInlineEdit(row.def, '', '');
                                      return;
                                    }
                                    const st = rowChoices.find((s) => s.id === val);
                                    if (st) {
                                      void commitInlineEdit(row.def, st.name, st.id);
                                    }
                                  }}
                                  className="w-full rounded-lg border border-accent bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:outline-none"
                                >
                                  {(!row.def.required || !editValueDraft) && (
                                    <option value="" disabled={row.def.required}>
                                      — Select —
                                    </option>
                                  )}
                                  {!matchedRowChoice && editValueDraft && (
                                    <option value={`__current__:${editValueDraft}`}>
                                      {editValueDraft}
                                    </option>
                                  )}
                                  {rowChoices.map((st) => (
                                    <option key={st.id} value={st.id}>
                                      {st.name}
                                    </option>
                                  ))}
                                </select>
                              );
                            })()
                          ) : row.def.kind === 'user' ? (
                            <UserPicker
                              selectedAccountId={editUserAccountId || undefined}
                              users={users}
                              allowUnassigned
                              unassignedLabel="Unassigned"
                              onSearchRemote={workspaceMode === 'live' ? searchAllUsers : undefined}
                              onSelect={(u) => {
                                setEditUserAccountId(u?.accountId ?? '');
                                void commitInlineEdit(
                                  row.def,
                                  u ? u.displayName : '',
                                  u ? u.accountId : ''
                                );
                              }}
                            />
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

                              <div className="max-h-52 overflow-y-auto rounded-lg border border-subtle bg-canvas divide-y divide-subtle">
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
                          {row.def.kind === 'reference' &&
                          !row.isEmpty &&
                          ((row.refObjects && row.refObjects.length > 0) || row.refObjectId) ? (
                            <div className="flex flex-1 min-w-0 flex-wrap gap-1 py-0.5">
                              {row.refObjects && row.refObjects.length > 0 ? (
                                row.refObjects.map((refObj) => (
                                  <button
                                    key={refObj.id}
                                    type="button"
                                    onClick={() => onSelectAsset(refObj.id)}
                                    title={`Inspect ${refObj.label}`}
                                    className="inline-flex items-center gap-1 rounded bg-accent-subtle/60 px-1.5 py-0.5 text-[11px] font-medium text-accent hover:bg-accent/20 transition-colors"
                                  >
                                    <Link2 className="h-2.5 w-2.5 shrink-0" />
                                    <span className="truncate max-w-[180px]">{refObj.label}</span>
                                  </button>
                                ))
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onSelectAsset(row.refObjectId!)}
                                  title={`Inspect ${row.value}`}
                                  className="inline-flex items-center gap-1 rounded bg-accent-subtle/60 px-1.5 py-0.5 text-xs font-medium text-accent hover:bg-accent/20 transition-colors"
                                >
                                  <Link2 className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{row.value}</span>
                                </button>
                              )}
                            </div>
                          ) : (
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
                                  status={row.value}
                                  category={
                                    row.statusCategory ??
                                    findMatchingStatusOption(
                                      row.def.statusOptions,
                                      row.value,
                                      row.rawValue
                                    )?.category
                                  }
                                />
                              ) : (
                                <span className="block break-words text-xs font-medium text-txt-primary">
                                  {row.value}
                                </span>
                              )}
                            </button>
                          )}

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

                          {!row.isEmpty && (
                            <button
                              type="button"
                              onClick={() => {
                                void copyTextToClipboard(row.value).then((ok) => {
                                  if (ok) {
                                    setCopiedAttrId(row.def.id);
                                    setTimeout(() => {
                                      setCopiedAttrId((cur) => (cur === row.def.id ? null : cur));
                                    }, 1400);
                                    pushToast({
                                      type: 'success',
                                      title: `Copied ${row.def.name}`,
                                      description: row.value,
                                      durationMs: 2000,
                                    });
                                  } else {
                                    pushToast({
                                      type: 'warning',
                                      title: 'Could not copy to clipboard',
                                    });
                                  }
                                });
                              }}
                              title={`Copy ${row.def.name}`}
                              aria-label={`Copy ${row.def.name}`}
                              className={`rounded p-1 hover:bg-hover shrink-0 transition-opacity ${
                                copiedAttrId === row.def.id ||
                                ASSET_COPY_PROMINENT_ATTR_REGEX.test(row.def.name)
                                  ? 'text-accent opacity-100'
                                  : 'text-txt-muted opacity-0 group-hover:opacity-100 hover:text-accent'
                              }`}
                            >
                              {copiedAttrId === row.def.id ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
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
                const target =
                  assetObjects.find((o) => o.id === ref.targetObjectId) ??
                  inspectedAssetById[ref.targetObjectId];
                const displayKey = target?.objectKey ?? ref.targetKey ?? `#${ref.targetObjectId}`;
                const displayLabel = target?.label ?? ref.targetLabel ?? ref.targetObjectId;
                return (
                  <button
                    key={`${ref.targetObjectId}-${idx}`}
                    type="button"
                    onClick={() => onSelectAsset(ref.targetObjectId)}
                    title={target ? `Open ${displayKey}` : `Load and inspect ${displayKey}`}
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
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!target && workspaceMode === 'live' && (
                        <span className="rounded border border-subtle bg-canvas px-1.5 py-0.5 text-[10px] text-txt-muted">
                          Fetch
                        </span>
                      )}
                      <ArrowRight className="h-3.5 w-3.5 text-txt-muted" />
                    </div>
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
                onClick={() => {
                  const defaultIncidentProject =
                    serviceDesks[0]?.projectKey ??
                    projects.find((p) => p.projectTypeKey === 'service_desk')?.key ??
                    projects[0]?.key ??
                    'ITSD';
                  openCreateIssueModal({
                    projectKey: defaultIncidentProject,
                    issueType: 'Incident',
                    linkedAssetIds: [asset.id],
                  });
                }}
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

        {tab === 'history' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-txt-secondary">Attribute Audit Trail</span>
              {workspaceMode === 'live' && (
                <button
                  type="button"
                  disabled={historyLoading}
                  onClick={() => void fetchLiveHistory(asset.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface px-2 py-1 text-[11px] text-txt-secondary hover:text-txt-primary disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${historyLoading ? 'animate-spin text-accent' : ''}`} />
                  Refresh
                </button>
              )}
            </div>

            {workspaceMode === 'live' && historyLoading && historyEntries.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-txt-muted">
                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                Loading asset history...
              </div>
            ) : workspaceMode === 'live' && historyError ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                <span className="truncate">{historyError}</span>
                <button
                  type="button"
                  onClick={() => void fetchLiveHistory(asset.id)}
                  className="shrink-0 rounded border border-rose-500/40 px-2 py-0.5 text-[11px] font-medium hover:bg-rose-500/15"
                >
                  Retry
                </button>
              </div>
            ) : (workspaceMode === 'live' ? historyEntries : asset.history ?? []).length === 0 ? (
              <p className="py-8 text-center text-xs text-txt-muted">
                {workspaceMode === 'live'
                  ? 'No recorded history events returned for this asset.'
                  : 'Edit any attribute inline to record audit history changes here.'}
              </p>
            ) : (
              <div className="divide-y divide-subtle rounded-xl border border-subtle bg-surface overflow-hidden">
                {(workspaceMode === 'live' ? historyEntries : asset.history ?? []).map((entry) => (
                  <div key={entry.id} className="px-3 py-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-txt-primary">{entry.actorName}</span>
                      <span className="text-[10px] text-txt-muted">
                        {formatRelativeTime(entry.created)}
                      </span>
                    </div>
                    <div className="text-[11px] text-txt-secondary">
                      <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] border border-subtle mr-1.5">
                        {entry.affectedAttribute}
                      </span>
                      {entry.oldValue && (
                        <>
                          <span className="line-through text-txt-muted">{entry.oldValue}</span>
                          <span className="mx-1 text-txt-muted">→</span>
                        </>
                      )}
                      <span className="font-medium text-txt-primary">
                        {entry.newValue || '(cleared)'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'attachments' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-txt-secondary">Asset Attachments</span>
              {workspaceMode === 'live' && (
                <button
                  type="button"
                  disabled={attachmentsLoading}
                  onClick={() => void fetchLiveAttachments(asset.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface px-2 py-1 text-[11px] text-txt-secondary hover:text-txt-primary disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${attachmentsLoading ? 'animate-spin text-accent' : ''}`}
                  />
                  Refresh
                </button>
              )}
            </div>

            {workspaceMode === 'live' && attachmentsLoading && attachments.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-txt-muted">
                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                Loading asset attachments...
              </div>
            ) : workspaceMode === 'live' && attachmentsError ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                <span className="truncate">{attachmentsError}</span>
                <button
                  type="button"
                  onClick={() => void fetchLiveAttachments(asset.id)}
                  className="shrink-0 rounded border border-rose-500/40 px-2 py-0.5 text-[11px] font-medium hover:bg-rose-500/15"
                >
                  Retry
                </button>
              </div>
            ) : (workspaceMode === 'live' ? attachments : asset.attachments ?? []).length === 0 ? (
              <p className="py-8 text-center text-xs text-txt-muted">
                No attachments stored on this asset object.
              </p>
            ) : (
              <div className="space-y-2">
                {(workspaceMode === 'live' ? attachments : asset.attachments ?? []).map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-txt-primary">{att.filename}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-txt-muted">
                        {att.size !== undefined && <span>{formatFileSize(att.size)}</span>}
                        {att.authorName && <span>{att.authorName}</span>}
                        {att.created && <span>{formatRelativeTime(att.created)}</span>}
                      </div>
                      {att.comment && (
                        <p className="mt-1 text-[11px] text-txt-secondary truncate">{att.comment}</p>
                      )}
                    </div>
                    {att.url && (
                      <button
                        type="button"
                        onClick={() => void dataService.openExternal(att.url!)}
                        title="Open attachment"
                        className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2 py-1 text-[11px] font-medium text-accent hover:border-accent/40 shrink-0"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        tone="danger"
        title={`Delete ${asset.objectKey}?`}
        description={
          workspaceMode === 'live'
            ? `"${asset.label}" will be permanently deleted from Jira Cloud Assets CMDB.`
            : `"${asset.label}" will be permanently deleted from the CMDB workspace.`
        }
        confirmLabel="Delete Asset"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          setDeletingAsset(true);
          void deleteAssetObject(asset.id).then((ok) => {
            setDeletingAsset(false);
            if (ok && embeddedInTab && onCloseTab) {
              onCloseTab();
            }
          });
        }}
      />
    </aside>
  );
};
