import JSZip from "jszip";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export const entryLimit = 256 * 1024;
export const archiveLimit = 1024 * 1024;

export async function pack(entries: ReadonlyMap<string, Uint8Array>) {
  const zip = new JSZip();
  for (const [name, bytes] of entries) zip.file(name, bytes, { createFolders: false });
  return zip.generateAsync({ type: "blob", compression: "STORE" });
}

// Version 1 uses a bounded STORE-only ZIP profile. Check both directories
// before JSZip sees any member. No comments, extra fields or data descriptors.
export async function unpack(file: Blob, paths: ReadonlySet<string>, minimum = paths.size) {
  if (file.size > archiveLimit || file.size < 22) throw Error();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = (offset: number) => view.getUint16(offset, true);
  const u32 = (offset: number) => view.getUint32(offset, true);
  const end = bytes.length - 22;
  const count = u16(end + 10);
  const central = u32(end + 16);
  if (u32(end) !== 0x06054b50 || u32(end + 4) || u16(end + 8) !== count ||
      count < minimum || count > paths.size || central + u32(end + 12) !== end || u16(end + 20)) throw Error();

  const names = new Set<string>();
  let cursor = central;
  let local = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || local + 30 > central) throw Error();
    const length = u16(cursor + 28);
    const size = u32(cursor + 24);
    const attributes = u32(cursor + 38);
    const fileType = attributes >>> 28;
    const flags = u16(cursor + 8);
    const data = local + 30 + length;
    const next = cursor + 46 + length;
    if (u32(cursor) !== 0x02014b50 || (flags !== 0 && flags !== 0x800) ||
        u16(cursor + 10) || u32(cursor + 20) !== size || size > entryLimit ||
        u16(cursor + 30) || u16(cursor + 32) || u16(cursor + 34) ||
        (attributes & 0x10) !== 0 || (fileType !== 0 && fileType !== 8) ||
        u32(cursor + 42) !== local || next > end || data + size > central ||
        u32(local) !== 0x04034b50 || u16(local + 6) !== flags || u16(local + 8) ||
        u16(local + 26) !== length || u16(local + 28) ||
        u32(local + 14) !== u32(cursor + 16) || u32(local + 18) !== size ||
        u32(local + 22) !== size) throw Error();
    const name = decoder.decode(bytes.subarray(cursor + 46, next));
    const encoded = encoder.encode(name);
    if (!paths.has(name) || names.has(name) || encoded.length !== length ||
        !encoded.every((byte, index) => byte === bytes[local + 30 + index])) throw Error();
    names.add(name);
    local = data + size;
    cursor = next;
  }
  if (local !== central || cursor !== end) throw Error();

  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  return new Map(await Promise.all(Array.from(names, async name =>
    [name, await zip.file(name)!.async("uint8array")] as const)));
}
