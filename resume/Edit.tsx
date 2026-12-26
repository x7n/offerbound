import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
export function Edit({
  label,
  children,
  view,
}: {
  label: string;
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
      <button onClick={() => setEditing(!editing)}>
        {editing ? "Done editing" : "Edit " + label}
      </button>
    </>
  );
}
