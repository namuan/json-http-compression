import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { buildPayload } from "./payload";
import { sendPayload, type Payload } from "./api";

type Result = {
  decoded: Payload;
  wireBytes: number;
  rawBytes: number;
  matches: boolean;
};

function fmt(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function App() {
  const [lastResult, setLastResult] = useState<Result | null>(null);
  const [lastSent, setLastSent] = useState<Payload | null>(null);

  // Build the payload once so the "send" button round-trips a stable blob.
  const payload = useMemo(() => buildPayload(500_000), []);

  const mutation = useMutation({
    mutationFn: sendPayload,
    onSuccess: (res) => {
      setLastSent(payload);
      setLastResult({ ...res, matches: res.decoded.blob === payload.blob });
    },
  });

  const ratio =
    lastResult && lastResult.rawBytes > 0
      ? ((1 - lastResult.wireBytes / lastResult.rawBytes) * 100).toFixed(1)
      : null;

  return (
    <div className="app">
      <h1>JSON HTTP Compression PoC</h1>
      <p className="sub">
        Vite + React + TypeScript + TanStack Query. The <code>blob</code> field
        is gzipped and base64-encoded before being sent; the server echoes the
        body verbatim; the client walks the response and decodes the marked
        fields.
      </p>

      <div className="card">
        <button onClick={() => mutation.mutate(payload)} disabled={mutation.isPending}>
          {mutation.isPending ? "Sending…" : "Send POST to /api/echo"}
        </button>
        {mutation.isError && (
          <p className="err" style={{ marginTop: 12 }}>
            Error: {(mutation.error as Error).message}
          </p>
        )}

        {lastResult && (
          <>
            <div className="grid">
              <div className="stat">
                <div className="label">Original (uncompressed JSON)</div>
                <div className="value">{fmt(lastResult.rawBytes)}</div>
                <div className="sub">what your app has in memory</div>
              </div>
              <div className="stat">
                <div className="label">On the wire</div>
                <div className="value">{fmt(lastResult.wireBytes)}</div>
                <div className="sub">
                  {ratio ? `${ratio}% smaller` : "—"}
                </div>
              </div>
              <div className="stat">
                <div className="label">Decoded blob matches?</div>
                <div className={`value ${lastResult.matches ? "ok" : "err"}`}>
                  {lastResult.matches ? "yes" : "NO"}
                </div>
                <div className="sub">round-trip integrity check</div>
              </div>
            </div>

            <details>
              <summary style={{ cursor: "pointer", marginTop: 16 }}>
                Show server response (echoed body)
              </summary>
              <pre>
                {JSON.stringify(
                  {
                    received_meta: lastResult.decoded.meta,
                    received_blob_length: lastResult.decoded.blob.length,
                    received_blob_starts_with: lastResult.decoded.blob.slice(0, 80) + "…",
                    // Compare a slice of the original to prove the decode worked.
                    original_blob_starts_with: lastSent?.blob.slice(0, 80) + "…",
                  },
                  null,
                  2
                )}
              </pre>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
