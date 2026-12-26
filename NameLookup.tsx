import { useEffect, useId, useRef, useState } from "react";

export function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ");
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
}: {
  label: string;
  name: string;
  suggestions: string[];
  known?: string[];
  initial?: string;
  placeholder: string;
  onChange: () => void;
  readOnly?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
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
  const active = expanded ? matches[index] : undefined;
  useEffect(() => {
    if (!expanded) return;
    // Close after click so collapsing the list cannot move the clicked control.
    function outside() {
      if (document.activeElement !== input.current) close();
    }
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [expanded]);
  useEffect(() => {
    if (active)
      document
        .getElementById(id + "-" + index)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, id, index]);
  function update(text: string, show: boolean) {
    setValue(text);
    setOpen(show);
    setIndex(-1);
    onChange();
  }
  function close() {
    setOpen(false);
    setIndex(-1);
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
        required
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
          if (!matches.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            setIndex(
              e.key === "ArrowDown"
                ? (index + 1) % matches.length
                : index <= 0
                  ? matches.length - 1
                  : index - 1,
            );
          }
          if (active && e.key === "Enter") {
            e.preventDefault();
            choose(active);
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
