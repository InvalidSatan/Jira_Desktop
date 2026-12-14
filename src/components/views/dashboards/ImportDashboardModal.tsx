import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { JiraDashboardSummary } from '../../../shared/types';
import { useAppStore } from '../../../store/useAppStore';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const ImportDashboardModal: React.FC<Props> = ({ open, onClose }) => {
  const {
    workspaceMode,
    importedDashboards,
    fetchAvailableDashboards,
    importJiraDashboard,
  } = useAppStore();

  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [available, setAvailable] = useState<JiraDashboardSummary[]>([]);
  const [search, setSearch] = useState('');
  const [importingId, setImportingId] = useState<string | null>(null);

  const loadList = async () => {
    setLoadingList(true);
    setListError(null);
    const res = await fetchAvailableDashboards();
    setLoadingList(false);
    if (!res.ok) {
      setListError(res.error ?? 'Failed to fetch dashboards from Jira Cloud.');
      setAvailable([]);
      return;
    }
    setAvailable(res.dashboards);
  };

  useEffect(() => {
    if (open) {
      setSearch('');
      void loadList();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? available.filter(
          (d) =>
            d.name.toLowerCase().includes(q) ||
            (d.ownerName?.toLowerCase().includes(q) ?? false) ||
            (d.description?.toLowerCase().includes(q) ?? false)
        )
      : available;

    return [...list].sort((a, b) => Number(Boolean(b.isFavourite)) - Number(Boolean(a.isFavourite)));
  }, [available, search]);

  if (!open) return null;

  const handleImport = async (dash: JiraDashboardSummary) => {
    setImportingId(dash.id);
    const created = await importJiraDashboard(dash);
    setImportingId(null);
    if (created) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <LayoutDashboard className="h-4 w-4 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-txt-primary">
                Import {workspaceMode === 'live' ? 'Jira Cloud' : 'Sample Jira'} Dashboard
              </h2>
              <p className="text-[11px] text-txt-muted">
                Pulls gadgets, filter queries, pie charts & 2D matrices into JIRA Desktop
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-subtle bg-surface/60 px-5 py-3 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2 h-3.5 w-3.5 text-txt-muted" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dashboards by name or owner..."
              className="w-full rounded-lg border border-subtle bg-canvas pl-8 pr-3 py-1.5 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loadingList}
            className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-txt-secondary hover:text-txt-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loadingList ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-txt-muted">
              <Loader2 className="h-5 w-5 animate-spin text-accent" />
              <span>Fetching dashboards from Jira...</span>
            </div>
          ) : listError ? (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
              {listError}
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-txt-muted">
              No matching dashboards found.
            </div>
          ) : (
            filtered.map((dash) => {
              const alreadyImported = importedDashboards.some((d) => d.id === dash.id);
              const isImporting = importingId === dash.id;
              return (
                <div
                  key={dash.id}
                  className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border border-subtle bg-surface p-3.5 hover:border-strong transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {dash.isFavourite && (
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400 shrink-0" />
                      )}
                      <span className="truncate text-sm font-semibold text-txt-primary">
                        {dash.name}
                      </span>
                      {alreadyImported && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400 border border-emerald-500/30 shrink-0">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Imported
                        </span>
                      )}
                    </div>
                    {dash.description && (
                      <p className="mt-1 truncate text-xs text-txt-secondary">{dash.description}</p>
                    )}
                    <div className="mt-1 text-[11px] text-txt-muted">
                      {dash.ownerName ? `Owner: ${dash.ownerName}` : 'Shared Dashboard'} · ID:{' '}
                      <span className="font-mono">{dash.id}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isImporting || importingId !== null}
                    onClick={() => void handleImport(dash)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50 shrink-0"
                  >
                    {isImporting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Importing...
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5" />
                        {alreadyImported ? 'Re-Import' : 'Import'}
                      </>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
