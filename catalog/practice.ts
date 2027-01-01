import bundle from "./bundle.json";
import { catalog, latest, resolve, type Snapshot } from "./contract";
import { evidence } from "../design";
import type { Prompt } from "../interviews";

export const bundledCatalog = catalog.parse(bundle);
export type Responses = Record<string, string | string[]>;

export function catalogPrompts(company?: { name: string }, role?: { title: string; level: string }): Prompt[] {
  return latest(bundledCatalog.questions).flatMap(question => {
    const snapshot = resolve(bundledCatalog, question, company && {
      company: company.name, role: role?.title, level: role?.level,
    });
    return snapshot ? [{
      id: question.practiceId, version: question.version, type: "Behavioral" as const,
      text: question.title, detail: question.prompt, roles: [], catalog: snapshot,
    }] : [];
  });
}

export function mapResponses(snapshot: Snapshot, responses: Responses) {
  const values: string[] = [];
  const missing: string[] = [];
  for (const step of snapshot.format.steps) {
    for (const section of step.sections) {
      const required = !section.optional || section.fields.some(f => responses[f.id]?.length);
      for (const field of section.fields) {
        const raw = responses[field.id];
        let content = "";
        if (field.kind === "excalidraw") {
          if (typeof raw === "string" && raw) {
            try {
              content = evidence({ fields: {}, scene: raw, level: "General", diagramRevision: 0 }, "Architecture")
                .map(item => item.value).join("\n");
            } catch {
              // Invalid scenes supply no diagram evidence.
            }
          }
        } else if (field.options) {
          const ids = field.kind === "multi-select" && Array.isArray(raw) ? raw : [raw];
          content = field.options.filter(option => ids.includes(option.id)).map(option => option.label).join(", ");
        } else if (typeof raw === "string") {
          content = raw.trim();
        }
        if (content) values.push([step.title, section.title, field.label].join(" / ") + "\n" + content);
        else if (required && field.required) missing.push(field.label);
      }
    }
  }
  return { missing, answer: values.join("\n\n") };
}
