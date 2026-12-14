import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Bold,
  CheckSquare,
  Code,
  Edit3,
  Eye,
  FileCode,
  Heading,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Quote,
} from 'lucide-react';
import { textToAdf, type AdfMentionCandidate } from '../../shared/adf';
import type { IssueAttachment, UserRef } from '../../shared/types';
import { getModifierLabels } from '../../utils/platform';
import { AdfRenderer } from './AdfRenderer';
import { UserAvatar } from './Badges';

interface RichAdfComposerProps {
  value: string;
  onChange: (next: string) => void;
  users: UserRef[];
  onSearchUsers?: (query: string) => Promise<UserRef[]>;
  mentionedUsers: AdfMentionCandidate[];
  onMentionUser: (user: AdfMentionCandidate) => void;
  attachments?: IssueAttachment[];
  placeholder?: string;
  rows?: number;
  tone?: 'default' | 'internal';
  onSubmit?: () => void;
  leftFooterSlot?: React.ReactNode;
  rightFooterSlot?: React.ReactNode;
  autoFocus?: boolean;
  mentionPlacement?: 'top' | 'bottom';
}

interface MentionMatchState {
  startIndex: number;
  endIndex: number;
  query: string;
}

const MENTION_TRIGGER_RE = /(?:^|[\s([{-])@([^\s@]{0,32})$/;

function detectMentionTrigger(text: string, caret: number): MentionMatchState | null {
  const before = text.slice(0, caret);
  const match = MENTION_TRIGGER_RE.exec(before);
  if (!match) return null;
  const query = match[1] ?? '';
  const atIndex = caret - query.length - 1;
  if (atIndex < 0 || before[atIndex] !== '@') return null;
  return {
    startIndex: atIndex,
    endIndex: caret,
    query,
  };
}

export const RichAdfComposer: React.FC<RichAdfComposerProps> = ({
  value,
  onChange,
  users,
  onSearchUsers,
  mentionedUsers,
  onMentionUser,
  attachments,
  placeholder,
  rows = 4,
  tone = 'default',
  onSubmit,
  leftFooterSlot,
  rightFooterSlot,
  autoFocus = false,
  mentionPlacement = 'top',
}) => {
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [mentionMatch, setMentionMatch] = useState<MentionMatchState | null>(null);
  const [activeMentionIdx, setActiveMentionIdx] = useState(0);
  const [remoteUsers, setRemoteUsers] = useState<UserRef[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mods = getModifierLabels();

  const refreshMentionState = (text: string, caret: number | null) => {
    if (caret === null || caret < 0) {
      setMentionMatch(null);
      return;
    }
    const found = detectMentionTrigger(text, caret);
    setMentionMatch((prev) => {
      if (!found) return null;
      if (prev && prev.query !== found.query) {
        setActiveMentionIdx(0);
      }
      return found;
    });
  };

  useEffect(() => {
    if (tab !== 'write' || !mentionMatch || !onSearchUsers) {
      setRemoteUsers([]);
      setSearchingRemote(false);
      return;
    }

    let cancelled = false;
    setSearchingRemote(true);
    const handle = window.setTimeout(() => {
      void onSearchUsers(mentionMatch.query)
        .then((fetched) => {
          if (cancelled) return;
          setRemoteUsers(Array.isArray(fetched) ? fetched : []);
          setSearchingRemote(false);
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteUsers([]);
            setSearchingRemote(false);
          }
        });
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [tab, mentionMatch?.query, onSearchUsers]);

  const mentionSuggestions = useMemo(() => {
    if (!mentionMatch) return [];
    const q = mentionMatch.query.trim().toLowerCase();
    const merged = new Map<string, UserRef>();
    for (const u of users) {
      if (u?.accountId && u?.displayName) merged.set(u.accountId, u);
    }
    for (const u of remoteUsers) {
      if (u?.accountId && u?.displayName && !merged.has(u.accountId)) {
        merged.set(u.accountId, u);
      }
    }

    const filtered = Array.from(merged.values()).filter((u) => {
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        (u.emailAddress ?? '').toLowerCase().includes(q)
      );
    });

    return filtered
      .sort((a, b) => {
        const aStarts = q && a.displayName.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = q && b.displayName.toLowerCase().startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return a.displayName.localeCompare(b.displayName);
      })
      .slice(0, 8);
  }, [mentionMatch, users, remoteUsers]);

  useEffect(() => {
    if (activeMentionIdx >= mentionSuggestions.length) {
      setActiveMentionIdx(0);
    }
  }, [mentionSuggestions.length, activeMentionIdx]);

  const focusAndSelect = (start: number, end: number) => {
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    });
  };

  const applyWrap = (prefix: string, suffix: string, fallbackPlaceholder: string) => {
    if (tab !== 'write') setTab('write');
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const body = selected || fallbackPlaceholder;
    const next = `${value.slice(0, start)}${prefix}${body}${suffix}${value.slice(end)}`;
    onChange(next);
    const innerStart = start + prefix.length;
    focusAndSelect(innerStart, innerStart + body.length);
  };

  const applyLinePrefix = (linePrefix: string) => {
    if (tab !== 'write') setTab('write');
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;

    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const rawLineEnd = value.indexOf('\n', end);
    const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;

    const block = value.slice(lineStart, lineEnd);
    const prefixed = block
      .split('\n')
      .map((line, idx) => {
        if (linePrefix === '1. ') return `${idx + 1}. ${line}`;
        return `${linePrefix}${line}`;
      })
      .join('\n');

    const next = `${value.slice(0, lineStart)}${prefixed}${value.slice(lineEnd)}`;
    onChange(next);
    focusAndSelect(lineStart + prefixed.length, lineStart + prefixed.length);
  };

  const applyCodeBlock = () => {
    if (tab !== 'write') setTab('write');
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || 'code snippet';
    const needsLeadingNl = start > 0 && value[start - 1] !== '\n' ? '\n' : '';
    const needsTrailingNl = end < value.length && value[end] !== '\n' ? '\n' : '';
    const inserted = `${needsLeadingNl}\`\`\`\n${selected}\n\`\`\`${needsTrailingNl}`;
    const next = `${value.slice(0, start)}${inserted}${value.slice(end)}`;
    onChange(next);
    const innerStart = start + needsLeadingNl.length + 4;
    focusAndSelect(innerStart, innerStart + selected.length);
  };

  const applyLink = () => {
    if (tab !== 'write') setTab('write');
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const isUrl = /^https?:\/\//i.test(selected.trim());
    const label = isUrl ? 'link text' : selected || 'link text';
    const url = isUrl ? selected.trim() : 'https://';
    const inserted = `[${label}](${url})`;
    const next = `${value.slice(0, start)}${inserted}${value.slice(end)}`;
    onChange(next);
    if (isUrl) {
      focusAndSelect(start + 1, start + 1 + label.length);
    } else {
      const urlStart = start + 1 + label.length + 2;
      focusAndSelect(urlStart, urlStart + url.length);
    }
  };

  const triggerMentionInsert = () => {
    if (tab !== 'write') setTab('write');
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? value.length;
    const needsSpace = caret > 0 && !/[\s([{-]/.test(value[caret - 1]);
    const token = needsSpace ? ' @' : '@';
    const next = `${value.slice(0, caret)}${token}${value.slice(el?.selectionEnd ?? caret)}`;
    const newCaret = caret + token.length;
    onChange(next);
    setActiveMentionIdx(0);
    setMentionMatch({ startIndex: newCaret - 1, endIndex: newCaret, query: '' });
    focusAndSelect(newCaret, newCaret);
  };

  const selectMention = (user: UserRef) => {
    if (!mentionMatch) return;
    const displayName = user.displayName.replace(/^@+/, '').trim();
    const inserted = `@${displayName} `;
    const next =
      value.slice(0, mentionMatch.startIndex) +
      inserted +
      value.slice(mentionMatch.endIndex);
    const nextCaret = mentionMatch.startIndex + inserted.length;
    onMentionUser({ accountId: user.accountId, displayName });
    onChange(next);
    setMentionMatch(null);
    focusAndSelect(nextCaret, nextCaret);
  };

  const previewDoc = useMemo(() => {
    if (tab !== 'preview' || !value.trim()) return undefined;
    return textToAdf(value, { mentionUsers: mentionedUsers });
  }, [tab, value, mentionedUsers]);

  const containerClasses =
    tone === 'internal'
      ? 'border-amber-500/35 bg-amber-500/5 focus-within:border-amber-400'
      : 'border-subtle bg-canvas focus-within:border-accent';

  return (
    <div className="space-y-2">
      <div className={`relative rounded-xl border transition-colors ${containerClasses}`}>
        {/* Formatting Toolbar & Write/Preview Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-subtle/80 bg-elevated/50 px-2 py-1.5 rounded-t-xl">
          <div className="flex flex-wrap items-center gap-0.5">
            <button
              type="button"
              onClick={() => applyWrap('**', '**', 'bold text')}
              title={`Bold (${mods.bold})`}
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyWrap('*', '*', 'italic text')}
              title={`Italic (${mods.italic})`}
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyWrap('`', '`', 'code')}
              title="Inline code"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <Code className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={applyCodeBlock}
              title="Code block"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <FileCode className="h-3.5 w-3.5" />
            </button>
            <span className="mx-1 h-3.5 w-px bg-subtle" />
            <button
              type="button"
              onClick={() => applyLinePrefix('### ')}
              title="Heading"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <Heading className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyLinePrefix('- ')}
              title="Bullet list"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyLinePrefix('1. ')}
              title="Numbered list"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <ListOrdered className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyLinePrefix('- [ ] ')}
              title="Checklist"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <CheckSquare className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyLinePrefix('> ')}
              title="Blockquote"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <Quote className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={applyLink}
              title="Link"
              className="rounded p-1 text-txt-secondary hover:bg-hover hover:text-txt-primary"
            >
              <Link2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={triggerMentionInsert}
              title="Mention user (@)"
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-[11px] font-medium text-txt-secondary hover:bg-hover hover:text-accent"
            >
              <AtSign className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center rounded-md border border-subtle bg-canvas p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setTab('write')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                tab === 'write'
                  ? 'bg-accent-subtle text-accent'
                  : 'text-txt-muted hover:text-txt-primary'
              }`}
            >
              <Edit3 className="h-3 w-3" />
              Write
            </button>
            <button
              type="button"
              onClick={() => {
                setMentionMatch(null);
                setTab('preview');
              }}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                tab === 'preview'
                  ? 'bg-accent-subtle text-accent'
                  : 'text-txt-muted hover:text-txt-primary'
              }`}
            >
              <Eye className="h-3 w-3" />
              Preview
            </button>
          </div>
        </div>

        {/* Editor or ADF Preview */}
        {tab === 'write' ? (
          <div className="relative">
            <textarea
              ref={textareaRef}
              autoFocus={autoFocus}
              rows={rows}
              value={value}
              onChange={(e) => {
                const next = e.target.value;
                onChange(next);
                refreshMentionState(next, e.target.selectionStart);
              }}
              onClick={(e) => refreshMentionState(value, e.currentTarget.selectionStart)}
              onKeyUp={(e) => {
                if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
                  refreshMentionState(value, e.currentTarget.selectionStart);
                }
              }}
              onKeyDown={(e) => {
                if (mentionMatch && mentionSuggestions.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveMentionIdx((idx) => (idx + 1) % mentionSuggestions.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveMentionIdx(
                      (idx) => (idx - 1 + mentionSuggestions.length) % mentionSuggestions.length
                    );
                    return;
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    const picked = mentionSuggestions[activeMentionIdx] ?? mentionSuggestions[0];
                    if (picked) selectMention(picked);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setMentionMatch(null);
                    return;
                  }
                } else if (mentionMatch && e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setMentionMatch(null);
                  return;
                }

                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && onSubmit) {
                  e.preventDefault();
                  onSubmit();
                  return;
                }
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
                  e.preventDefault();
                  applyWrap('**', '**', 'bold text');
                  return;
                }
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
                  e.preventDefault();
                  applyWrap('*', '*', 'italic text');
                }
              }}
              placeholder={placeholder}
              className="w-full resize-y bg-transparent px-3 py-2 text-xs leading-relaxed text-txt-primary placeholder:text-txt-muted focus:outline-none"
            />

            {/* @mention Autocomplete Popover */}
            {mentionMatch && (mentionSuggestions.length > 0 || searchingRemote) && (
              <div
                className={`absolute left-3 right-3 z-30 max-h-56 overflow-y-auto rounded-xl border border-strong bg-surface p-1.5 shadow-xl ${
                  mentionPlacement === 'bottom' ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
                }`}
              >
                <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-txt-muted">
                  <span>Mention user</span>
                  {searchingRemote && <Loader2 className="h-3 w-3 animate-spin text-accent" />}
                </div>
                {mentionSuggestions.length === 0 ? (
                  <div className="px-2.5 py-2 text-xs text-txt-muted">Searching users...</div>
                ) : (
                  mentionSuggestions.map((u, idx) => (
                    <button
                      key={u.accountId}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectMention(u);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                        idx === activeMentionIdx
                          ? 'bg-accent-subtle text-accent'
                          : 'text-txt-primary hover:bg-hover'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <UserAvatar user={u} size="xs" />
                        <span className="truncate font-medium">{u.displayName}</span>
                      </div>
                      {u.emailAddress && (
                        <span className="truncate text-[10px] text-txt-muted max-w-[180px]">
                          {u.emailAddress}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="min-h-[88px] px-3 py-2.5">
            {previewDoc ? (
              <AdfRenderer adf={previewDoc} attachments={attachments} />
            ) : (
              <p className="text-xs italic text-txt-muted">Nothing to preview yet.</p>
            )}
          </div>
        )}
      </div>

      {(leftFooterSlot || rightFooterSlot) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">{leftFooterSlot}</div>
          <div className="flex flex-wrap items-center gap-2">{rightFooterSlot}</div>
        </div>
      )}
    </div>
  );
};
