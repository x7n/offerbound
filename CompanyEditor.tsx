import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Company, Plan } from "./plan";

export type Context = {
  company: Company;
  plan: Plan;
  update: (company: Company, resolvedPosting?: string) => boolean | Promise<boolean>;
};
export function put<T extends { id: string }>(items: T[] = [], item: T) {
  return items.some((i) => i.id === item.id)
    ? items.map((i) => (i.id === item.id ? item : i))
    : [...items, item];
}
type SaveResult = boolean | string;
type Draft = {
  title: string;
  action: string;
  submit: (field: (key: string) => string, data: FormData) => SaveResult | Promise<SaveResult>;
  children: ReactNode;
};

const OpenEditor = createContext<((draft: Draft) => void) | null>(null);

export function Editor({
  quiet,
  label,
  ...draft
}: Draft & { quiet?: boolean; label?: string }) {
  const open = useContext(OpenEditor);
  if (!open) throw new Error("Missing company editor provider");
  return (
    <button className={quiet ? "quiet" : ""} onClick={() => open(draft)}>
      {label ?? draft.title}
    </button>
  );
}

export function CompanyEditors({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (draft) dialog.current?.showModal();
  }, [draft]);
  return (
    <OpenEditor.Provider value={(next) => {
      // Isolate each editor from queued close events and fields of its predecessor.
      setGeneration(value => value + 1);
      setError("");
      setDraft(next);
    }}>
      {children}
      <dialog
        key={generation}
        ref={dialog}
        aria-label={draft?.title}
        onCancel={(event) => { if (saving) event.preventDefault(); }}
        onClose={() => {
          setDraft(undefined);
        }}
      >
        {draft && (
          <form
            inert={saving}
            onSubmit={async (e) => {
              e.preventDefault();
              if (saving) return;
              const form = e.currentTarget;
              const data = new FormData(
                form,
                (e.nativeEvent as SubmitEvent).submitter,
              );
              let result = draft.submit((key) => {
                const value = String(data.get(key) ?? "");
                const field = form.elements.namedItem(key);
                return field instanceof HTMLTextAreaElement ? value : value.trim();
              }, data);
              if (result instanceof Promise) {
                setSaving(true);
                try {
                  result = await result;
                } catch {
                  result = false;
                } finally {
                  setSaving(false);
                }
              }
              if (result === true) dialog.current?.close();
              else
                setError(
                  result ||
                    "Could not save. Check storage or changes in another tab. Copy your work before reopening.",
                );
            }}
          >
            <h2>{draft.title}</h2>
            {draft.children}
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <button>{draft.action}</button>
              <button
                type="button"
                className="quiet"
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </dialog>
    </OpenEditor.Provider>
  );
}
