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
  update: (company: Company, resolvedPosting?: string) => boolean;
};
export function put<T extends { id: string }>(items: T[] = [], item: T) {
  return items.some((i) => i.id === item.id)
    ? items.map((i) => (i.id === item.id ? item : i))
    : [...items, item];
}
type Draft = {
  title: string;
  action: string;
  submit: (field: (key: string) => string, data: FormData) => boolean | string;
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
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft>();
  useEffect(() => {
    if (draft) dialog.current?.showModal();
  }, [draft]);
  return (
    <OpenEditor.Provider value={setDraft}>
      {children}
      <dialog
        ref={dialog}
        aria-label={draft?.title}
        onClose={() => {
          setDraft(undefined);
          setError("");
        }}
      >
        {draft && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(
                e.currentTarget,
                (e.nativeEvent as SubmitEvent).submitter,
              );
              const result = draft.submit((key) => {
                const value = String(data.get(key) ?? "");
                const field = e.currentTarget.elements.namedItem(key);
                return field instanceof HTMLTextAreaElement ? value : value.trim();
              }, data);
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
