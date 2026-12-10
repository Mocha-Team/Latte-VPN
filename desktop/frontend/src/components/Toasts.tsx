import { useEffect } from "react";

export type NoticeTone = "info" | "error";

export interface Notice {
  id: number;
  text: string;
  tone: NoticeTone;
}

export function ToastStack({ notices, onDismiss }: { notices: Notice[]; onDismiss: (id: number) => void }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-stretch gap-2">
      {notices.map((n) => (
        <Toast key={n.id} notice={n} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(notice.id), notice.tone === "error" ? 6000 : 4000);
    return () => window.clearTimeout(timer);
  }, [notice, onDismiss]);

  const error = notice.tone === "error";
  return (
    <button
      type="button"
      onClick={() => onDismiss(notice.id)}
      className={`toast-in pointer-events-auto flex items-center gap-3 rounded-2xl border bg-mocha-elevated/95 px-4 py-3 text-left text-[13px] shadow-[0_12px_40px_rgba(0,0,0,0.5)] backdrop-blur ${error ? "border-mocha-danger/30 text-red-200" : "border-mocha-bordervisible text-mocha-primary"}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${error ? "bg-mocha-danger" : "bg-mocha-gold"}`} />
      <span className="min-w-0 flex-1">{notice.text}</span>
    </button>
  );
}
