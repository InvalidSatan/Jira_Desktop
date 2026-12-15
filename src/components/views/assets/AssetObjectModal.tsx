import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Database, Link2, Loader2, Plus, Search, X } from 'lucide-react';
import { dataService } from '../../../services/dataService';
import type {
  AssetAttributeValue,
  AssetCriticality,
  AssetReference,
  AssetReferenceOption,
  AssetStatus,
  AssetTypeAttributeDef,
} from '../../../shared/types';
import { useAppStore } from '../../../store/useAppStore';
import {
  DEMO_DEFAULT_STATUS_OPTIONS,
  findMatchingStatusOption,
  resolveAssetAttributeSubmitPayload,
} from '../../../utils/assetUtils';
import { UserPicker } from '../../common/UserPicker';

interface Props {
  open: boolean;
  defaultSchemaId: string;
  defaultObjectTypeId?: string;
  onClose: () => void;
}

function toAttributeValueType(def: AssetTypeAttributeDef): AssetAttributeValue['type'] {
  switch (def.kind) {
    case 'status':
      return 'status';
    case 'user':
      return 'user';
    case 'date':
    case 'datetime':
      return 'date';
    case 'number':
      return 'number';
    case 'reference':
      return 'reference';
    case 'url':
      return 'url';
    default:
      return 'text';
  }
}

