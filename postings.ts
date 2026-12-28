import { currentWorkspaceDate } from "./LocalDate";
import { z } from "zod";
import { normalizeName } from "./NameLookup";
import type { Company, Plan, Role } from "./plan";

export function postingLink(input: string) {
  const text = input.trim();
  if (!/^https?:\/\//i.test(text) || /[\s\\]/.test(text) || !URL.canParse(text))
    return;
  const url = new URL(text);
  if (url.username || url.password) return;
  const host = /^https:\/\/(?:job-)?boards\.greenhouse\.io(?=\/)/i.exec(text);
  const match =
    host &&
    /^\/([a-zA-Z0-9_-]{1,100})\/jobs\/([1-9]\d{0,14})\/?(?:[?#].*)?$/.exec(
      text.slice(host[0].length),
    );
  if (!match) return { source: text };
  const [, board, id] = match;
  return {
    source: `https://job-boards.greenhouse.io/${board}/jobs/${id}`,
    endpoint: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}`,
    id: Number(id),
  };
}

const job = z.object({
  id: z.number(),
  absolute_url: z.string(),
  company_name: z
    .string()
    .transform(normalizeName)
    .pipe(z.string().min(1).max(100)),
  title: z.string().transform(normalizeName).pipe(z.string().min(1).max(100)),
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

export async function readPosting(source: string) {
  const link = postingLink(source);
  if (!link?.endpoint) return;
  const response = await fetch(link.endpoint, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let json = "";
  try {
    const type = response.headers.get("content-type")?.split(";")[0].trim();
    if (!response.ok || type?.toLowerCase() !== "application/json") return;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 512 * 1024) return;
      json += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  const data = job.parse(JSON.parse(json + decoder.decode()));
  if (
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
  data: NonNullable<Awaited<ReturnType<typeof readPosting>>>,
) {
  const existing = plan.companies.find((c) => matches(c.name, data.company));
  const { company, role } = attachRole(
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
    date: currentWorkspaceDate(),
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
