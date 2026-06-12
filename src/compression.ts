import pako from "pako";

// Wire-format marker. Anything that starts with this prefix inside a string
// field is treated as gzip+b64 by the decoder. A real server would either
// preserve it (our echo case) or just persist the literal string. The marker
// must not collide with normal data — unlikely for gzip output, since the
// first byte of a gzip stream is 0x1f which never appears in our b64 alphabet.
const MARKER = "GZIP1:";

function utf8ToBase64(bytes: Uint8Array): string {
  // btoa handles binary via a string of code points. Chunked to avoid
  // "Maximum call stack" on very large arrays.
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(pako.ungzip(bytes));
}

export function compressString(s: string): string {
  const gz = pako.gzip(s);
  return MARKER + utf8ToBase64(gz);
}

// Recursively walk `value`. For every string field whose key matches
// `targetKey`, replace it with the compressed form. Other fields are left
// alone. Objects/arrays are walked in place.
export function compressField<T>(value: T, targetKey: string): T {
  if (Array.isArray(value)) {
    return value.map((v) => compressField(v, targetKey)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] =
        k === targetKey && typeof v === "string"
          ? compressString(v)
          : compressField(v, targetKey);
    }
    return out as T;
  }
  return value;
}

// Inverse: any string starting with the marker is decompressed; everything
// else is left as-is. Walks arbitrarily nested structures.
export function decompressField<T>(value: T): T {
  if (typeof value === "string") {
    return (value.startsWith(MARKER) ? base64ToUtf8(value.slice(MARKER.length)) : value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((v) => decompressField(v)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = decompressField(v);
    }
    return out as T;
  }
  return value;
}
