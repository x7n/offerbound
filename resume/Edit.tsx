import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
export function Edit({
  label,
  beforeEdit,
  children,
  view,
}: {
  label: string;
  beforeEdit?: () => boolean;
  children: ReactNode;
  view: ReactNode;
}) {
  const form = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  useLayoutEffect(() => {
    if (editing)
      form.current
        ?.querySelector<HTMLElement>("input,textarea,button")
        ?.focus();
  }, [editing]);
  return (
    <>
      {editing ? <div ref={form}>{children}</div> : view}
      <button onClick={() => {
        if (!editing && beforeEdit && !beforeEdit()) return;
        setEditing(!editing);
      }}>
        {editing ? "Done editing" : "Edit " + label}
      </button>
    </>
  );
}

export function Field({
  label,
  value,
  update,
  multiline = false,
  hideEmpty = false,
  disabled = false,
}: {
  label: string;
  value: string;
  update: (value: string) => void;
  multiline?: boolean;
  hideEmpty?: boolean;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const control = useRef<HTMLLabelElement>(null);
  useLayoutEffect(() => {
    if (editing)
      control.current?.querySelector<HTMLElement>("input,textarea")?.focus();
    else if (returnFocus.current) trigger.current?.focus();
    returnFocus.current = editing;
  }, [editing]);
  function done() {
    setEditing(false);
  }
  if (hideEmpty && !editing && !value) return null;
  return editing ? (
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape" || (!multiline && e.key === "Enter")) done();
      }}
    >
      <label ref={control}>
        {label}
        {multiline ? (
          <textarea value={value} onChange={(e) => update(e.target.value)} />
        ) : (
          <input value={value} onChange={(e) => update(e.target.value)} />
        )}
      </label>
      <button onClick={done}>Done</button>
    </div>
  ) : (
    <button
      ref={trigger}
      disabled={disabled}
      className="resume-field"
      onClick={() => setEditing(true)}
    >
      <small>{label}</small>
      <span>{value || "Add detail"}</span>
    </button>
  );
}
