import { useEffect, useId, useRef, useState } from "react";

export function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export function roleKey(role: { title: string; level: string; location: string }) {
  return JSON.stringify([role.title, role.level, role.location].map(value => normalizeName(value).toLowerCase()));
}

export default function NameLookup({
  label,
  name,
  suggestions,
  known = [],
  initial = "",
  placeholder,
  onChange,
  readOnly,
  required = true,
}: {
  label: string;
  name: string;
  suggestions: string[];
  known?: string[];
  initial?: string;
  placeholder: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  required?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const query = normalizeName(value).toLowerCase();
  const titles = new Map<string, string>();
  for (const title of [...known, ...suggestions]) {
    const key = title.toLowerCase();
    if (!titles.has(key) && key.includes(query)) titles.set(key, title);
  }
  const matches = [...titles.values()]
    .sort((a, b) => {
      const rank = (title: string) =>
        Number(known.includes(title)) * 2 +
        Number(title.toLowerCase().startsWith(query));
      return rank(b) - rank(a);
    })
    .slice(0, 5);
  const expanded = open && !!matches.length;
  const index = highlight ? matches.indexOf(highlight) : -1;
  const active = matches[index];
  useEffect(() => {
    if (!open) return;
    // Close after click so collapsing the list cannot move the clicked control.
    function outside() {
      if (document.activeElement !== input.current) close();
    }
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [open]);
  useEffect(() => {
    if (active)
      document
        .getElementById(id + "-" + index)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, id, index]);
  function update(text: string, show: boolean) {
    setValue(text);
    setOpen(show);
    setHighlight(undefined);
    onChange(text);
  }
  function close() {
    setOpen(false);
    setHighlight(undefined);
  }
  function choose(title: string) {
    update(title, false);
    input.current?.focus();
  }
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={input}
        name={name}
        role="combobox"
        aria-autocomplete="list"
        aria-controls={id + "-options"}
        aria-expanded={expanded}
        aria-activedescendant={active ? id + "-" + index : undefined}
        required={required}
        maxLength={100}
        autoComplete="off"
        placeholder={placeholder}
        readOnly={readOnly}
        value={value}
        onChange={(e) => update(e.target.value, !!e.target.value.trim())}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || readOnly) return;
          if (e.key === "Tab") close();
          if (e.key === "Escape" && expanded) {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
          if (highlight && e.key === "Enter") {
            e.preventDefault();
            if (active) choose(active);
            else close();
            return;
          }
          if (!matches.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            const next =
              e.key === "ArrowDown"
                ? (index + 1) % matches.length
                : index <= 0
                  ? matches.length - 1
                  : index - 1;
            setHighlight(matches[next]);
          }
        }}
      />
      <ul
        id={id + "-options"}
        className="matches"
        role="listbox"
        aria-label={
          name === "title" ? "Role suggestions" : "Company suggestions"
        }
        hidden={!expanded}
      >
        {matches.map((n, i) => (
          <li
            key={n}
            id={id + "-" + i}
            role="option"
            aria-selected={active === n}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(n)}
          >
            {n}
            {name === "title" && (
              <span>
                {known.includes(n)
                  ? "Saved at this company"
                  : "General suggestion"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
