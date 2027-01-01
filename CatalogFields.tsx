import dynamic from "next/dynamic";
import { useId, useState } from "react";
import type { Snapshot } from "./catalog/contract";
import type { Responses } from "./catalog/practice";
import { scene } from "./catalog/scene";

const Drawing = dynamic(() => import("./Drawing"), {
  ssr: false,
  loading: () => <p role="status">Opening Excalidraw…</p>,
});

function CatalogDiagram({ label, saved, locked, update, rejected, reject }: {
  label: string; saved: string; locked: boolean; update: (value: string) => void;
  rejected: boolean; reject: (rejected: boolean) => void;
}) {
  const id = useId();
  const [reset, setReset] = useState(0);
  return <div>
    <p id={id}>{label}</p>
    <div className="drawing" role="region" aria-labelledby={id}>
      <Drawing key={reset} scene={saved} locked={locked} change={raw => {
        const parsed = scene.safeParse(raw);
        if (!parsed.success) {
          reject(true);
          return;
        }
        reject(false);
        update(parsed.data);
      }} />
    </div>
    {rejected && <div>
      <p role="alert">This diagram change could not be saved. Remove unsupported content or restore the saved diagram.</p>
      <button type="button" disabled={locked} onClick={() => {
        setReset(value => value + 1);
        reject(false);
      }}>Restore saved diagram</button>
    </div>}
  </div>;
}

export function CatalogFields({ catalog, responses, locked, update, rejected, reject }: {
  catalog: Snapshot;
  responses: Responses;
  locked: boolean;
  update: (responses: Responses) => void;
  rejected?: ReadonlySet<string>;
  reject?: (id: string, rejected: boolean) => void;
}) {
  return <div className="design">
    {catalog.format.steps.map(step => <section key={step.id} className="section">
      <h4>{step.title}</h4>
      {step.sections.map(section => <fieldset key={section.id} disabled={locked}>
        <legend>{section.title}{section.optional && " (optional)"}</legend>
        {section.fields.map(field => {
          const name = field.label + (field.required ? " (required)" : "");
          const value = responses[field.id];
          const scalar = typeof value === "string" ? value : "";
          const change = (value: string | string[]) => update({ ...responses, [field.id]: value });
          if (field.kind === "excalidraw") return <CatalogDiagram key={field.id}
            label={name} saved={scalar} locked={locked} update={change}
            rejected={rejected?.has(field.id) ?? false} reject={value => reject?.(field.id, value)} />;
          if (field.kind === "multi-select") {
            const selected = Array.isArray(value) ? value : [];
            return <fieldset key={field.id}>
              <legend>{name}</legend>
              {field.options?.map(option => <label key={option.id} className="actions">
                <input type="checkbox" checked={selected.includes(option.id)}
                  onChange={event => change(event.target.checked
                    ? [...selected, option.id] : selected.filter(id => id !== option.id))} />
                {option.label}
              </label>)}
            </fieldset>;
          }
          return <label key={field.id}>
            {name}
            {field.kind === "single-select" ? <select value={scalar} onChange={event => change(event.target.value)}>
              <option value="">Choose</option>
              {field.options?.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select> : field.kind === "long-text" ? <textarea rows={5} value={scalar}
              onChange={event => change(event.target.value)} /> : <input value={scalar}
              onChange={event => change(event.target.value)} />}
          </label>;
        })}
      </fieldset>)}
    </section>)}
  </div>;
}
