import React, { useEffect, useState } from 'react';
import { Database, Plus, X } from 'lucide-react';
import { dataService } from '../../../services/dataService';
import type { AssetCriticality, AssetStatus } from '../../../shared/types';
import { useAppStore } from '../../../store/useAppStore';
import { UserPicker } from '../../common/UserPicker';

interface Props {
  open: boolean;
  defaultSchemaId: string;
  onClose: () => void;
}

export const AssetObjectModal: React.FC<Props> = ({ open, defaultSchemaId, onClose }) => {
  const {
    assetSchemas,
    assetObjectTypes,
    assetObjects,
    users,
    workspaceMode,
    createAssetObject,
  } = useAppStore();

  const [schemaId, setSchemaId] = useState(defaultSchemaId || assetSchemas[0]?.id || '');
  const typesInSchema = assetObjectTypes.filter((ot) => ot.schemaId === schemaId);
  const [objectTypeId, setObjectTypeId] = useState(typesInSchema[0]?.id ?? '');
  const [label, setLabel] = useState('');
  const [status, setStatus] = useState<AssetStatus>('Operational');
  const [criticality, setCriticality] = useState<AssetCriticality>('Tier 1');
  const [ownerAccountId, setOwnerAccountId] = useState(users[0]?.accountId ?? '');
  const [environment, setEnvironment] = useState('Production');
  const [notesAttr, setNotesAttr] = useState('');
  const [refTargetId, setRefTargetId] = useState('');
  const [refLabel, setRefLabel] = useState('Depends On');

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

  if (!open) return null;

  const effectiveTypeId = typesInSchema.some((t) => t.id === objectTypeId)
    ? objectTypeId
    : typesInSchema[0]?.id ?? '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !schemaId || !effectiveTypeId) return;

    await createAssetObject({
      schemaId,
      objectTypeId: effectiveTypeId,
      label: label.trim(),
      status,
      criticality,
      ownerAccountId: ownerAccountId || undefined,
      attributes: [
        { name: 'Environment', type: 'text', value: environment },
        ...(notesAttr.trim()
          ? [{ name: 'Details', type: 'text' as const, value: notesAttr.trim() }]
          : []),
      ],
      references: refTargetId
        ? [{ targetObjectId: refTargetId, label: refLabel || 'Depends On', direction: 'outbound' }]
        : [],
    });

    setLabel('');
    setNotesAttr('');
    setRefTargetId('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-txt-primary">New CMDB Asset Object</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Schema</label>
              <select
                value={schemaId}
                onChange={(e) => setSchemaId(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
              >
                {assetSchemas.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Object Type
              </label>
              <select
                value={effectiveTypeId}
                onChange={(e) => setObjectTypeId(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
              >
                {typesInSchema.map((ot) => (
                  <option key={ot.id} value={ot.id}>
                    {ot.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-txt-muted mb-1">
              Object Name / Hostname <span className="text-rose-400">*</span>
            </label>
            <input
              required
              autoFocus
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. prod-kafka-01 or Payment Gateway Service"
              className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary focus:border-accent focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AssetStatus)}
                className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-2 text-xs text-txt-primary"
              >
                <option value="Operational">Operational</option>
                <option value="Degraded">Degraded</option>
                <option value="Maintenance">Maintenance</option>
                <option value="Retired">Retired</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Criticality
              </label>
              <select
                value={criticality}
                onChange={(e) => setCriticality(e.target.value as AssetCriticality)}
                className="w-full rounded-lg border border-subtle bg-surface px-2.5 py-2 text-xs text-txt-primary"
              >
                <option value="Tier 0">Tier 0</option>
                <option value="Tier 1">Tier 1</option>
                <option value="Tier 2">Tier 2</option>
                <option value="Tier 3">Tier 3</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Owner</label>
              <UserPicker
                selectedAccountId={ownerAccountId || undefined}
                users={users}
                allowUnassigned
                unassignedLabel="Unassigned"
                onSearchRemote={
                  workspaceMode === 'live'
                    ? async (q) => {
                        const res = await dataService.searchUsersLive(q);
                        return res.ok ? res.users : [];
                      }
                    : undefined
                }
                onSelect={(u) => setOwnerAccountId(u?.accountId ?? '')}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Environment
              </label>
              <input
                value={environment}
                onChange={(e) => setEnvironment(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Specs / Notes
              </label>
              <input
                value={notesAttr}
                onChange={(e) => setNotesAttr(e.target.value)}
                placeholder="e.g. m7i.2xlarge / 3 brokers"
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Relationship Label
              </label>
              <input
                value={refLabel}
                onChange={(e) => setRefLabel(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">
                Depends On / Hosted On
              </label>
              <select
                value={refTargetId}
                onChange={(e) => setRefTargetId(e.target.value)}
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
              >
                <option value="">None</option>
                {assetObjects.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.objectKey} — {a.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-subtle pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-subtle bg-surface px-4 py-2 text-xs text-txt-secondary hover:bg-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!label.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Asset
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
