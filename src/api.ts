import { compressField, decompressField } from "./compression";

export type Payload = {
  meta: { id: string; createdAt: string };
  // The server doesn't care about this field, so we compress it to keep the
  // request body small. The server echoes it back as-is.
  blob: string;
};

export type EchoResponse = {
  // The original request body, byte-for-byte, as a string.
  received: string;
  bytes: number;
};

const LARGE_FIELD = "blob";

export async function sendPayload(payload: Payload): Promise<{
  decoded: Payload;
  wireBytes: number;
  rawBytes: number;
}> {
  const wireBody = compressField(payload, LARGE_FIELD);
  const wireJson = JSON.stringify(wireBody);

  const res = await fetch("/api/echo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: wireJson,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const envelope = (await res.json()) as EchoResponse;
  // The server gives us back the raw request body as a string. Parse it and
  // walk it to decompress the marked field.
  const parsed = JSON.parse(envelope.received) as Payload;
  const decoded = decompressField(parsed);

  return {
    decoded,
    wireBytes: new TextEncoder().encode(wireJson).length,
    rawBytes: new TextEncoder().encode(JSON.stringify(payload)).length,
  };
}
