# JSON HTTP Compression PoC

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

A proof-of-concept showing how to compress a single large field inside a JSON
request body from a client-side React app, send it to an opaque server, and
decompress the echoed response on the way back.

**Why this exists:** if your JSON payload has one or two large fields that
the server doesn't need to read (think: file contents, base64 images, long
blobs you only need back unchanged), compressing the whole HTTP body forces
the server to do work for no benefit. Compressing just those fields — and
leaving the rest of the JSON parseable on the wire — gives you most of the
bandwidth win with none of the server-side decode cost.

**Stack:** Vite + React + TypeScript + TanStack Query + pako.

## What it demonstrates

- A React app builds a payload containing one large string field (`blob`,
  ~500 KB of lorem text).
- Before sending, the client gzips that field, base64-encodes it, and wraps
  it with a `GZIP1:` marker.
- The server is intentionally dumb: a Vite middleware at `/api/echo` reads
  the raw request body and echoes it back unchanged. It never inspects or
  decodes the payload.
- The client parses the echoed body and walks it to decode any string
  starting with `GZIP1:` back to its original UTF-8 form.
- The UI shows original size, wire size, percent reduction, and a
  round-trip integrity check.

### Verified end-to-end

```
raw (uncompressed JSON) bytes: 741072
wire bytes:                   3066
reduction:                    99.6%
round-trip matches original blob: true
```

(Lorem compresses extremely well; typical JSON payloads compress to
~20-30% of original.)

## How the wire format works

A compressed field on the wire looks like:

```json
{
  "meta": { "id": "...", "createdAt": "..." },
  "blob": "GZIP1:H4sIAAAAAAAAA..."
}
```

- `GZIP1:` is a versioned marker prefix.
- The first byte of a gzip stream is `0x1f`, which never appears in the
  base64 alphabet, so the marker cannot collide with real encoded data.
- `decompressField` walks the object/array tree and decodes any string
  whose value starts with the marker. Other fields are left untouched.
- Other fields can be added to the marker scheme in the future
  (e.g. `BROTLI1:`, `DEFLATE1:`) without breaking the decoder.

## Project layout

```
src/
  compression.ts   gzip + base64 encode/decode + recursive walk
  api.ts           sendPayload(): compress → POST → parse echo → decode
  payload.ts       builds a ~500KB lorem blob
  App.tsx          useMutation from @tanstack/react-query + UI
  main.tsx         QueryClientProvider
benchmark.mjs              Node.js benchmark: size, speed, algorithm comparison
vite.config.ts     /api/echo middleware (dumb echo, never inspects body)
```

## Running

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc -b && vite build
npm run typecheck  # tsc -b --noEmit
```

Click **Send POST to /api/echo** in the UI. The three stat cards update
with original size, wire size + percent reduction, and round-trip
integrity. The details panel shows a slice of the original and decoded
blob for visual confirmation.

## Performance Benchmarks

A Node.js benchmark script measures compression speed, wire-size reduction, and
decompression latency across multiple payload sizes, algorithms, and data types.

```bash
node benchmark.mjs                         # default: gzip, 1 KB – 1 MB, lorem ipsum
node benchmark.mjs --algo gzip deflate     # compare algorithms
node benchmark.mjs --large                 # include sizes up to 10 MB
node benchmark.mjs --json                  # realistic JSON instead of lorem
node benchmark.mjs --csv                   # CSV output for external charting
node benchmark.mjs --markdown              # markdown table output
node benchmark.mjs --help                  # full option reference
```

Results from the latest run are published at
[`docs/benchmark-report.html`](./docs/benchmark-report.html) — an interactive
visual report with 10 charts covering:

- **Wire size vs raw size** across payloads from 1 KB to 10 MB
- **Compression and decompression latency** at every size
- **Gzip vs deflate** comparison (deflate is 40–50% faster and slightly smaller)
- **Lorem vs realistic JSON** (JSON compresses to ~95% vs lorem's ~99.4%)
- **Algorithm speed ratios** and **large payload scaling** (linear up to 10 MB)

Key takeaways from the benchmarks:

| Size | Raw → Wire (gzip, lorem) | Compress | Decompress |
|------|--------------------------|----------|------------|
| 1 KB | 1.1 KB → 505 B (55%) | 467 µs | 185 µs |
| 100 KB | 100 KB → 1.1 KB (98.9%) | 1.45 ms | 0.66 ms |
| 1 MB | 1 MB → 6.4 KB (99.4%) | 14.2 ms | 5.14 ms |
| 10 MB | 10 MB → 58.7 KB (99.4%) | 145 ms | 48.7 ms |

Decompression is consistently 2–3× faster than compression. Diminishing returns
on reduction ratio set in past ~100 KB.

## Design notes / caveats

- **Why not `Content-Encoding: gzip` on the whole request?** Because that
  would compress the entire envelope, including JSON keys and small
  fields, and would require the server to decompress before parsing. This
  PoC shows the alternative: keep JSON parseable on the wire, compress
  only the field(s) you care about, server treats the value as opaque
  text.
- **Base64 overhead is ~33%.** For very large blobs this still beats raw
  JSON by a wide margin; for tiny ones, the overhead can make it larger.
  A production version would threshold on field size before compressing.
- **The marker is in the value, not a separate flag.** This keeps the
  field's type stable (always a string) so a misbehaving server that
  persists it as-is is recoverable — the client detects the marker and
  decodes.
- **`gzip` vs `deflate` vs `brotli`.** pako supports all three. Brotli
  gives ~10-15% better ratios on text at the cost of slower compression.
  The PoC uses gzip for the broadest compatibility.

## License

[MIT](./LICENSE) — © 2025 Namuan.
