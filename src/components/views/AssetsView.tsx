import React, { useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  Bookmark,
  Check,
  ChevronDown,
  Cloud,
  Columns3,
  Copy,
  Cpu,
  Database,
  Download,
  FileJson,
  FolderTree,
  HardDrive,
  KeyRound,
  Laptop,
  LayoutGrid,
  Loader2,
  Network,
  Pin,
  Play,
  Plus,
  Search,
  Server,
  Share2,
  Star,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import type {
  AssetObject,
  AssetObjectType,
  AssetStatus,
  AssetStatusOption,
  AssetTypeAttributeDef,
  SavedAssetSearch,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import {
  buildAssetsCsvMatrix,
  classifyAssetStatusTone,
  DEMO_DEFAULT_STATUS_OPTIONS,
  findMatchingStatusOption,
  getDisplaySerial,
  getDisplaySerialInfo,
  type AssetStatusTone,
} from '../../utils/assetUtils';
import { copyTextToClipboard, exportToCsv, exportToJson } from '../../utils/formatters';
import { evaluateAql } from '../../utils/queryEngine';
import { resolveAuthoritativeAssetScopeTotal } from '../../utils/workspaceCounts';
import {
  AssetStatusBadge,
  CriticalityBadge,
  UserAvatar,
} from '../common/Badges';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { UserPicker } from '../common/UserPicker';
import { AssetDependencyGraph } from './assets/AssetDependencyGraph';
import { AssetDetailCard } from './assets/AssetDetailCard';
import { AssetObjectModal } from './assets/AssetObjectModal';

type AssetViewMode = 'table' | 'cards' | 'graph';
type SearchMode = 'serial' | 'aql';

const AQL_PRESETS = [
  { label: 'All in Schema', aql: '' },
  { label: 'Degraded Only', aql: 'Status = "Degraded"' },
  { label: 'Tier 0 Critical', aql: 'Criticality = "Tier 0"' },
  { label: 'Production Env', aql: 'Environment LIKE "Prod"' },
];

function typeIcon(icon: AssetObjectType['icon']) {
  switch (icon) {
    case 'database':
      return <Database className="h-3.5 w-3.5 text-sky-400" />;
    case 'network':
      return <Network className="h-3.5 w-3.5 text-emerald-400" />;
    case 'cloud':
      return <Cloud className="h-3.5 w-3.5 text-violet-400" />;
    case 'laptop':
      return <Laptop className="h-3.5 w-3.5 text-amber-400" />;
    case 'key':
      return <KeyRound className="h-3.5 w-3.5 text-rose-400" />;
    case 'app':
      return <Cpu className="h-3.5 w-3.5 text-cyan-400" />;
    case 'server':
    default:
      return <Server className="h-3.5 w-3.5 text-blue-400" />;
  }
}

export const AssetsView: React.FC = () => {
  const {
    assetSchemas,
    assetObjectTypes,
    assetObjects,
    inspectedAssetById,
    assetTypeAttributes,
    users,
    assetsTotalCount,
    assetsIsLast,
    assetsLoading,
    assetsQueryLabel,
    serialAttributeNames,
    savedAssetSearches,
    connection,
    selectedAssetId,
    activeAssetSchemaId,
    workspaceMode,
    openAsset,
    openAssetTab,
    setActiveAssetSchemaId,
    updateAssetObject,
    saveAssetAttributeValue,
    deleteAssetObject,
    bulkUpdateAssets,
    loadLiveAssetsScope,
    searchLiveAssetsQuick,
    loadObjectTypeAttributes,
    saveAssetSearch,
    toggleAssetSearchFavorite,
    deleteAssetSearch,
    pushToast,
  } = useAppStore();

  const [selectedTypeId, setSelectedTypeId] = useState<string | null>(null);
  const [searchMode, setSearchMode] = useState<SearchMode>('serial');
  const [serialInput, setSerialInput] = useState('');
  const [appliedSerial, setAppliedSerial] = useState('');
  const [allSchemasSearch, setAllSchemasSearch] = useState(true);
  const [aqlInput, setAqlInput] = useState('');
  const [appliedAql, setAppliedAql] = useState('');
  const [viewMode, setViewMode] = useState<AssetViewMode>(
    workspaceMode === 'live' ? 'table' : 'graph'
  );
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const [saveSearchName, setSaveSearchName] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [extraColumns, setExtraColumns] = useState<string[]>([]);

  // Bulk selection state for table view
  const [selectedTableIds, setSelectedTableIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkAttrName, setBulkAttrName] = useState('');
  const [bulkAttrValue, setBulkAttrValue] = useState('');
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [copiedSerialId, setCopiedSerialId] = useState<string | null>(null);
  const [copiedBulkSerials, setCopiedBulkSerials] = useState(false);

  useEffect(() => {
    setViewMode(workspaceMode === 'live' ? 'table' : 'graph');
    setSelectedTypeId(null);
    setSelectedTableIds([]);
    setSerialInput('');
    setAppliedSerial('');
    setAqlInput('');
    setAppliedAql('');
  }, [workspaceMode]);

  const currentSchema =
    assetSchemas.find((s) => s.id === activeAssetSchemaId) ?? assetSchemas[0];

  useEffect(() => {
    if (selectedTypeId) {
      void loadObjectTypeAttributes(selectedTypeId, currentSchema?.id);
    }
  }, [selectedTypeId, currentSchema?.id, loadObjectTypeAttributes]);

  const schemaTypes = useMemo(
    () => assetObjectTypes.filter((ot) => !currentSchema || ot.schemaId === currentSchema.id),
    [assetObjectTypes, currentSchema]
  );

  // In Live mode, `assetObjects` already contains the exact authoritative query/scope page from Jira Cloud.
  const { results: displayedObjects, error: aqlError } = useMemo(() => {
    if (workspaceMode === 'live') {
      return { results: assetObjects, error: undefined };
    }

    if (searchMode === 'serial' && appliedSerial.trim()) {
      const q = appliedSerial.trim().toLowerCase();
      const matched = assetObjects.filter((o) => {
        if (!allSchemasSearch && currentSchema && o.schemaId !== currentSchema.id) {
          return false;
        }
        return (
          (o.serialNumber?.toLowerCase().includes(q) ?? false) ||
          (o.assetTag?.toLowerCase().includes(q) ?? false) ||
          o.objectKey.toLowerCase().includes(q) ||
          o.label.toLowerCase().includes(q) ||
          o.attributes.some((a) => a.value.toLowerCase().includes(q))
        );
      });
      return { results: matched, error: undefined };
    }

    if (searchMode === 'aql' && appliedAql.trim()) {
      return evaluateAql(assetObjects, assetSchemas, appliedAql);
    }

    const filtered = assetObjects.filter((o) => {
      if (currentSchema && o.schemaId !== currentSchema.id) return false;
      if (selectedTypeId && o.objectTypeId !== selectedTypeId) return false;
      return true;
    });
    return { results: filtered, error: undefined };
  }, [
    workspaceMode,
    searchMode,
    appliedSerial,
    appliedAql,
    allSchemasSearch,
    assetObjects,
    assetSchemas,
    currentSchema,
    selectedTypeId,
  ]);

  const selectedAsset =
    assetObjects.find((a) => a.id === selectedAssetId) ??
    (selectedAssetId ? inspectedAssetById[selectedAssetId] : undefined) ??
    displayedObjects[0] ??
    null;

  // Preload attribute definitions (including status options) for Cards view and Bulk Edit bar
  useEffect(() => {
    if (viewMode !== 'cards' || workspaceMode !== 'live') return;
    const unloaded = new Map<string, string>();
    for (const obj of displayedObjects) {
      if (
        obj.objectTypeId &&
        !(assetTypeAttributes[obj.objectTypeId]?.length) &&
        !unloaded.has(obj.objectTypeId)
      ) {
        unloaded.set(obj.objectTypeId, obj.schemaId);
        if (unloaded.size >= 6) break;
      }
    }
    for (const [typeId, sId] of unloaded.entries()) {
      void loadObjectTypeAttributes(typeId, sId);
    }
  }, [viewMode, workspaceMode, displayedObjects, assetTypeAttributes, loadObjectTypeAttributes]);

  useEffect(() => {
    if (selectedTableIds.length === 0 || workspaceMode !== 'live') return;
    const selectedSet = new Set(selectedTableIds);
    const unloaded = new Map<string, string>();
    for (const obj of displayedObjects) {
      if (!selectedSet.has(obj.id) || !obj.objectTypeId) continue;
      if (!(assetTypeAttributes[obj.objectTypeId]?.length) && !unloaded.has(obj.objectTypeId)) {
        unloaded.set(obj.objectTypeId, obj.schemaId);
        if (unloaded.size >= 6) break;
      }
    }
    for (const [typeId, sId] of unloaded.entries()) {
      void loadObjectTypeAttributes(typeId, sId);
    }
  }, [selectedTableIds, workspaceMode, displayedObjects, assetTypeAttributes, loadObjectTypeAttributes]);

  const livePulseBuckets = useMemo(() => {
    if (workspaceMode !== 'live') return [];
    const grouped = new Map<string, { label: string; count: number; category?: number }>();
    for (const o of assetObjects) {
      const label = o.status?.trim() || 'No Status';
      const existing = grouped.get(label);
      if (existing) {
        existing.count += 1;
        if (existing.category === undefined && o.statusCategory !== undefined) {
          existing.category = o.statusCategory;
        }
      } else {
        grouped.set(label, { label, count: 1, category: o.statusCategory });
      }
    }
    return Array.from(grouped.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 6);
  }, [workspaceMode, assetObjects]);

  // Gather candidate custom attribute column names from displayed objects & active type definition
  const availableCustomColumns = useMemo(() => {
    const reserved = new Set(['key', 'name', 'status', 'serial number']);
    const names = new Set<string>();
    const typeDefs = selectedTypeId ? assetTypeAttributes[selectedTypeId] : undefined;
    if (typeDefs) {
      for (const d of typeDefs) {
        if (!reserved.has(d.name.toLowerCase())) names.add(d.name);
      }
    }
    for (const obj of displayedObjects.slice(0, 50)) {
      for (const a of obj.attributes) {
        if (!reserved.has(a.name.toLowerCase())) names.add(a.name);
      }
    }
    return Array.from(names);
  }, [displayedObjects, selectedTypeId, assetTypeAttributes]);

  const editableBulkAttributes = useMemo(() => {
    const reserved = new Set(['key', 'name', 'status', 'created', 'updated']);
    const names = new Set<string>();
    const typeDefs = selectedTypeId ? assetTypeAttributes[selectedTypeId] : undefined;
    if (typeDefs) {
      for (const d of typeDefs) {
        if (d.editable && !reserved.has(d.name.toLowerCase())) names.add(d.name);
      }
    }
    for (const col of availableCustomColumns) {
      if (!reserved.has(col.toLowerCase())) names.add(col);
    }
    return Array.from(names);
  }, [selectedTypeId, assetTypeAttributes, availableCustomColumns]);

  const effectiveBulkAttrName =
    bulkAttrName && editableBulkAttributes.includes(bulkAttrName)
      ? bulkAttrName
      : editableBulkAttributes[0] ?? '';

  const bulkStatusChoices = useMemo(() => {
    const byNameLower = new Map<string, AssetStatusOption>();
    const addStatusDefs = (defs?: AssetTypeAttributeDef[]) => {
      if (!defs) return;
      const statusDef =
        defs.find((d) => d.name.toLowerCase() === 'status') ??
        defs.find((d) => d.kind === 'status');
      for (const opt of statusDef?.statusOptions ?? []) {
        const key = opt.name.trim().toLowerCase();
        if (key && !byNameLower.has(key)) {
          byNameLower.set(key, opt);
        }
      }
    };

    if (selectedTypeId) {
      addStatusDefs(assetTypeAttributes[selectedTypeId]);
    }
    if (selectedTableIds.length > 0) {
      const selectedSet = new Set(selectedTableIds);
      const seenTypeIds = new Set<string>();
      for (const obj of displayedObjects) {
        if (!selectedSet.has(obj.id) || !obj.objectTypeId || seenTypeIds.has(obj.objectTypeId)) {
          continue;
        }
        seenTypeIds.add(obj.objectTypeId);
        addStatusDefs(assetTypeAttributes[obj.objectTypeId]);
      }
    }
    if (byNameLower.size > 0) {
      return Array.from(byNameLower.values()).map((s) => s.name);
    }
    return workspaceMode !== 'live'
      ? DEMO_DEFAULT_STATUS_OPTIONS.map((s) => s.name)
      : [];
  }, [selectedTypeId, selectedTableIds, displayedObjects, assetTypeAttributes, workspaceMode]);

  const allTableSelected =
    displayedObjects.length > 0 &&
    displayedObjects.every((o) => selectedTableIds.includes(o.id));

  const toggleTableSelectAll = () => {
    if (allTableSelected) {
      setSelectedTableIds([]);
    } else {
      setSelectedTableIds(displayedObjects.map((o) => o.id));
    }
  };

  const toggleTableOne = (id: string) => {
    setSelectedTableIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCopySerial = async (assetId: string, value: string, label: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedSerialId(assetId);
      window.setTimeout(() => {
        setCopiedSerialId((cur) => (cur === assetId ? null : cur));
      }, 1400);
      pushToast({
        type: 'success',
        title: `Copied ${label}`,
        description: value,
        durationMs: 2200,
      });
    } else {
      pushToast({
        type: 'warning',
        title: 'Could not copy to clipboard',
      });
    }
  };

  const handleCardStatusChange = async (obj: AssetObject, chosenIdOrClear: string) => {
    if (chosenIdOrClear.startsWith('__current__:')) return;
    let defs = assetTypeAttributes[obj.objectTypeId];
    if ((!defs || defs.length === 0) && obj.objectTypeId) {
      defs = await loadObjectTypeAttributes(obj.objectTypeId, obj.schemaId);
    }
    const statusDef =
      defs?.find((d) => d.name.toLowerCase() === 'status') ??
      defs?.find((d) => d.kind === 'status');
    const cardChoices =
      statusDef?.statusOptions && statusDef.statusOptions.length > 0
        ? statusDef.statusOptions
        : workspaceMode !== 'live'
        ? DEMO_DEFAULT_STATUS_OPTIONS
        : [];
    if (chosenIdOrClear === '') {
      if (statusDef) {
        await saveAssetAttributeValue(obj.id, statusDef, '', '');
      } else {
        await updateAssetObject(obj.id, {
          status: '',
          objectTypeId: obj.objectTypeId,
          schemaId: obj.schemaId,
        });
      }
      return;
    }
    const matchedChoice = findMatchingStatusOption(cardChoices, chosenIdOrClear, chosenIdOrClear);
    const chosenName = matchedChoice?.name ?? chosenIdOrClear;
    const chosenId = matchedChoice?.id ?? chosenIdOrClear;
    if (statusDef) {
      await saveAssetAttributeValue(obj.id, statusDef, chosenName, chosenId);
      return;
    }
    await updateAssetObject(obj.id, {
      status: chosenName as AssetStatus,
      statusCategory: matchedChoice?.category,
      objectTypeId: obj.objectTypeId,
      schemaId: obj.schemaId,
    });
  };

  const handleSelectAsset = (assetId: string) => {
    openAsset(assetId, false);
  };

  const handleSelectSchema = (schemaId: string) => {
    setActiveAssetSchemaId(schemaId);
    setSelectedTypeId(null);
    setSelectedTableIds([]);
    setAppliedSerial('');
    setAppliedAql('');
    if (workspaceMode === 'live') {
      void loadLiveAssetsScope(schemaId, null);
    }
  };

  const handleSelectObjectType = (typeId: string | null) => {
    setSelectedTypeId(typeId);
    setSelectedTableIds([]);
    setAppliedSerial('');
    setAppliedAql('');
    if (workspaceMode === 'live') {
      void loadLiveAssetsScope(currentSchema?.id ?? null, typeId);
    }
  };

  const handleClearSearch = () => {
    setSelectedTableIds([]);
    setSerialInput('');
    setAppliedSerial('');
    setAqlInput('');
    setAppliedAql('');
    if (workspaceMode === 'live') {
      void loadLiveAssetsScope(currentSchema?.id ?? null, selectedTypeId);
    }
  };

  const handleRunSerialSearch = async (e?: React.FormEvent, explicitQuery?: string) => {
    e?.preventDefault();
    const q = (explicitQuery ?? serialInput).trim();
    if (!q) {
      handleClearSearch();
      return;
    }
    setSelectedTableIds([]);
    setAppliedSerial(q);
    if (workspaceMode === 'live') {
      await searchLiveAssetsQuick(q, 'serial', allSchemasSearch ? undefined : currentSchema?.id);
    } else {
      const lower = q.toLowerCase();
      const first = assetObjects.find(
        (o) =>
          (allSchemasSearch || !currentSchema || o.schemaId === currentSchema.id) &&
          ((o.serialNumber?.toLowerCase().includes(lower) ?? false) ||
            (o.assetTag?.toLowerCase().includes(lower) ?? false) ||
            o.objectKey.toLowerCase().includes(lower) ||
            o.label.toLowerCase().includes(lower) ||
            o.attributes.some((a) => a.value.toLowerCase().includes(lower)))
      );
      if (first) openAsset(first.id, false);
    }
  };

  const handleRunAql = async (e?: React.FormEvent, explicitAql?: string) => {
    e?.preventDefault();
    const q = (explicitAql ?? aqlInput).trim();
    if (!q) {
      handleClearSearch();
      return;
    }
    setSelectedTableIds([]);
    setAppliedAql(q);
    if (workspaceMode === 'live') {
      await searchLiveAssetsQuick(q, 'aql', currentSchema?.id);
    }
  };

  const handleRunSavedSearch = (saved: SavedAssetSearch) => {
    if (saved.schemaId) {
      setActiveAssetSchemaId(saved.schemaId);
    }
    if (saved.mode === 'serial') {
      setSearchMode('serial');
      setSerialInput(saved.query);
      setAllSchemasSearch(saved.allSchemas ?? true);
      void handleRunSerialSearch(undefined, saved.query);
    } else {
      setSearchMode('aql');
      setAqlInput(saved.query);
      void handleRunAql(undefined, saved.query);
    }
  };

  const handleSaveCurrentSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const currentQuery = searchMode === 'serial' ? serialInput.trim() : aqlInput.trim();
    if (!currentQuery || !saveSearchName.trim()) return;
    saveAssetSearch({
      name: saveSearchName.trim(),
      mode: searchMode,
      query: currentQuery,
      schemaId: allSchemasSearch ? undefined : currentSchema?.id,
      allSchemas: allSchemasSearch,
      favorite: true,
    });
    setSaveSearchName('');
    setSavePopoverOpen(false);
  };

  const handleExportCsv = () => {
    setExportMenuOpen(false);
    const defs = selectedTypeId ? assetTypeAttributes[selectedTypeId] : undefined;
    const { headers, rows } = buildAssetsCsvMatrix(displayedObjects, defs);
    exportToCsv('cmdb-assets-full.csv', headers, rows);
    pushToast({
      type: 'success',
      title: `Exported ${displayedObjects.length} objects (${headers.length} columns)`,
    });
  };

  const handleExportJson = () => {
    setExportMenuOpen(false);
    exportToJson('cmdb-assets.json', displayedObjects);
    pushToast({ type: 'success', title: `Exported ${displayedObjects.length} objects to JSON` });
  };

  const handleExportAllMatchingLive = async () => {
    setExportMenuOpen(false);
    const wsId = connection?.assetsWorkspaceId;
    if (!wsId) return;
    const scopeAql =
      searchMode === 'aql' && appliedAql.trim()
        ? appliedAql.trim()
        : selectedTypeId
        ? `objectTypeId = ${selectedTypeId}`
        : currentSchema
        ? `objectSchemaId = ${currentSchema.id}`
        : 'objectId > 0';

    setExportingAll(true);
    const res = await dataService.exportAllLiveAssetsAql(
      scopeAql,
      wsId,
      currentSchema?.id,
      1000
    );
    setExportingAll(false);

    if (!res.ok) {
      pushToast({ type: 'error', title: 'Full export failed', description: res.error });
      return;
    }

    const defs = selectedTypeId ? assetTypeAttributes[selectedTypeId] : undefined;
    const { headers, rows } = buildAssetsCsvMatrix(res.objects, defs);
    exportToCsv('cmdb-assets-all-matching.csv', headers, rows);
    pushToast({
      type: 'success',
      title: `Exported ${res.objects.length} matching objects to CSV`,
    });
  };

  const selectedTypeObj = schemaTypes.find((t) => t.id === selectedTypeId);
  const isSearchActive = Boolean(
    assetsQueryLabel ||
      (searchMode === 'serial' && appliedSerial.trim()) ||
      (searchMode === 'aql' && appliedAql.trim())
  );
  const authoritativeTotal = resolveAuthoritativeAssetScopeTotal({
    workspaceMode,
    isSearchActive,
    assetsTotalCount,
    displayedCount: displayedObjects.length,
    selectedTypeObjectCount: selectedTypeObj?.objectCount,
    currentSchemaObjectCount: currentSchema?.objectCount,
  });

  const currentQueryDraft = searchMode === 'serial' ? serialInput.trim() : aqlInput.trim();

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Pane: Schema, Object Type Tree & Saved Searches */}
      <aside className="w-64 shrink-0 border-r border-subtle bg-sidebar/70 p-3 flex flex-col overflow-y-auto space-y-5">
        <div>
          <div className="flex items-center justify-between px-1.5 pb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
              Asset Schema
            </span>
            <button
              type="button"
              onClick={() => setCreateModalOpen(true)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-accent hover:bg-accent-subtle"
            >
              <Plus className="h-3 w-3" />
              New
            </button>
          </div>
          <select
            value={currentSchema?.id ?? ''}
            onChange={(e) => handleSelectSchema(e.target.value)}
            className="w-full rounded-lg border border-strong bg-surface px-2.5 py-2 text-xs font-semibold text-txt-primary focus:border-accent focus:outline-none"
          >
            {assetSchemas.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name} ({sc.key}) · {sc.objectCount.toLocaleString()}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <button
            type="button"
            onClick={() => handleSelectObjectType(null)}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
              !selectedTypeId && !isSearchActive
                ? 'bg-accent-subtle text-txt-primary font-semibold'
                : 'text-txt-secondary hover:bg-hover'
            }`}
          >
            <span className="flex items-center gap-2">
              <FolderTree className="h-3.5 w-3.5 text-accent" />
              All Objects
            </span>
            <span className="font-mono text-[10px] text-txt-muted tabular-nums">
              {workspaceMode === 'live'
                ? Math.max(
                    currentSchema?.objectCount ?? assetsTotalCount,
                    !selectedTypeId && !isSearchActive ? displayedObjects.length : 0
                  ).toLocaleString()
                : assetObjects
                    .filter((o) => !currentSchema || o.schemaId === currentSchema.id)
                    .length.toLocaleString()}
            </span>
          </button>

          {schemaTypes.map((ot) => {
            const active = selectedTypeId === ot.id && !isSearchActive;
            const displayCount =
              workspaceMode === 'live'
                ? ot.objectCount
                : assetObjects.filter((o) => o.objectTypeId === ot.id).length;
            return (
              <button
                key={ot.id}
                type="button"
                onClick={() => handleSelectObjectType(ot.id)}
                className={`flex w-full items-center justify-between rounded-lg py-1.5 pr-2.5 text-xs transition-colors ${
                  ot.parentObjectTypeId ? 'pl-6' : 'pl-2.5'
                } ${
                  active
                    ? 'bg-accent-subtle text-txt-primary font-semibold'
                    : 'text-txt-secondary hover:bg-hover'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {typeIcon(ot.icon)}
                  <span className="truncate">{ot.name}</span>
                </span>
                <span className="font-mono text-[10px] text-txt-muted tabular-nums">
                  {displayCount.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>

        {/* Saved Searches */}
        <div className="space-y-1.5 border-t border-subtle pt-3">
          <div className="flex items-center justify-between px-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
              Saved Searches
            </span>
            <span className="font-mono text-[10px] text-txt-muted">
              {savedAssetSearches.length}
            </span>
          </div>

          <div className="space-y-1">
            {savedAssetSearches.map((saved) => {
              const isCurrent =
                (saved.mode === 'serial' && appliedSerial === saved.query) ||
                (saved.mode === 'aql' && appliedAql === saved.query);
              return (
                <div
                  key={saved.id}
                  className={`group flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition-colors ${
                    isCurrent
                      ? 'bg-accent-subtle text-txt-primary'
                      : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleRunSavedSearch(saved)}
                    className="flex flex-1 items-center gap-2 min-w-0 text-left"
                    title={`${saved.mode.toUpperCase()}: ${saved.query}`}
                  >
                    <Bookmark
                      className={`h-3 w-3 shrink-0 ${
                        isCurrent ? 'text-accent' : 'text-txt-muted'
                      }`}
                    />
                    <span className="truncate font-medium">{saved.name}</span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleAssetSearchFavorite(saved.id)}
                      className={
                        saved.favorite
                          ? 'text-amber-400'
                          : 'text-txt-muted opacity-0 group-hover:opacity-100'
                      }
                    >
                      <Star className={`h-3 w-3 ${saved.favorite ? 'fill-current' : ''}`} />
                    </button>
                    {!saved.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => deleteAssetSearch(saved.id)}
                        title="Delete saved search"
                        className="text-txt-muted opacity-0 group-hover:opacity-100 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-auto rounded-xl border border-subtle bg-surface p-3 text-[11px] space-y-1">
          <div className="font-semibold text-txt-primary flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5 text-amber-400" />
            {workspaceMode === 'live' ? 'Loaded Page Pulse' : 'CMDB Health Pulse'}
          </div>
          {workspaceMode === 'live' ? (
            livePulseBuckets.length === 0 ? (
              <div className="text-txt-muted">No objects loaded</div>
            ) : (
              livePulseBuckets.map((bucket) => {
                const tone: AssetStatusTone =
                  bucket.label === 'No Status'
                    ? 'neutral'
                    : classifyAssetStatusTone(bucket.label, bucket.category);
                const countCls =
                  tone === 'operational'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : tone === 'degraded'
                    ? 'text-rose-700 dark:text-rose-400'
                    : tone === 'maintenance'
                    ? 'text-amber-700 dark:text-amber-400'
                    : tone === 'retired'
                    ? 'text-txt-muted'
                    : 'text-sky-700 dark:text-sky-400';
                return (
                  <div key={bucket.label} className="flex justify-between gap-2 text-txt-secondary">
                    <span className="truncate">{bucket.label}</span>
                    <span className={`font-mono tabular-nums ${countCls}`}>
                      {bucket.count.toLocaleString()}
                    </span>
                  </div>
                );
              })
            )
          ) : (
            <>
              <div className="flex justify-between text-txt-secondary">
                <span>Operational</span>
                <span className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {assetObjects.filter((o) => o.status === 'Operational').length.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-txt-secondary">
                <span>Degraded</span>
                <span className="font-mono text-rose-700 dark:text-rose-400 tabular-nums">
                  {assetObjects.filter((o) => o.status === 'Degraded').length.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-txt-secondary">
                <span>Maintenance</span>
                <span className="font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                  {assetObjects.filter((o) => o.status === 'Maintenance').length.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-txt-secondary">
                <span>Retired</span>
                <span className="font-mono text-txt-muted tabular-nums">
                  {assetObjects.filter((o) => o.status === 'Retired').length.toLocaleString()}
                </span>
              </div>
            </>
          )}
          {workspaceMode === 'live' && (
            <div className="pt-1 mt-1 border-t border-subtle/60 flex justify-between text-[10px] text-txt-muted">
              <span>Loaded page</span>
              <span className="font-mono tabular-nums">
                {assetObjects.length.toLocaleString()} of {authoritativeTotal.toLocaleString()}
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Center Pane */}
      <div className="relative flex flex-1 flex-col overflow-hidden min-w-0">
        <div className="border-b border-subtle bg-surface/80 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Mode Switcher */}
            <div className="inline-flex rounded-xl border border-subtle bg-canvas p-0.5 text-[11px] shrink-0">
              <button
                type="button"
                onClick={() => setSearchMode('serial')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  searchMode === 'serial'
                    ? 'bg-accent text-white'
                    : 'text-txt-secondary hover:text-txt-primary'
                }`}
              >
                <Barcode className="h-3.5 w-3.5" />
                Serial # / Search
              </button>
              <button
                type="button"
                onClick={() => setSearchMode('aql')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  searchMode === 'aql'
                    ? 'bg-accent text-white'
                    : 'text-txt-secondary hover:text-txt-primary'
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                AQL
              </button>
            </div>

            {searchMode === 'serial' ? (
              <form
                onSubmit={(e) => void handleRunSerialSearch(e)}
                className="flex flex-1 items-center gap-2 min-w-[260px]"
              >
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2 h-3.5 w-3.5 text-accent" />
                  <input
                    value={serialInput}
                    onChange={(e) => setSerialInput(e.target.value)}
                    placeholder="Search by Serial Number, Asset Tag, Key, or Name..."
                    className="w-full rounded-xl border border-strong bg-canvas pl-9 pr-8 py-1.5 font-mono text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
                  />
                  {serialInput && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      title="Clear search"
                      className="absolute right-2.5 top-2 text-txt-muted hover:text-txt-primary"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setAllSchemasSearch((v) => !v)}
                  className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    allSchemasSearch
                      ? 'border-accent/40 bg-accent-subtle text-accent'
                      : 'border-subtle bg-elevated text-txt-secondary'
                  }`}
                >
                  {allSchemasSearch ? 'All Schemas' : currentSchema?.key || 'This Schema'}
                </button>

                <button
                  type="submit"
                  disabled={assetsLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  {assetsLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  Find
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => void handleRunAql(e)}
                className="flex flex-1 items-center gap-2 min-w-[260px]"
              >
                <div className="relative flex-1">
                  <Database className="absolute left-3 top-2.5 h-3.5 w-3.5 text-amber-400" />
                  <input
                    value={aqlInput}
                    onChange={(e) => setAqlInput(e.target.value)}
                    placeholder='AQL query e.g. "Serial Number" LIKE "C02" OR Status = "Degraded"'
                    className="w-full rounded-xl border border-strong bg-canvas pl-9 pr-3 py-1.5 font-mono text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={assetsLoading}
                  className="inline-flex items-center gap-1 rounded-xl bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  AQL
                </button>
              </form>
            )}

            {/* Save Search Popover */}
            <div className="relative">
              <button
                type="button"
                disabled={!currentQueryDraft}
                onClick={() => {
                  setSaveSearchName(currentQueryDraft);
                  setSavePopoverOpen((o) => !o);
                }}
                title={
                  currentQueryDraft
                    ? 'Save current search for 1-click access'
                    : 'Type a search query first to save it'
                }
                className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-txt-secondary hover:text-txt-primary disabled:opacity-40"
              >
                <Bookmark className="h-3.5 w-3.5 text-accent" />
                Save
              </button>

              {savePopoverOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setSavePopoverOpen(false)}
                  />
                  <form
                    onSubmit={handleSaveCurrentSearch}
                    className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-strong bg-elevated p-3 shadow-2xl space-y-2 animate-fade-scale"
                  >
                    <div className="text-xs font-semibold text-txt-primary">
                      Save Asset Search
                    </div>
                    <input
                      autoFocus
                      value={saveSearchName}
                      onChange={(e) => setSaveSearchName(e.target.value)}
                      placeholder="Search name..."
                      className="w-full rounded-lg border border-subtle bg-canvas px-2.5 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                    />
                    <div className="truncate font-mono text-[10px] text-txt-muted">
                      {searchMode.toUpperCase()}: {currentQueryDraft}
                    </div>
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSavePopoverOpen(false)}
                        className="rounded px-2 py-1 text-[11px] text-txt-muted hover:text-txt-primary"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!saveSearchName.trim()}
                        className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                      >
                        Save Search
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>

            {/* View Switcher */}
            <div className="inline-flex rounded-xl border border-subtle bg-canvas p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  viewMode === 'table'
                    ? 'bg-accent text-white'
                    : 'text-txt-secondary hover:text-txt-primary'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  viewMode === 'cards'
                    ? 'bg-accent text-white'
                    : 'text-txt-secondary hover:text-txt-primary'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Cards
              </button>
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  viewMode === 'graph'
                    ? 'bg-accent text-white'
                    : 'text-txt-secondary hover:text-txt-primary'
                }`}
              >
                <Share2 className="h-3.5 w-3.5" />
                Topology Graph
              </button>
            </div>

            {/* Columns Picker (Table View) */}
            {viewMode === 'table' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setColumnsMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-secondary hover:text-txt-primary"
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  Columns
                  {extraColumns.length > 0 && (
                    <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
                      +{extraColumns.length}
                    </span>
                  )}
                </button>
                {columnsMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setColumnsMenuOpen(false)}
                    />
                    <div className="absolute right-0 top-10 z-40 w-56 max-h-64 overflow-y-auto rounded-xl border border-strong bg-elevated p-2 shadow-2xl space-y-1 animate-fade-scale">
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
                        Extra Attribute Columns
                      </div>
                      {availableCustomColumns.length === 0 ? (
                        <div className="px-2 py-2 text-xs text-txt-muted">
                          No additional attributes detected.
                        </div>
                      ) : (
                        availableCustomColumns.map((col) => {
                          const checked = extraColumns.includes(col);
                          return (
                            <label
                              key={col}
                              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-txt-primary hover:bg-hover cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setExtraColumns((prev) =>
                                    prev.includes(col)
                                      ? prev.filter((c) => c !== col)
                                      : [...prev, col]
                                  )
                                }
                                className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                              />
                              <span className="truncate">{col}</span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Export Dropdown */}
            <div className="relative">
              <button
                type="button"
                disabled={exportingAll}
                onClick={() => setExportMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-elevated px-2.5 py-1.5 text-xs text-txt-secondary hover:text-txt-primary disabled:opacity-50"
              >
                {exportingAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Export
                <ChevronDown className="h-3 w-3" />
              </button>

              {exportMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setExportMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-10 z-40 w-60 rounded-xl border border-strong bg-elevated p-1.5 shadow-2xl space-y-0.5 animate-fade-scale">
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-txt-primary hover:bg-hover"
                    >
                      <Download className="h-3.5 w-3.5 text-accent" />
                      <div>
                        <div className="font-medium">Export CSV (All Attributes)</div>
                        <div className="text-[10px] text-txt-muted">
                          {displayedObjects.length} loaded objects · all fields
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-txt-primary hover:bg-hover"
                    >
                      <FileJson className="h-3.5 w-3.5 text-emerald-400" />
                      <div>
                        <div className="font-medium">Export JSON</div>
                        <div className="text-[10px] text-txt-muted">
                          Full structured asset payload
                        </div>
                      </div>
                    </button>
                    {workspaceMode === 'live' && authoritativeTotal > displayedObjects.length && (
                      <button
                        type="button"
                        onClick={() => void handleExportAllMatchingLive()}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-accent hover:bg-accent-subtle"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <div>
                          <div className="font-medium">Export All Pages (CSV)</div>
                          <div className="text-[10px] text-txt-muted">
                            Up to 1,000 matching objects from Jira
                          </div>
                        </div>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {searchMode === 'aql' ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-txt-muted">Quick AQL:</span>
                {AQL_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setAqlInput(p.aql);
                      if (!p.aql) {
                        handleClearSearch();
                      } else {
                        setAppliedAql(p.aql);
                        if (workspaceMode === 'live') {
                          void searchLiveAssetsQuick(p.aql, 'aql', currentSchema?.id);
                        }
                      }
                    }}
                    className="rounded-md border border-subtle bg-elevated px-2 py-0.5 text-[11px] text-txt-secondary hover:border-accent/40 hover:text-txt-primary"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-txt-muted">
                {isSearchActive ? (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent-subtle px-2 py-0.5 text-accent">
                    {assetsQueryLabel || `Filtered by "${appliedSerial}"`}
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      className="hover:text-txt-primary font-bold"
                    >
                      ×
                    </button>
                  </span>
                ) : (
                  <span>
                    Serial lookup checks{' '}
                    <span className="font-mono text-txt-secondary">
                      {serialAttributeNames.length > 0
                        ? serialAttributeNames.slice(0, 3).join(', ')
                        : 'Serial Number, Service Tag, Asset Tag, Key & Name'}
                    </span>
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-txt-muted tabular-nums">
                {workspaceMode === 'live'
                  ? `Showing ${displayedObjects.length.toLocaleString()} of ${authoritativeTotal.toLocaleString()} objects`
                  : `${displayedObjects.length.toLocaleString()} objects`}
              </span>
              {workspaceMode === 'live' && !assetsIsLast && !isSearchActive && (
                <button
                  type="button"
                  disabled={assetsLoading}
                  onClick={() =>
                    void loadLiveAssetsScope(currentSchema?.id ?? null, selectedTypeId, true)
                  }
                  className="rounded-md border border-accent/40 bg-accent-subtle px-2 py-0.5 text-[11px] font-semibold text-accent hover:bg-accent/20 disabled:opacity-50"
                >
                  {assetsLoading ? 'Loading...' : 'Load More'}
                </button>
              )}
            </div>
          </div>

          {aqlError && <div className="text-xs text-rose-400">{aqlError}</div>}
        </div>

        {/* Main Center Content */}
        <div className="flex-1 overflow-hidden">
          {viewMode === 'graph' && (
            <AssetDependencyGraph
              objects={displayedObjects}
              allObjects={assetObjects}
              selectedAssetId={selectedAsset?.id ?? null}
              onSelectAsset={handleSelectAsset}
            />
          )}

          {viewMode === 'table' && (
            <div className="h-full overflow-auto pb-16">
              {displayedObjects.length === 0 ? (
                <div className="py-16 text-center text-xs text-txt-muted">
                  {assetsLoading
                    ? 'Searching Assets CMDB...'
                    : 'No matching Asset objects found.'}
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-subtle bg-elevated">
                    <tr className="text-[11px] font-semibold uppercase tracking-wider text-txt-muted">
                      <th className="w-10 px-4 py-2.5">
                        <button
                          type="button"
                          onClick={toggleTableSelectAll}
                          aria-label="Select all visible assets"
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            allTableSelected
                              ? 'border-accent bg-accent text-white'
                              : 'border-strong bg-canvas'
                          }`}
                        >
                          {allTableSelected && <Check className="h-3 w-3" />}
                        </button>
                      </th>
                      <th className="px-3 py-2.5">Key</th>
                      <th className="px-3 py-2.5">Name</th>
                      <th className="px-3 py-2.5">Serial / Service Tag</th>
                      <th className="px-3 py-2.5">Object Type</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Owner</th>
                      {extraColumns.map((col) => (
                        <th key={col} className="px-3 py-2.5 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                      <th className="px-4 py-2.5 text-right">Issues</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {displayedObjects.map((obj) => {
                      const isSel = selectedAsset?.id === obj.id;
                      const isChecked = selectedTableIds.includes(obj.id);
                      return (
                        <tr
                          key={obj.id}
                          onClick={() => handleSelectAsset(obj.id)}
                          onDoubleClick={() => openAssetTab(obj.id)}
                          title="Click to inspect · Double-click to open in top tab"
                          className={`group cursor-pointer transition-colors ${
                            isChecked || isSel ? 'bg-accent-subtle/60' : 'hover:bg-hover/60'
                          }`}
                        >
                          <td
                            className="px-4 density-row"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleTableOne(obj.id);
                            }}
                          >
                            <button
                              type="button"
                              aria-label={`Select ${obj.objectKey}`}
                              className={`flex h-4 w-4 items-center justify-center rounded border ${
                                isChecked
                                  ? 'border-accent bg-accent text-white'
                                  : 'border-strong bg-canvas'
                              }`}
                            >
                              {isChecked && <Check className="h-3 w-3" />}
                            </button>
                          </td>
                          <td className="px-3 density-row font-mono font-semibold text-accent whitespace-nowrap">
                            {obj.objectKey}
                          </td>
                          <td className="px-3 density-row font-medium text-txt-primary">
                            {obj.label}
                          </td>
                          <td className="px-3 density-row font-mono text-[11px] text-txt-secondary whitespace-nowrap">
                            {(() => {
                              const serialInfo = getDisplaySerialInfo(obj);
                              if (!serialInfo) {
                                return <span className="text-txt-muted">—</span>;
                              }
                              const isCopied = copiedSerialId === obj.id;
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleCopySerial(obj.id, serialInfo.value, serialInfo.label);
                                  }}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  title={`Copy ${serialInfo.label}: ${serialInfo.value}`}
                                  aria-label={`Copy ${serialInfo.label} ${serialInfo.value}`}
                                  className="group/sn inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 -mx-1.5 text-left hover:bg-elevated hover:text-accent transition-colors"
                                >
                                  <span>{serialInfo.value}</span>
                                  {isCopied ? (
                                    <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                                  ) : (
                                    <Copy className="h-3 w-3 opacity-45 group-hover/sn:opacity-100 shrink-0" />
                                  )}
                                </button>
                              );
                            })()}
                          </td>
                          <td className="px-3 density-row text-txt-secondary">
                            {obj.objectTypeName}
                          </td>
                          <td className="px-3 density-row">
                            {obj.status ? (
                              <AssetStatusBadge status={obj.status} category={obj.statusCategory} />
                            ) : (
                              <span className="text-txt-muted">—</span>
                            )}
                          </td>
                          <td className="px-3 density-row">
                            <UserAvatar user={obj.owner} size="xs" showName />
                          </td>
                          {extraColumns.map((col) => {
                            const attrVal = obj.attributes.find(
                              (a) => a.name.toLowerCase() === col.toLowerCase()
                            )?.value;
                            return (
                              <td
                                key={col}
                                className="px-3 density-row text-txt-secondary max-w-[180px] truncate"
                              >
                                {attrVal || '—'}
                              </td>
                            );
                          })}
                          <td className="px-4 density-row text-right font-mono text-txt-muted">
                            <span className="inline-flex items-center justify-end gap-2">
                              <span>{obj.connectedIssueKeys.length}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openAssetTab(obj.id);
                                }}
                                title="Open in top tab"
                                aria-label={`Open ${obj.objectKey} in top tab`}
                                className="rounded p-1 text-txt-muted opacity-0 group-hover:opacity-100 hover:bg-elevated hover:text-accent transition-opacity"
                              >
                                <Pin className="h-3 w-3" />
                              </button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {viewMode === 'cards' && (
            <div className="h-full overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 content-start">
              {displayedObjects.map((obj) => {
                const isSel = selectedAsset?.id === obj.id;
                const serialInfo = getDisplaySerialInfo(obj);
                const statusDef =
                  assetTypeAttributes[obj.objectTypeId]?.find(
                    (d) => d.name.toLowerCase() === 'status'
                  ) ??
                  assetTypeAttributes[obj.objectTypeId]?.find((d) => d.kind === 'status');
                const cardStatusOptions =
                  statusDef?.statusOptions && statusDef.statusOptions.length > 0
                    ? statusDef.statusOptions
                    : workspaceMode !== 'live'
                    ? DEMO_DEFAULT_STATUS_OPTIONS
                    : [];
                const statusAttr = obj.attributes.find(
                  (a) =>
                    (statusDef && a.attributeId === statusDef.id) ||
                    a.name.toLowerCase() === 'status' ||
                    a.type === 'status'
                );
                const matchedCardStatus = findMatchingStatusOption(
                  cardStatusOptions,
                  obj.status,
                  statusAttr?.rawValue
                );
                const cardSelectValue = matchedCardStatus
                  ? matchedCardStatus.id
                  : obj.status
                  ? `__current__:${obj.status}`
                  : '';

                return (
                  <div
                    key={obj.id}
                    onClick={() => handleSelectAsset(obj.id)}
                    onDoubleClick={() => openAssetTab(obj.id)}
                    title="Click to inspect · Double-click to open in top tab"
                    className={`cursor-pointer rounded-xl border p-3.5 text-left transition-all ${
                      isSel
                        ? 'border-accent bg-accent-subtle/40'
                        : 'border-subtle bg-surface hover:border-strong hover:bg-elevated'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-accent">
                        {obj.objectKey}
                      </span>
                      <select
                        value={cardSelectValue}
                        onClick={(e) => e.stopPropagation()}
                        onFocus={() => {
                          if (
                            workspaceMode === 'live' &&
                            obj.objectTypeId &&
                            !(assetTypeAttributes[obj.objectTypeId]?.length)
                          ) {
                            void loadObjectTypeAttributes(obj.objectTypeId, obj.schemaId);
                          }
                        }}
                        onChange={(e) => void handleCardStatusChange(obj, e.target.value)}
                        className="rounded-md border border-subtle bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-txt-primary focus:border-accent focus:outline-none"
                      >
                        {(!statusDef?.required || !obj.status) && (
                          <option value="" disabled={Boolean(statusDef?.required)}>
                            — No Status —
                          </option>
                        )}
                        {!matchedCardStatus && obj.status && (
                          <option value={`__current__:${obj.status}`}>{obj.status}</option>
                        )}
                        {cardStatusOptions.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-txt-primary truncate">
                      {obj.label}
                    </div>
                    {serialInfo && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCopySerial(obj.id, serialInfo.value, serialInfo.label);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        title={`Copy ${serialInfo.label}: ${serialInfo.value}`}
                        aria-label={`Copy ${serialInfo.label} ${serialInfo.value}`}
                        className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-md border border-subtle bg-canvas/80 px-2 py-0.5 font-mono text-[11px] text-txt-secondary hover:border-accent/50 hover:text-accent transition-colors"
                      >
                        <span className="truncate">
                          {serialInfo.label}: {serialInfo.value}
                        </span>
                        {copiedSerialId === obj.id ? (
                          <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                        ) : (
                          <Copy className="h-3 w-3 opacity-70 shrink-0" />
                        )}
                      </button>
                    )}
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-txt-muted">
                      <span>{obj.objectTypeName}</span>
                      <CriticalityBadge criticality={obj.criticality} />
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-subtle pt-2 text-[11px]">
                      <UserAvatar user={obj.owner} size="xs" showName />
                      <span className="font-mono text-txt-muted">
                        {obj.references.length} refs · {obj.connectedIssueKeys.length} tickets
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Floating Bulk Asset Edit Bar */}
        {viewMode === 'table' && selectedTableIds.length > 0 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-accent/50 bg-elevated px-4 py-2.5 shadow-2xl animate-fade-scale max-w-[96%]">
            <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-semibold text-white tabular-nums whitespace-nowrap">
              {selectedTableIds.length} selected
            </span>

            <select
              defaultValue=""
              disabled={bulkBusy || bulkStatusChoices.length === 0}
              onChange={(e) => {
                const chosen = e.target.value;
                e.target.value = '';
                if (!chosen) return;
                setBulkBusy(true);
                void bulkUpdateAssets(selectedTableIds, {
                  kind: 'status',
                  displayValue: chosen,
                }).finally(() => setBulkBusy(false));
              }}
              className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-primary disabled:opacity-50"
            >
              <option value="" disabled>
                Set Status...
              </option>
              {bulkStatusChoices.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <div className="w-40">
              <UserPicker
                compact
                placement="top"
                allowUnassigned
                unassignedLabel="Clear Owner"
                placeholder="Set Owner..."
                users={users}
                onSearchRemote={
                  workspaceMode === 'live'
                    ? async (q) => {
                        const res = await dataService.searchUsersLive(q);
                        return res.ok ? res.users : [];
                      }
                    : undefined
                }
                onSelect={(u) => {
                  setBulkBusy(true);
                  void bulkUpdateAssets(selectedTableIds, {
                    kind: 'owner',
                    displayValue: u?.displayName ?? '',
                    rawValue: u?.accountId ?? '',
                  }).finally(() => setBulkBusy(false));
                }}
              />
            </div>

            {editableBulkAttributes.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!effectiveBulkAttrName || bulkBusy) return;
                  setBulkBusy(true);
                  void bulkUpdateAssets(selectedTableIds, {
                    kind: 'attribute',
                    attributeName: effectiveBulkAttrName,
                    displayValue: bulkAttrValue,
                  }).finally(() => setBulkBusy(false));
                }}
                className="flex items-center gap-1"
              >
                <select
                  value={effectiveBulkAttrName}
                  onChange={(e) => setBulkAttrName(e.target.value)}
                  className="rounded-lg border border-subtle bg-surface px-2 py-1 text-xs text-txt-primary max-w-[130px]"
                >
                  {editableBulkAttributes.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <input
                  value={bulkAttrValue}
                  onChange={(e) => setBulkAttrValue(e.target.value)}
                  placeholder="Value..."
                  className="w-28 rounded-lg border border-subtle bg-canvas px-2 py-1 text-xs text-txt-primary focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={bulkBusy || !effectiveBulkAttrName}
                  className="rounded-lg border border-accent/40 bg-accent-subtle px-2 py-1 text-xs font-medium text-accent hover:bg-accent/20 disabled:opacity-40"
                >
                  Apply
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => {
                const chosen = displayedObjects.filter((o) => selectedTableIds.includes(o.id));
                const defs = selectedTypeId ? assetTypeAttributes[selectedTypeId] : undefined;
                const { headers, rows } = buildAssetsCsvMatrix(chosen, defs);
                exportToCsv('cmdb-assets-selected.csv', headers, rows);
                pushToast({ type: 'success', title: `Exported ${chosen.length} selected objects` });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-secondary hover:text-txt-primary"
            >
              <Download className="h-3 w-3" />
              CSV
            </button>

            {(() => {
              const selectedSet = new Set(selectedTableIds);
              const selectedSerials = displayedObjects
                .filter((o) => selectedSet.has(o.id))
                .map((o) => getDisplaySerial(o))
                .filter((s): s is string => Boolean(s));
              if (selectedSerials.length === 0) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(selectedSerials.join('\n')).then((ok) => {
                      if (ok) {
                        setCopiedBulkSerials(true);
                        window.setTimeout(() => setCopiedBulkSerials(false), 1400);
                        pushToast({
                          type: 'success',
                          title: `Copied ${selectedSerials.length} serial${selectedSerials.length === 1 ? '' : 's'}`,
                        });
                      } else {
                        pushToast({
                          type: 'warning',
                          title: 'Could not copy to clipboard',
                        });
                      }
                    });
                  }}
                  title={`Copy ${selectedSerials.length} serial/service tag${selectedSerials.length === 1 ? '' : 's'} to clipboard`}
                  className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs text-txt-secondary hover:text-accent hover:border-accent/40"
                >
                  {copiedBulkSerials ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedBulkSerials ? 'Copied' : 'Copy S/N'}
                </button>
              );
            })()}

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setConfirmBulkDeleteOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </button>

            <button
              type="button"
              onClick={() => setSelectedTableIds([])}
              className="ml-1 text-xs text-txt-muted hover:text-txt-primary"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Right Pane: Expandable Inline-Editable Asset Detail Card */}
      {selectedAsset && (
        <AssetDetailCard
          asset={selectedAsset}
          onSelectAsset={handleSelectAsset}
          onOpenInTab={() => openAssetTab(selectedAsset.id)}
        />
      )}

      <AssetObjectModal
        open={createModalOpen}
        defaultSchemaId={currentSchema?.id ?? ''}
        defaultObjectTypeId={selectedTypeId ?? undefined}
        onClose={() => setCreateModalOpen(false)}
      />

      <ConfirmDialog
        open={confirmBulkDeleteOpen}
        tone="danger"
        title={`Delete ${selectedTableIds.length} asset${selectedTableIds.length === 1 ? '' : 's'}?`}
        description={
          workspaceMode === 'live'
            ? 'These asset objects will be permanently deleted from Jira Cloud Assets CMDB.'
            : 'These asset objects will be permanently deleted from the workspace.'
        }
        confirmLabel={`Delete ${selectedTableIds.length}`}
        onCancel={() => setConfirmBulkDeleteOpen(false)}
        onConfirm={() => {
          const toDelete = [...selectedTableIds];
          setConfirmBulkDeleteOpen(false);
          setSelectedTableIds([]);
          setBulkBusy(true);
          void Promise.all(toDelete.map((id) => deleteAssetObject(id))).finally(() =>
            setBulkBusy(false)
          );
        }}
      />
    </div>
  );
};
