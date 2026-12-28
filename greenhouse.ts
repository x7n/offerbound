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
