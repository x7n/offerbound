import { selection, type CheckTask, type CheckItem } from "./checks";
import { sharingFilter } from "./sharingFilter";
import type { Draft } from "./store";

export function checkSelection(
  { template: t, companies, runbooks }: Draft,
  summary: boolean,
  file?: CheckTask["document"],
) {
  const items: CheckItem[] = [];
  const safe = sharingFilter(t);
  let omitted = false;
  function add(
    section: CheckItem["section"],
    itemId: string,
    context: string,
    fields: CheckItem["fields"],
    roleId: string | null = null,
  ) {
    fields = fields.filter((f) => f.text.trim());
    if (!fields.length) return;
    if (!fields.every((f) => safe(f.text))) {
      omitted = true;
      return;
    }
    items.push({ section, itemId, roleId, context, fields });
  }
  for (const company of companies)
    for (const role of company.roles) {
      const context = [
        company.employer,
        role.title,
        role.team,
        role.dates,
        role.summary,
        ...(role.skills ?? []),
      ]
        .filter((v) => {
          if (!v) return false;
          if (safe(v)) return true;
          omitted = true;
          return false;
        })
        .join(" · ");
      for (const story of role.stories) {
        if (!story.id || !role.id || !story.contribution.trim()) continue;
        add(
          "experience",
          story.id,
          context,
          [
            { fieldId: "contribution", text: story.contribution },
            { fieldId: "context", text: story.context },
            { fieldId: "outcome", text: story.outcome },
            {
              fieldId: "wording",
              text:
                story.approved && story.wording !== story.contribution
                  ? story.wording
                  : "",
            },
          ],
          role.id,
        );
      }
    }
  add(
    "skills",
    "skills",
    "Skills",
    t.skills.map((s, i) => ({ fieldId: "skill-" + i, text: s.value })),
  );
  add("education", "education", "Education", [
    { fieldId: "education", text: t.education },
    ...(t.schools ?? []).map((s, i) => ({
      fieldId: "school-" + i,
      text: Object.values(s).filter(Boolean).join(" · "),
    })),
  ]);
  t.sections.forEach(({ label, value }, i) => {
    if (
      /^(projects?|awards?|certifications?|certificates?|languages?|publications?|volunteer(?:ing| experience)?)$/i.test(
        label,
      )
    )
      add("sections", "section-" + i, label, [
        { fieldId: "value", text: value },
      ]);
    else if (value.trim()) omitted = true;
  });
  if (summary)
    add("summary", "summary", "Summary", [
      { fieldId: "summary", text: t.summary },
    ]);
  return { task: selection(items, runbooks?.at(-1), file), omitted };
}
