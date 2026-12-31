import { currentLocalDate } from "./LocalDate";
import { z } from "zod";
import { normalizeName } from "./NameLookup";
import type { Company, Plan, Role } from "./plan";

import { postingLink, postingTitle, publicJSON } from "./greenhouse";
export { postingLink };

const job = z.object({
  id: z.number(),
  absolute_url: z.string(),
  company_name: z
    .string()
    .transform(normalizeName)
    .pipe(z.string().min(1).max(100)),
  title: postingTitle,
  content: z.string(),
  location: z.object({ name: z.string().trim().nullish() }).nullish(),
});

// Greenhouse sends entity-escaped HTML. Keep both parses in inert template
// contents, never mount provider nodes, and persist only plain text.
function description(content: string) {
  const template = document.createElement("template");
  template.innerHTML = content;
  if (!template.content.childElementCount)
    template.innerHTML = template.content.textContent ?? "";
  const fragment = template.content;
  fragment
    .querySelectorAll("script,style,noscript,iframe,object")
    .forEach((node) => node.remove());
  fragment
    .querySelectorAll(
      "address,article,aside,blockquote,br,caption,dd,details,div,dl,dt,fieldset," +
        "figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hgroup,hr,legend," +
        "li,main,menu,nav,ol,p,pre,section,summary,table,tbody,td,tfoot,th,thead,tr,ul",
    )
    .forEach((node) => {
      node.before("\n");
      node.after("\n");
    });
  return (fragment.textContent ?? "")
    .split("\n")
    .map(normalizeName)
    .filter(Boolean)
    .join("\n");
}

export async function readPosting(source: string, mode: "capture" | "description" = "capture") {
  const link = postingLink(source);
  if (!link?.endpoint) return;
  const data = job.parse(await publicJSON(link.endpoint, 512 * 1024));
  if (
    // Capture can create a role from the title. Description reads keep the saved role.
    (mode === "capture" && data.title.length > 100) ||
    data.id !== link.id ||
    postingLink(data.absolute_url)?.source !== link.source
  )
    return;
  const body = description(data.content);
  if (body)
    return {
      company: data.company_name,
      title: data.title,
      description: body,
      location: data.location?.name || undefined,
    };
}

export function matches(a: string, b: string) {
  return normalizeName(a).toLowerCase() === normalizeName(b).toLowerCase();
}

export function attachRole(company: Company, title: string, location?: string) {
  const candidates = company.roles.filter((r) => matches(r.title, title));
  const local = location
    ? candidates.filter((r) => matches(r.location, location))
    : [];
  const existing =
    (local.length === 1 ? local[0] : undefined) ??
    candidates.find((r) => !r.location && !r.level) ??
    (candidates.length === 1 && (!location || !candidates[0].location)
      ? candidates[0]
      : undefined);
  if (existing) return { company, role: existing };
  const role: Role = {
    title,
    id: crypto.randomUUID(),
    location: "",
    level: "",
  };
  return { company: { ...company, roles: [...company.roles, role] }, role };
}

export function openings(plan: Plan) {
  return plan.companies.flatMap((company) =>
    (company.openings ?? []).map((opening) => ({
      company,
      opening,
      role: company.roles.find((r) => r.id === opening.role),
    })),
  );
}

export function findOpening(plan: Plan, source: string) {
  const link = postingLink(source);
  if (!link?.endpoint) return;
  return openings(plan).find(
    ({ opening }) => postingLink(opening.source)?.source === link.source,
  );
}

export function savePosting(
  plan: Plan,
  source: string,
  data: {
    company: string;
    title: string;
    description?: string;
    location?: string;
  },
  target?: { company: Company; role: Role },
) {
  const existing =
    target?.company ??
    plan.companies.find((c) => matches(c.name, data.company));
  const { company, role } =
    target ??
    attachRole(
      existing ?? {
        name: data.company,
        id: crypto.randomUUID(),
        roles: [],
      },
      data.title,
      data.location,
    );
  const opening = {
    id: crypto.randomUUID(),
    role: role.id,
    source,
    title: data.title,
    description: data.description,
    location: data.location,
    date: currentLocalDate(),
  };
  const updated = {
    ...company,
    openings: [opening, ...(company.openings ?? [])],
  };
  return {
    ...plan,
    pendingLinks: plan.pendingLinks?.filter((url) => url !== source),
    companies: existing
      ? plan.companies.map((c) => (c.id === existing.id ? updated : c))
      : [...plan.companies, updated],
  };
}
