import React from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Info,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast, openIssue } = useAppStore();

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-96 max-w-[92vw] flex-col gap-2">
      {toasts.map((toast) => {
        const isTicketAlert = Boolean(toast.issueKey);
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
          ) : toast.type === 'warning' ? (
            <TriangleAlert className="h-4 w-4 text-amber-400 shrink-0" />
          ) : isTicketAlert ? (
            <Bell className="h-4 w-4 text-accent shrink-0" />
          ) : (
            <Info className="h-4 w-4 text-accent shrink-0" />
          );

        const handleOpen = () => {
          if (!toast.issueKey) return;
          openIssue(toast.issueKey);
          dismissToast(toast.id);
        };

        return (
          <div
            key={toast.id}
            onClick={isTicketAlert ? handleOpen : undefined}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-elevated p-3 shadow-2xl animate-slide-in-right transition-colors ${
              isTicketAlert
                ? 'cursor-pointer border-accent/40 hover:border-accent hover:bg-surface'
                : 'border-strong'
            }`}
          >
            <div className="mt-0.5">{icon}</div>
            <div className="flex-1 min-w-0">
              {(toast.badge || toast.issueKey) && (
                <div className="mb-1 flex items-center gap-1.5">
                  {toast.badge && (
                    <span className="rounded border border-accent/35 bg-accent-subtle px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                      {toast.badge}
                    </span>
                  )}
                  {toast.issueKey && (
                    <span className="font-mono text-[11px] font-semibold text-txt-primary">
                      {toast.issueKey}
                    </span>
                  )}
                </div>
              )}

              <div className="text-xs font-semibold text-txt-primary leading-snug">
                {toast.title}
              </div>

              {toast.description && (
                <div className="mt-0.5 line-clamp-2 text-[11px] text-txt-secondary leading-snug">
                  {toast.description}
                </div>
              )}

              {toast.issueKey && (
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpen();
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-accent-hover transition-colors"
                  >
                    <span>{toast.actionLabel ?? 'Open'}</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                dismissToast(toast.id);
              }}
              className="rounded p-0.5 text-txt-muted hover:bg-hover hover:text-txt-primary"
              title="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
