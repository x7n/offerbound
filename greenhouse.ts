import { z } from "zod";

export function boardFromUrl(url: string) {
  return /^https:\/\/(?:job-)?boards\.greenhouse\.io\/([a-z0-9_-]{1,100})\/?$/i.exec(
    url.trim(),
  )?.[1];
}

export function source(board: string, id: number) {
  return `https://job-boards.greenhouse.io/${board}/jobs/${id}`;
}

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
    source: source(board, Number(id)),
    endpoint: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}`,
    id: Number(id),
  };
}

export const postingTitle = z.string().trim().transform(title => title.replace(/\s+/g, " ")).pipe(z.string().min(1).max(500));

const boardResponse = z.object({
  jobs: z.array(
    z.object({
      id: z.int().positive().max(999999999999999),
      title: postingTitle,
      absolute_url: z.string(),
      location: z.unknown().optional(),
    }),
  ),
  meta: z.object({ total: z.int() }).optional(),
});

export function parseBoard(board: string, data: unknown) {
  const { jobs, meta } = boardResponse.parse(data);
  if (meta && meta.total !== jobs.length) throw Error("Incomplete board");
  return jobs.map((job) => {
    const url = source(board, job.id);
    if (postingLink(job.absolute_url)?.source !== url)
      throw Error("Unsupported board");
    return { source: url, location: job.location, title: job.title };
  });
}

export async function publicJSON(endpoint: string, limit: number) {
  const response = await fetch(endpoint, {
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
      if (size > limit) return;
      json += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  return JSON.parse(json + decoder.decode()) as unknown;
}