export const AssetObjectModal: React.FC<Props> = ({
  open,
  defaultSchemaId,
  defaultObjectTypeId,
  onClose,
}) => {
  const {
    assetSchemas,
    assetObjectTypes,
    assetObjects,
    assetTypeAttributes,
    users,
    workspaceMode,
    createAssetObject,
    loadObjectTypeAttributes,
    loadAssetReferenceOptions,
  } = useAppStore();

  const [schemaId, setSchemaId] = useState('');
  const [objectTypeId, setObjectTypeId] = useState('');
  const [label, setLabel] = useState('');
  const [loadingDefs, setLoadingDefs] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [missingAttrIds, setMissingAttrIds] = useState<string[]>([]);

  // Schema-driven field drafts
  const [attrDrafts, setAttrDrafts] = useState<Record<string, string>>({});
  const [refSelections, setRefSelections] = useState<Record<string, AssetReferenceOption[]>>({});
  const [openRefAttrId, setOpenRefAttrId] = useState<string | null>(null);
  const [refSearchQuery, setRefSearchQuery] = useState('');
  const [refOptions, setRefOptions] = useState<AssetReferenceOption[]>([]);
  const [refOptionsLoading, setRefOptionsLoading] = useState(false);
  const refSeqRef = useRef(0);
  const wasOpenRef = useRef(false);

  // Fallback generic fields when no schema attributes are defined
  const [fallbackStatus, setFallbackStatus] = useState<AssetStatus>('Operational');
  const [fallbackCriticality, setFallbackCriticality] = useState<AssetCriticality>('Tier 1');
  const [fallbackOwnerAccountId, setFallbackOwnerAccountId] = useState('');
  const [fallbackEnvironment, setFallbackEnvironment] = useState('Production');
  const [fallbackNotesAttr, setFallbackNotesAttr] = useState('');
  const [fallbackRefTargetId, setFallbackRefTargetId] = useState('');
  const [fallbackRefLabel, setFallbackRefLabel] = useState('Depends On');

  // Sync schemaId & objectTypeId cleanly only when modal transitions open
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const initSchemaId =
      (defaultSchemaId && assetSchemas.some((s) => s.id === defaultSchemaId)
        ? defaultSchemaId
        : assetSchemas[0]?.id) ?? '';
    const typesInInitSchema = assetObjectTypes.filter((ot) => ot.schemaId === initSchemaId);
    const initTypeId =
      (defaultObjectTypeId && typesInInitSchema.some((t) => t.id === defaultObjectTypeId)
        ? defaultObjectTypeId
        : typesInInitSchema[0]?.id) ?? '';

    setSchemaId(initSchemaId);
    setObjectTypeId(initTypeId);
    setLabel('');
    setAttrDrafts({});
    setRefSelections({});
    setMissingAttrIds([]);
    setOpenRefAttrId(null);
    setRefSearchQuery('');
    setRefOptions([]);
    setSubmitting(false);
    setFallbackStatus('Operational');
    setFallbackCriticality('Tier 1');
    setFallbackOwnerAccountId(users[0]?.accountId ?? '');
    setFallbackEnvironment('Production');
    setFallbackNotesAttr('');
    setFallbackRefTargetId('');
    setFallbackRefLabel('Depends On');
  }, [open, defaultSchemaId, defaultObjectTypeId, assetSchemas, assetObjectTypes, users]);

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

  const typesInSchema = useMemo(
    () => assetObjectTypes.filter((ot) => ot.schemaId === schemaId),
    [assetObjectTypes, schemaId]
  );

  const effectiveTypeId = typesInSchema.some((t) => t.id === objectTypeId)
    ? objectTypeId
    : typesInSchema[0]?.id ?? '';

  // Load schema attributes whenever object type changes while open
  useEffect(() => {
    if (!open || !effectiveTypeId) return;
    const cached = assetTypeAttributes[effectiveTypeId];
    if (cached && cached.length > 0) {
      setLoadingDefs(false);
      return;
    }
    let cancelled = false;
    setLoadingDefs(true);
    void loadObjectTypeAttributes(effectiveTypeId, schemaId).finally(() => {
      if (!cancelled) setLoadingDefs(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, effectiveTypeId, schemaId, assetTypeAttributes, loadObjectTypeAttributes]);

  const typeDefs = effectiveTypeId ? assetTypeAttributes[effectiveTypeId] ?? [] : [];
  const nameDef = typeDefs.find((d) => d.name.toLowerCase() === 'name');
  const dynamicDefs = useMemo(
    () =>
      typeDefs.filter(
        (d) =>
          d.editable &&
          d.id !== nameDef?.id &&
          !['key', 'created', 'updated'].includes(d.name.toLowerCase())
      ),
    [typeDefs, nameDef?.id]
  );

  // Initialize sensible defaults for required status selects once defs arrive
  useEffect(() => {
    if (!open || dynamicDefs.length === 0) return;
    setAttrDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const d of dynamicDefs) {
        if (next[d.id] !== undefined) continue;
        if (d.kind === 'status' && d.required) {
          const opts =
            d.statusOptions && d.statusOptions.length > 0
              ? d.statusOptions
              : workspaceMode !== 'live'
              ? DEMO_DEFAULT_STATUS_OPTIONS
              : [];
          const preferred =
            opts.find((s) => s.name.toLowerCase() === 'operational') ??
            opts.find((s) => s.name.toLowerCase() === 'active') ??
            opts[0];
          if (preferred) {
            next[d.id] = preferred.id;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [open, dynamicDefs, workspaceMode]);

  // Fetch reference choices when opening a reference attribute picker
  const activeRefDef = dynamicDefs.find((d) => d.id === openRefAttrId && d.kind === 'reference');
  useEffect(() => {
    if (!open || !activeRefDef) return;
    const seq = ++refSeqRef.current;
    const timer = window.setTimeout(() => {
      setRefOptionsLoading(true);
      void loadAssetReferenceOptions(activeRefDef, refSearchQuery.trim(), schemaId).then((res) => {
        if (seq !== refSeqRef.current) return;
        setRefOptionsLoading(false);
        if (res.ok) setRefOptions(res.options);
      });
    }, refSearchQuery.trim() ? 220 : 0);

    return () => window.clearTimeout(timer);
  }, [open, activeRefDef, refSearchQuery, schemaId, loadAssetReferenceOptions]);

  if (!open) return null;

  const setDraft = (attrId: string, val: string) => {
    setAttrDrafts((prev) => ({ ...prev, [attrId]: val }));
    setMissingAttrIds((prev) => prev.filter((id) => id !== attrId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !schemaId || !effectiveTypeId || submitting) return;

    if (dynamicDefs.length > 0) {
      const missing: string[] = [];
      for (const d of dynamicDefs) {
        if (!d.required) continue;
        if (d.kind === 'reference') {
          if ((refSelections[d.id] ?? []).length === 0) missing.push(d.id);
        } else if ((attrDrafts[d.id] ?? '').trim().length === 0) {
          missing.push(d.id);
        }
      }
      if (missing.length > 0) {
        setMissingAttrIds(missing);
        return;
      }

      const builtAttrs: AssetAttributeValue[] = [];
      const builtRefs: AssetReference[] = [];
      let derivedStatus: AssetStatus = '';
      let derivedOwnerAccountId: string | undefined;

      for (const def of dynamicDefs) {
        if (def.kind === 'reference') {
          const sels = refSelections[def.id] ?? [];
          if (sels.length === 0) continue;
          builtAttrs.push({
            attributeId: def.id,
            name: def.name,
            type: 'reference',
            value: sels.map((s) => s.label).join(', '),
            rawValue: sels[0]?.id,
            rawValues: sels.map((s) => s.id),
            refObjectId: sels[0]?.id,
            refObjects: sels,
          });
          for (const s of sels) {
            builtRefs.push({
              targetObjectId: s.id,
              targetKey: s.objectKey,
              targetLabel: s.label,
              label: def.name,
              direction: 'outbound',
            });
          }
          continue;
        }

        const rawDraft = attrDrafts[def.id] ?? '';
        if (!rawDraft.trim()) continue;

        if (def.kind === 'status') {
          const opts =
            def.statusOptions && def.statusOptions.length > 0
              ? def.statusOptions
              : workspaceMode !== 'live'
              ? DEMO_DEFAULT_STATUS_OPTIONS
              : [];
          const matchedChoice = findMatchingStatusOption(opts, rawDraft, rawDraft);
          const statusName = matchedChoice?.name ?? rawDraft.trim();
          const statusRawId = matchedChoice?.id ?? rawDraft.trim();
          if (def.name.toLowerCase() === 'status' || !derivedStatus) {
            derivedStatus = statusName;
          }
          builtAttrs.push({
            attributeId: def.id,
            name: def.name,
            type: 'status',
            value: statusName,
            rawValue: statusRawId,
            ...(matchedChoice?.category !== undefined
              ? { statusCategory: matchedChoice.category }
              : {}),
          });
          continue;
        }

        if (def.kind === 'user') {
          const matchedUser = users.find(
            (u) => u.accountId === rawDraft || u.displayName === rawDraft
          );
          derivedOwnerAccountId = matchedUser?.accountId ?? rawDraft;
          builtAttrs.push({
            attributeId: def.id,
            name: def.name,
            type: 'user',
            value: matchedUser?.displayName ?? rawDraft,
            rawValue: rawDraft,
          });
          continue;
        }

        if (def.kind === 'boolean') {
          const isTrue = rawDraft === 'true';
          builtAttrs.push({
            attributeId: def.id,
            name: def.name,
            type: 'text',
            value: isTrue ? 'Yes' : 'No',
            rawValue: rawDraft,
          });
          continue;
        }

        const resolved = resolveAssetAttributeSubmitPayload(def, rawDraft);
        builtAttrs.push({
          attributeId: def.id,
          name: def.name,
          type: toAttributeValueType(def),
          value: resolved.displayValue,
          rawValue: resolved.rawValue,
        });
      }

      const critAttr = builtAttrs.find((a) => a.name.toLowerCase() === 'criticality');
      const critVal = critAttr?.value as AssetCriticality | undefined;

      setSubmitting(true);
      try {
        const created = await createAssetObject({
          schemaId,
          objectTypeId: effectiveTypeId,
          label: label.trim(),
          status: derivedStatus,
          criticality: critVal,
          ownerAccountId: derivedOwnerAccountId,
          attributes: builtAttrs,
          references: builtRefs,
        });
        if (created) onClose();
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Generic fallback creation when schema has no attribute definitions loaded
    setSubmitting(true);
    try {
      const created = await createAssetObject({
        schemaId,
        objectTypeId: effectiveTypeId,
        label: label.trim(),
        status: fallbackStatus,
        criticality: fallbackCriticality,
        ownerAccountId: fallbackOwnerAccountId || undefined,
        attributes: [
          { name: 'Environment', type: 'text', value: fallbackEnvironment },
          ...(fallbackNotesAttr.trim()
            ? [{ name: 'Details', type: 'text' as const, value: fallbackNotesAttr.trim() }]
            : []),
        ],
        references: fallbackRefTargetId
          ? [
              {
                targetObjectId: fallbackRefTargetId,
                label: fallbackRefLabel || 'Depends On',
                direction: 'outbound',
              },
            ]
          : [],
      });
      if (created) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-amber-600 dark:text-amber-400" />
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

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-txt-muted mb-1">Schema</label>
              <select
                value={schemaId}
                onChange={(e) => {
                  const nextSchema = e.target.value;
                  const nextTypes = assetObjectTypes.filter((ot) => ot.schemaId === nextSchema);
                  setSchemaId(nextSchema);
                  setObjectTypeId(nextTypes[0]?.id ?? '');
                  setAttrDrafts({});
                  setRefSelections({});
                  setMissingAttrIds([]);
                  setOpenRefAttrId(null);
                }}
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
                onChange={(e) => {
                  setObjectTypeId(e.target.value);
                  setAttrDrafts({});
                  setRefSelections({});
                  setMissingAttrIds([]);
                  setOpenRefAttrId(null);
                }}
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
              {nameDef?.name || 'Object Name / Hostname'} <span className="text-rose-500">*</span>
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

          {loadingDefs ? (
            <div className="flex items-center gap-2 py-4 text-xs text-txt-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Loading object type schema attributes...
            </div>
          ) : dynamicDefs.length > 0 ? (
            <div className="space-y-3 border-t border-subtle pt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
                Schema Attributes ({dynamicDefs.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {dynamicDefs.map((def) => {
                  const val = attrDrafts[def.id] ?? '';
                  const isMissing = missingAttrIds.includes(def.id);
                  const borderCls = isMissing
                    ? 'border-rose-500 focus:border-rose-400'
                    : 'border-subtle focus:border-accent';
                  const fullSpan =
                    def.kind === 'textarea' || def.kind === 'reference' ? 'sm:col-span-2' : '';

                  return (
                    <div key={def.id} className={fullSpan}>
                      <label className="block text-[11px] font-medium text-txt-muted mb-1">
                        {def.name} {def.required && <span className="text-rose-500">*</span>}
                      </label>

                      {def.kind === 'status' ? (
                        (() => {
                          const opts =
                            def.statusOptions && def.statusOptions.length > 0
                              ? def.statusOptions
                              : workspaceMode !== 'live'
                              ? DEMO_DEFAULT_STATUS_OPTIONS
                              : [];
                          return (
                            <select
                              value={val}
                              onChange={(e) => setDraft(def.id, e.target.value)}
                              className={`w-full rounded-lg border bg-surface px-2.5 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                            >
                              {(!def.required || !val) && (
                                <option value="" disabled={def.required}>
                                  — Select —
                                </option>
                              )}
                              {opts.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.name}
                                </option>
                              ))}
                            </select>
                          );
                        })()
                      ) : def.kind === 'select' && def.options && def.options.length > 0 ? (
                        <select
                          value={val}
                          onChange={(e) => setDraft(def.id, e.target.value)}
                          className={`w-full rounded-lg border bg-surface px-2.5 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                        >
                          <option value="">— None —</option>
                          {def.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : def.kind === 'boolean' ? (
                        <select
                          value={val}
                          onChange={(e) => setDraft(def.id, e.target.value)}
                          className={`w-full rounded-lg border bg-surface px-2.5 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                        >
                          <option value="">— Unset —</option>
                          <option value="true">Yes (true)</option>
                          <option value="false">No (false)</option>
                        </select>
                      ) : def.kind === 'user' ? (
                        <UserPicker
                          selectedAccountId={val || undefined}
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
                          onSelect={(u) => setDraft(def.id, u?.accountId ?? '')}
                        />
                      ) : def.kind === 'reference' ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(refSelections[def.id] ?? []).map((sel) => (
                              <span
                                key={sel.id}
                                className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent-subtle px-2 py-0.5 text-[11px] font-medium text-accent"
                              >
                                <span className="font-mono text-[10px] opacity-80">
                                  {sel.objectKey}
                                </span>
                                <span>{sel.label}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRefSelections((prev) => ({
                                      ...prev,
                                      [def.id]: (prev[def.id] ?? []).filter((x) => x.id !== sel.id),
                                    }))
                                  }
                                  className="hover:text-txt-primary"
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              </span>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                if (openRefAttrId === def.id) {
                                  setOpenRefAttrId(null);
                                } else {
                                  setOpenRefAttrId(def.id);
                                  setRefSearchQuery('');
                                  setRefOptions([]);
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs text-txt-secondary hover:border-accent/50 hover:text-txt-primary ${
                                isMissing ? 'border-rose-500' : 'border-subtle bg-surface'
                              }`}
                            >
                              <Link2 className="h-3 w-3" />
                              {openRefAttrId === def.id
                                ? 'Close Picker'
                                : def.multiValue
                                ? `Select ${def.referenceObjectTypeName || def.name}...`
                                : (refSelections[def.id]?.length ?? 0) > 0
                                ? `Change ${def.referenceObjectTypeName || def.name}`
                                : `Choose ${def.referenceObjectTypeName || def.name}...`}
                            </button>
                          </div>

                          {openRefAttrId === def.id && (
                            <div className="rounded-xl border border-strong bg-surface p-2 space-y-1.5">
                              <div className="relative">
                                <Search className="absolute left-2.5 top-2 h-3 w-3 text-txt-muted" />
                                <input
                                  value={refSearchQuery}
                                  onChange={(e) => setRefSearchQuery(e.target.value)}
                                  placeholder={`Search ${def.referenceObjectTypeName || def.name}...`}
                                  className="w-full rounded-lg border border-subtle bg-canvas pl-7 pr-7 py-1.5 text-xs text-txt-primary focus:border-accent focus:outline-none"
                                />
                                {refOptionsLoading && (
                                  <Loader2 className="absolute right-2.5 top-2 h-3 w-3 animate-spin text-accent" />
                                )}
                              </div>
                              <div className="max-h-40 overflow-y-auto divide-y divide-subtle rounded-lg border border-subtle bg-canvas">
                                {refOptionsLoading && refOptions.length === 0 ? (
                                  <div className="py-3 text-center text-[11px] text-txt-muted">
                                    Loading reference objects...
                                  </div>
                                ) : refOptions.length === 0 ? (
                                  <div className="py-3 text-center text-[11px] text-txt-muted">
                                    No matching objects found.
                                  </div>
                                ) : (
                                  refOptions.map((opt) => {
                                    const picked = (refSelections[def.id] ?? []).some(
                                      (x) => x.id === opt.id
                                    );
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                          setMissingAttrIds((prev) =>
                                            prev.filter((id) => id !== def.id)
                                          );
                                          if (def.multiValue) {
                                            setRefSelections((prev) => {
                                              const cur = prev[def.id] ?? [];
                                              return {
                                                ...prev,
                                                [def.id]: picked
                                                  ? cur.filter((x) => x.id !== opt.id)
                                                  : [...cur, opt],
                                              };
                                            });
                                          } else {
                                            setRefSelections((prev) => ({
                                              ...prev,
                                              [def.id]: [opt],
                                            }));
                                            setOpenRefAttrId(null);
                                          }
                                        }}
                                        className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs ${
                                          picked
                                            ? 'bg-accent-subtle text-txt-primary'
                                            : 'text-txt-secondary hover:bg-hover hover:text-txt-primary'
                                        }`}
                                      >
                                        <span className="truncate">
                                          <span className="font-mono text-[10px] text-accent mr-1.5">
                                            {opt.objectKey}
                                          </span>
                                          {opt.label}
                                        </span>
                                        {picked && <Check className="h-3 w-3 text-accent shrink-0" />}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : def.kind === 'textarea' ? (
                        <textarea
                          rows={2}
                          value={val}
                          onChange={(e) => setDraft(def.id, e.target.value)}
                          className={`w-full rounded-lg border bg-surface px-3 py-1.5 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                        />
                      ) : (
                        <input
                          type={
                            def.kind === 'date'
                              ? 'date'
                              : def.kind === 'datetime'
                              ? 'datetime-local'
                              : def.kind === 'number'
                              ? 'number'
                              : def.kind === 'url'
                              ? 'url'
                              : def.kind === 'email'
                              ? 'email'
                              : 'text'
                          }
                          step={def.kind === 'number' ? 'any' : undefined}
                          value={val}
                          onChange={(e) => setDraft(def.id, e.target.value)}
                          className={`w-full rounded-lg border bg-surface px-3 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              {missingAttrIds.length > 0 && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                  Please fill all required schema fields highlighted above.
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-txt-muted mb-1">Status</label>
                  <select
                    value={fallbackStatus}
                    onChange={(e) => setFallbackStatus(e.target.value as AssetStatus)}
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
                    value={fallbackCriticality}
                    onChange={(e) => setFallbackCriticality(e.target.value as AssetCriticality)}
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
                    selectedAccountId={fallbackOwnerAccountId || undefined}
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
                    onSelect={(u) => setFallbackOwnerAccountId(u?.accountId ?? '')}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-txt-muted mb-1">
                    Environment
                  </label>
                  <input
                    value={fallbackEnvironment}
                    onChange={(e) => setFallbackEnvironment(e.target.value)}
                    className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-txt-muted mb-1">
                    Specs / Notes
                  </label>
                  <input
                    value={fallbackNotesAttr}
                    onChange={(e) => setFallbackNotesAttr(e.target.value)}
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
                    value={fallbackRefLabel}
                    onChange={(e) => setFallbackRefLabel(e.target.value)}
                    className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-txt-muted mb-1">
                    Depends On / Hosted On
                  </label>
                  <select
                    value={fallbackRefTargetId}
                    onChange={(e) => setFallbackRefTargetId(e.target.value)}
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
            </>
          )}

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
              disabled={!label.trim() || submitting || !effectiveTypeId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              {submitting ? 'Creating...' : 'Create Asset'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
