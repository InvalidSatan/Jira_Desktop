import React, { useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  Bookmark,
  ChevronDown,
  Cloud,
  Columns3,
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
  AssetObjectType,
  AssetStatus,
  SavedAssetSearch,
} from '../../shared/types';
import { useAppStore } from '../../store/useAppStore';
import {
  buildAssetsCsvMatrix,
  getDisplaySerial,
} from '../../utils/assetUtils';
import { exportToCsv, exportToJson } from '../../utils/formatters';
import { evaluateAql } from '../../utils/queryEngine';
import { resolveAuthoritativeAssetScopeTotal } from '../../utils/workspaceCounts';
import {
  AssetStatusBadge,
  CriticalityBadge,
  UserAvatar,
} from '../common/Badges';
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
    assetTypeAttributes,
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

  useEffect(() => {
    setViewMode(workspaceMode === 'live' ? 'table' : 'graph');
    setSelectedTypeId(null);
    setSerialInput('');
    setAppliedSerial('');
    setAqlInput('');
    setAppliedAql('');
  }, [workspaceMode]);

  useEffect(() => {
    if (selectedTypeId) {
      void loadObjectTypeAttributes(selectedTypeId);
    }
  }, [selectedTypeId, loadObjectTypeAttributes]);

  const currentSchema =
    assetSchemas.find((s) => s.id === activeAssetSchemaId) ?? assetSchemas[0];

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
    assetObjects.find((a) => a.id === selectedAssetId) ?? displayedObjects[0] ?? null;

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

  const handleSelectAsset = (assetId: string) => {
    openAsset(assetId, false);
  };

  const handleSelectSchema = (schemaId: string) => {
    setActiveAssetSchemaId(schemaId);
    setSelectedTypeId(null);
    setAppliedSerial('');
    setAppliedAql('');
    if (workspaceMode === 'live') {
      void loadLiveAssetsScope(schemaId, null);
    }
  };

  const handleSelectObjectType = (typeId: string | null) => {
    setSelectedTypeId(typeId);
    setAppliedSerial('');
    setAppliedAql('');
    if (workspaceMode === 'live') {
      void loadLiveAssetsScope(currentSchema?.id ?? null, typeId);
    }
  };

  const handleClearSearch = () => {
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
          <div className="flex justify-between text-txt-secondary">
            <span>Operational</span>
            <span className="font-mono text-emerald-400 tabular-nums">
              {assetObjects.filter((o) => o.status === 'Operational').length.toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between text-txt-secondary">
            <span>Degraded</span>
            <span className="font-mono text-rose-400 tabular-nums">
              {assetObjects.filter((o) => o.status === 'Degraded').length.toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between text-txt-secondary">
            <span>Maintenance</span>
            <span className="font-mono text-amber-400 tabular-nums">
              {assetObjects.filter((o) => o.status === 'Maintenance').length.toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between text-txt-secondary">
            <span>Retired</span>
            <span className="font-mono text-txt-muted tabular-nums">
              {assetObjects.filter((o) => o.status === 'Retired').length.toLocaleString()}
            </span>
          </div>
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
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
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
            <div className="h-full overflow-auto">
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
                      <th className="px-4 py-2.5">Key</th>
                      <th className="px-3 py-2.5">Name</th>
                      <th className="px-3 py-2.5">Serial Number</th>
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
                  <tbody className="divide-y divide-white/[0.05]">
                    {displayedObjects.map((obj) => {
                      const isSel = selectedAsset?.id === obj.id;
                      return (
                        <tr
                          key={obj.id}
                          onClick={() => handleSelectAsset(obj.id)}
                          onDoubleClick={() => openAssetTab(obj.id)}
                          title="Click to inspect · Double-click to open in top tab"
                          className={`group cursor-pointer transition-colors ${
                            isSel ? 'bg-accent-subtle/60' : 'hover:bg-hover/60'
                          }`}
                        >
                          <td className="px-4 density-row font-mono font-semibold text-accent whitespace-nowrap">
                            {obj.objectKey}
                          </td>
                          <td className="px-3 density-row font-medium text-txt-primary">
                            {obj.label}
                          </td>
                          <td className="px-3 density-row font-mono text-[11px] text-txt-secondary whitespace-nowrap">
                            {getDisplaySerial(obj) ?? '—'}
                          </td>
                          <td className="px-3 density-row text-txt-secondary">
                            {obj.objectTypeName}
                          </td>
                          <td className="px-3 density-row">
                            <AssetStatusBadge status={obj.status} />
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
                const sn = getDisplaySerial(obj);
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
                        value={obj.status}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          void updateAssetObject(obj.id, {
                            status: e.target.value as AssetStatus,
                            objectTypeId: obj.objectTypeId,
                          })
                        }
                        className="rounded-md border border-subtle bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-txt-primary focus:border-accent focus:outline-none"
                      >
                        <option value="Operational">Operational</option>
                        <option value="Degraded">Degraded</option>
                        <option value="Maintenance">Maintenance</option>
                        <option value="Retired">Retired</option>
                      </select>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-txt-primary truncate">
                      {obj.label}
                    </div>
                    {sn && (
                      <div className="mt-1 font-mono text-[11px] text-txt-secondary">
                        S/N: {sn}
                      </div>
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
        onClose={() => setCreateModalOpen(false)}
      />
    </div>
  );
};
