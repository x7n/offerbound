import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Company, Plan } from "./plan";

export type Context = {
  company: Company;
  plan: Plan;
  update: (company: Company) => boolean;
};
export function put<T extends { id: string }>(items: T[] = [], item: T) {
  return items.some((i) => i.id === item.id)
    ? items.map((i) => (i.id === item.id ? item : i))
    : [...items, item];
}
export function Editor({
  title,
  action,
  submit,
  children,
  quiet = false,
  label,
}: {
  title: string;
  action: string;
  submit: (field: (key: string) => string, data: FormData) => boolean | string;
  children: ReactNode;
  quiet?: boolean;
  label?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  // Bind the form to the storage revision it opened on, including across tab updates.
  const [draft, setDraft] = useState<{
    submit: typeof submit;
    children: ReactNode;
  }>();
  useEffect(() => {
    if (draft) dialog.current?.showModal();
  }, [draft]);
  return (
    <>
      <button
        className={quiet ? "quiet" : ""}
        onClick={() => {
          setError("");
          setDraft({ submit, children });
        }}
      >
        {label ?? title}
      </button>
      <dialog
        ref={dialog}
        aria-label={title}
        onClose={() => setDraft(undefined)}
      >
        {draft && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(
                e.currentTarget,
                (e.nativeEvent as SubmitEvent).submitter,
              );
              const result = draft.submit(
                (k) => String(data.get(k) ?? "").trim(),
                data,
              );
              if (result === true) dialog.current?.close();
              else
                setError(
                  result ||
                    "Could not save. Check storage or changes in another tab. Copy your work before reopening.",
                );
            }}
          >
            <h2>{title}</h2>
            {draft.children}
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <button>{action}</button>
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
    </>
  );
}
