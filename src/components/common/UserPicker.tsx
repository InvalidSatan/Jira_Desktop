import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Search, UserX } from 'lucide-react';
import type { UserRef } from '../../shared/types';
import { UserAvatar } from './Badges';

interface UserPickerProps {
  selectedAccountId?: string;
  selectedUser?: UserRef;
  users: UserRef[];
  onSelect: (user: UserRef | undefined) => void;
  onSearchRemote?: (query: string) => Promise<UserRef[]>;
  allowUnassigned?: boolean;
  unassignedLabel?: string;
  placeholder?: string;
  compact?: boolean;
  placement?: 'bottom' | 'top';
  disabled?: boolean;
}

export const UserPicker: React.FC<UserPickerProps> = ({
  selectedAccountId,
  selectedUser,
  users,
  onSelect,
  onSearchRemote,
  allowUnassigned = false,
  unassignedLabel = 'Unassigned',
  placeholder,
  compact = false,
  placement = 'bottom',
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [remoteUsers, setRemoteUsers] = useState<UserRef[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const resolvedSelected = useMemo(() => {
    if (!selectedAccountId) return selectedUser;
    if (selectedUser && selectedUser.accountId === selectedAccountId) return selectedUser;
    return (
      users.find((u) => u.accountId === selectedAccountId) ??
      remoteUsers.find((u) => u.accountId === selectedAccountId) ??
      selectedUser
    );
  }, [selectedAccountId, selectedUser, users, remoteUsers]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!open || !onSearchRemote) {
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void onSearchRemote(query.trim())
        .then((res) => {
          if (cancelled) return;
          setRemoteUsers(Array.isArray(res) ? res : []);
          setSearching(false);
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteUsers([]);
            setSearching(false);
          }
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, onSearchRemote]);

  const options = useMemo(() => {
    const merged = new Map<string, UserRef>();
    for (const u of users) {
      if (u?.accountId && u?.displayName) merged.set(u.accountId, u);
    }
    for (const u of remoteUsers) {
      if (u?.accountId && u?.displayName && !merged.has(u.accountId)) {
        merged.set(u.accountId, u);
      }
    }
    if (selectedUser?.accountId && !merged.has(selectedUser.accountId)) {
      merged.set(selectedUser.accountId, selectedUser);
    }

    const q = query.trim().toLowerCase();
    const list = Array.from(merged.values()).filter((u) => {
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        (u.emailAddress ?? '').toLowerCase().includes(q)
      );
    });

    return list
      .sort((a, b) => {
        if (q) {
          const aStarts = a.displayName.toLowerCase().startsWith(q) ? 0 : 1;
          const bStarts = b.displayName.toLowerCase().startsWith(q) ? 0 : 1;
          if (aStarts !== bStarts) return aStarts - bStarts;
        }
        return a.displayName.localeCompare(b.displayName);
      })
      .slice(0, 25);
  }, [users, remoteUsers, selectedUser, query]);

  const showUnassignedRow = allowUnassigned && (!query.trim() || unassignedLabel.toLowerCase().includes(query.trim().toLowerCase()));
  const totalNavigable = (showUnassignedRow ? 1 : 0) + options.length;

  useEffect(() => {
    if (activeIndex >= totalNavigable) {
      setActiveIndex(0);
    }
  }, [totalNavigable, activeIndex]);

  const commitIndex = (idx: number) => {
    if (showUnassignedRow && idx === 0) {
      onSelect(undefined);
      setOpen(false);
      return;
    }
    const userIdx = showUnassignedRow ? idx - 1 : idx;
    const picked = options[userIdx];
    if (picked) {
      onSelect(picked);
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border border-subtle bg-elevated text-left text-xs text-txt-primary hover:border-strong focus:border-accent focus:outline-none disabled:opacity-50 ${
          compact ? 'px-2.5 py-1' : 'px-2.5 py-1.5'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {resolvedSelected ? (
            <>
              <UserAvatar user={resolvedSelected} size="xs" />
              <span className="truncate">{resolvedSelected.displayName}</span>
            </>
          ) : (
            <span className="truncate text-txt-muted">
              {placeholder ?? (allowUnassigned ? unassignedLabel : 'Select user...')}
            </span>
          )}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-txt-muted" />
      </button>

      {open && (
        <div
          className={`absolute left-0 z-40 w-64 min-w-full overflow-hidden rounded-xl border border-strong bg-surface shadow-2xl ${
            placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          <div className="flex items-center gap-1.5 border-b border-subtle px-2.5 py-1.5 bg-elevated/60">
            <Search className="h-3.5 w-3.5 text-txt-muted shrink-0" />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (totalNavigable > 0) setActiveIndex((i) => (i + 1) % totalNavigable);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (totalNavigable > 0) {
                    setActiveIndex((i) => (i - 1 + totalNavigable) % totalNavigable);
                  }
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (totalNavigable > 0) commitIndex(activeIndex);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              placeholder="Search people..."
              className="min-w-0 flex-1 bg-transparent text-xs text-txt-primary placeholder:text-txt-muted focus:outline-none"
            />
            {searching && <Loader2 className="h-3.5 w-3.5 animate-spin text-accent shrink-0" />}
          </div>

          <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
            {showUnassignedRow && (
              <button
                type="button"
                onClick={() => {
                  onSelect(undefined);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                  activeIndex === 0
                    ? 'bg-accent-subtle text-accent'
                    : 'text-txt-secondary hover:bg-hover'
                }`}
              >
                <span className="flex items-center gap-2">
                  <UserX className="h-3.5 w-3.5 text-txt-muted" />
                  <span>{unassignedLabel}</span>
                </span>
                {!resolvedSelected && <Check className="h-3.5 w-3.5 text-accent" />}
              </button>
            )}

            {options.length === 0 && !searching && !showUnassignedRow && (
              <div className="px-2.5 py-3 text-center text-xs text-txt-muted">
                No matching users found.
              </div>
            )}

            {options.map((u, idx) => {
              const rowIdx = showUnassignedRow ? idx + 1 : idx;
              const isSelected = resolvedSelected?.accountId === u.accountId;
              return (
                <button
                  key={u.accountId}
                  type="button"
                  onClick={() => {
                    onSelect(u);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                    rowIdx === activeIndex
                      ? 'bg-accent-subtle text-accent'
                      : 'text-txt-primary hover:bg-hover'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <UserAvatar user={u} size="xs" />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{u.displayName}</div>
                      {u.emailAddress && (
                        <div className="truncate text-[10px] text-txt-muted">{u.emailAddress}</div>
                      )}
                    </div>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 text-accent shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
