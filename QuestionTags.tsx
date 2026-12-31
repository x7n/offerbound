import { useEffect, useId, useRef, useState } from "react";

// Keep free-form labels distinct from built-in category IDs in one picker.
const tagPrefix = "tag:";
export const tagKey = (label: string) => tagPrefix + label;
export const tagLabel = (key: string) => key.slice(tagPrefix.length);

export function QuestionTags({
  name, options, selected, onChange, labelsById,
}: {
  name: "categoryFilter" | "categoryIds" | "companies" | "roles";
  options: Map<string, string>;
  labelsById?: ReadonlyMap<string, string>;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const authoring = name === "categoryIds";
  const categories = authoring || name === "categoryFilter";
  const roles = name === "roles";
  const label = roles ? "Find a role" : categories ? "Find a category" : "Find another company";
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const search = query.trim().toLowerCase();
  const expanded = open && (categories || roles || !!search);
  const identity = (key: string) => authoring ? key.toLowerCase() : key;
  const selectedKeys = new Set(selected.map(identity));
  const searchLabel = ([key, title]: [string, string]) =>
    authoring && key.startsWith(tagPrefix) ? tagLabel(key).toLowerCase() :
      labelsById?.get(key) ?? title.toLowerCase();
  const matches = search || categories || roles ? Array.from(options).filter(option =>
    !selectedKeys.has(identity(option[0])) && searchLabel(option).includes(search),
  ) : [];
  if (authoring && search) {
    // Both a scoring category and a shared tag can match exactly.
    matches.sort((a, b) => Number(searchLabel(b) === search) - Number(searchLabel(a) === search));
  } else if (labelsById && search) {
    const exact = matches.findIndex(([key]) => labelsById.get(key) === search);
    if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  }
  if (name === "companies") matches.splice(6);
  if (authoring) {
    // Keep shared suggestions reachable even when all six scoring slots are full.
    const remaining = matches.splice(6);
    matches.push(...remaining.filter(([key]) => key.startsWith(tagPrefix)));
  }
  if (authoring && search && !selectedKeys.has(tagKey(search)) &&
      !Array.from(options.keys()).some(key => identity(key) === tagKey(search)))
    matches.push([tagKey(query.trim()), "Add “" + query.trim() + "”"]);
  const highlight = expanded && matches[active] ? id + "-" + active : undefined;
  useEffect(() => {
    if (highlight) document.getElementById(highlight)?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  function close() {
    setOpen(false);
    setActive(-1);
  }
  function toggle(key: string) {
    const value = identity(key);
    onChange(selectedKeys.has(value) ? selected.filter(k => identity(k) !== value) : [...selected, key]);
    setQuery("");
    input.current?.focus();
    close();
  }

  return (
    <div className="question-picker" data-name={name}>
      <div className="question-tags" aria-live="polite">
        {selected.map(key => (
          <span key={key}>
            {authoring && key.startsWith(tagPrefix)
              ? <input type="hidden" name="tags" value={tagLabel(key)} />
              : <input type="hidden" name={name} value={key} />}
            <button type="button" aria-label={"Remove " + (options.get(key) ?? key)} onClick={() => toggle(key)}>
              {(options.get(key) ?? key)} <span aria-hidden="true">×</span>
            </button>
          </span>
        ))}
      </div>
      <input
        ref={input}
        role="combobox"
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={highlight}
        autoComplete="off"
        placeholder={roles ? "Search roles" : categories ? "Type to find a category" : "Type to add a company"}
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={event => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          const key = event.key;
          if (key === "Escape" && expanded) {
            event.preventDefault();
            close();
          } else if (key === "Backspace" && !query && selected.length) {
            event.preventDefault();
            toggle(selected[selected.length - 1]);
          } else if (key === "ArrowDown" || key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            const n = matches.length;
            if (n) setActive(key === "ArrowDown" ? (active + 1) % n : active <= 0 ? n - 1 : active - 1);
          } else if (key === "Enter") {
            event.preventDefault();
            const choice = matches[active] ?? matches[0];
            if (expanded && choice) toggle(choice[0]);
            else setOpen(true);
          }
        }}
      />
      <div className="question-options" hidden={!expanded}>
        <div id={id} role="listbox" aria-label={roles ? "Matching roles" : categories ? "Matching categories" : "Matching companies"}>
          {matches.map(([key, title], index) => (
            <button key={key} type="button" role="option" tabIndex={-1} id={id + "-" + index}
              aria-selected={index === active}
              onMouseDown={event => event.preventDefault()}
              onClick={() => toggle(key)}>
              {title}
            </button>
          ))}
        </div>
        {!matches.length && <small role="status">No matches.</small>}
      </div>
    </div>
  );
}
