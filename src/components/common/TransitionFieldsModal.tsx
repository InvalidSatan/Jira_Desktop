import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, X } from 'lucide-react';
import { buildJiraFieldUpdatePayload } from '../../shared/issueFieldUtils';
import type {
  IssueDetailField,
  IssueTransitionOption,
  UserRef,
} from '../../shared/types';
import { UserPicker } from './UserPicker';

interface TransitionFieldsModalProps {
  open: boolean;
  issueKey: string;
  transition: IssueTransitionOption | null;
  users: UserRef[];
  onSearchUsers?: (query: string) => Promise<UserRef[]>;
  onCancel: () => void;
  onConfirm: (fieldsPayload: Record<string, unknown>, comment?: string) => Promise<void> | void;
}

function getInitialFieldValue(field: IssueDetailField): unknown {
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
  if (field.kind === 'users') {
    if (Array.isArray(raw)) {
      return raw.map((u) => String(u?.accountId ?? u)).join(', ');
    }
    return '';
  }
  if (field.kind === 'labels') {
    if (Array.isArray(raw)) return raw.map(String).join(', ');
    return '';
  }
  if (field.kind === 'select') {
    if (raw && typeof raw === 'object') {
      return String(raw.id ?? raw.value ?? raw.name ?? '');
    }
    if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
    return field.required && field.allowedValues?.[0] ? field.allowedValues[0].id : '';
  }
  if (field.kind === 'number') {
    return raw !== null && raw !== undefined ? String(raw) : '';
  }
  return field.displayValue ?? '';
}

function isFieldValueEmpty(val: unknown): boolean {
  if (Array.isArray(val)) return val.length === 0;
  return String(val ?? '').trim().length === 0;
}

export const TransitionFieldsModal: React.FC<TransitionFieldsModalProps> = ({
  open,
  issueKey,
  transition,
  users,
  onSearchUsers,
  onCancel,
  onConfirm,
}) => {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [comment, setComment] = useState('');
  const [missingKeys, setMissingKeys] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const fields = transition?.fields ?? [];

  useEffect(() => {
    if (!open || !transition) return;
    const initial: Record<string, unknown> = {};
    for (const f of transition.fields ?? []) {
      initial[f.key] = getInitialFieldValue(f);
    }
    setValues(initial);
    setComment('');
    setMissingKeys([]);
    setSubmitting(false);
  }, [open, transition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open || !transition) return null;

  const setFieldValue = (key: string, nextVal: unknown) => {
    setValues((prev) => ({ ...prev, [key]: nextVal }));
    setMissingKeys((prev) => prev.filter((k) => k !== key));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const missing = fields
      .filter((f) => f.editable && f.required && isFieldValueEmpty(values[f.key]))
      .map((f) => f.key);
    if (missing.length > 0) {
      setMissingKeys(missing);
      return;
    }

    const payload: Record<string, unknown> = {};
    for (const f of fields) {
      if (!f.editable) continue;
      const val = values[f.key];
      if (!f.required && isFieldValueEmpty(val)) continue;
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
        payload[f.key] = built;
      }
    }

    setSubmitting(true);
    try {
      await onConfirm(payload, comment.trim() || undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-strong bg-elevated shadow-2xl animate-fade-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-xs font-semibold text-accent">{issueKey}</span>
            <ArrowRight className="h-3.5 w-3.5 text-txt-muted shrink-0" />
            <h2 className="truncate text-sm font-semibold text-txt-primary">
              {transition.toStatus.name} ({transition.name})
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          {fields.length > 0 && (
            <div className="space-y-3">
              {fields.map((field) => {
                const val = values[field.key];
                const hasError = missingKeys.includes(field.key);
                const borderCls = hasError
                  ? 'border-rose-500 focus:border-rose-400'
                  : 'border-subtle focus:border-accent';

                return (
                  <div key={field.key}>
                    <label className="block text-[11px] font-medium text-txt-muted mb-1">
                      {field.name}{' '}
                      {field.required && <span className="text-rose-400">*</span>}
                    </label>

                    {field.kind === 'select' && field.allowedValues ? (
                      <select
                        value={String(val ?? '')}
                        onChange={(e) => setFieldValue(field.key, e.target.value)}
                        className={`w-full rounded-lg border bg-surface px-3 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                      >
                        {!field.required && <option value="">None</option>}
                        {field.required && !String(val ?? '') && (
                          <option value="">Select {field.name}...</option>
                        )}
                        {field.allowedValues.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (field.kind === 'multiselect' || field.kind === 'components') &&
                      field.allowedValues ? (
                      <div className="flex flex-wrap gap-1.5 rounded-lg border border-subtle bg-surface p-2 max-h-36 overflow-y-auto">
                        {field.allowedValues.map((opt) => {
                          const currentArr = Array.isArray(val) ? (val as string[]) : [];
                          const checked = currentArr.includes(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setFieldValue(
                                  field.key,
                                  checked
                                    ? currentArr.filter((x) => x !== opt.id)
                                    : [...currentArr, opt.id]
                                )
                              }
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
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
                        onSearchRemote={onSearchUsers}
                        allowUnassigned={!field.required}
                        onSelect={(u) => setFieldValue(field.key, u?.accountId ?? '')}
                      />
                    ) : field.kind === 'textarea' ? (
                      <textarea
                        rows={3}
                        value={String(val ?? '')}
                        onChange={(e) => setFieldValue(field.key, e.target.value)}
                        className={`w-full rounded-lg border bg-surface px-3 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                      />
                    ) : field.kind === 'date' ? (
                      <input
                        type="date"
                        value={String(val ?? '')}
                        onChange={(e) => setFieldValue(field.key, e.target.value)}
                        className={`w-full rounded-lg border bg-surface px-3 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                      />
                    ) : field.kind === 'datetime' ? (
                      <input
                        type="datetime-local"
                        value={String(val ?? '')}
                        onChange={(e) => setFieldValue(field.key, e.target.value)}
                        className={`w-full rounded-lg border bg-surface px-3 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                      />
                    ) : field.kind === 'number' ? (
                      <input
                        type="number"
                        step="any"
                        value={String(val ?? '')}
                        onChange={(e) => setFieldValue(field.key, e.target.value)}
                        className={`w-full rounded-lg border bg-surface px-3 py-2 font-mono text-xs text-txt-primary focus:outline-none ${borderCls}`}
                      />
                    ) : (
                      <input
                        type={field.kind === 'url' ? 'url' : 'text'}
                        value={String(val ?? '')}
                        onChange={(e) => setFieldValue(field.key, e.target.value)}
                        placeholder={
                          field.kind === 'labels' ? 'comma, separated, labels' : undefined
                        }
                        className={`w-full rounded-lg border bg-surface px-3 py-2 text-xs text-txt-primary focus:outline-none ${borderCls}`}
                      />
                    )}

                    {hasError && (
                      <p className="mt-1 text-[11px] text-rose-400">
                        {field.name} is required for this workflow transition.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-txt-muted mb-1">
              Transition Comment (optional)
            </label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Explain status change or resolution notes..."
              className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-txt-primary placeholder:text-txt-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle pt-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-subtle bg-surface px-3.5 py-2 text-xs font-medium text-txt-secondary hover:bg-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {submitting ? 'Transitioning...' : `Move to ${transition.toStatus.name}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
