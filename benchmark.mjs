/**
 * Performance benchmark for JSON HTTP compression
 *
 * Tests compression/decompression speed, wire-size reduction, and
 * base64 overhead across multiple payload sizes, algorithms, and
 * data types.
 *
 * Usage:
 *   node benchmark.mjs              # defaults: sizes up to 1MB, 5 iterations
 *   node benchmark.mjs --sizes 1 10 100 500 1000 5000 10000
 *   node benchmark.mjs --iter 3
 *   node benchmark.mjs --algo gzip deflate brotli
 *   node benchmark.mjs --json       # use realistic-ish JSON instead of lorem
 *   node benchmark.mjs --csv        # output CSV for charting
 *   node benchmark.mjs --markdown   # output markdown table
 */

import pako from "pako";
import { randomBytes } from "node:crypto";

// ── Config ────────────────────────────────────────────────────────────────────
const DEFAULT_SIZES_KB = [1, 10, 50, 100, 500, 1000];      // KB
const LARGE_SIZES_KB  = [5000, 10000];                       // off by default
const DEFAULT_ITER    = 5;
const WARMUP          = 2;

const MARKER = "GZIP1:";

// ── Lorem text (same as payload.ts) ──────────────────────────────────────────
const LOREM =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. " +
  "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. " +
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris " +
  "nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in " +
  "reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla " +
  "pariatur. Excepteur sint occaecat cupidatat non proident, sunt in " +
  "culpa qui officia deserunt mollit anim id est laborum. ";

function makeLoremBlob(bytes) {
  const repeat = Math.ceil(bytes / LOREM.length);
  return LOREM.repeat(repeat).slice(0, bytes);
}

// ── Data generators ───────────────────────────────────────────────────────────
function generatePayload(blobSizeBytes, useJson) {
  const blob = useJson
    ? JSON.stringify(generateRealisticJson(blobSizeBytes / 10, 0.7))
    : makeLoremBlob(blobSizeBytes);

  return {
    meta: {
      id: crypto.randomUUID?.() ?? "00000000-0000-0000-0000-000000000000",
      createdAt: new Date().toISOString(),
    },
    blob,
  };
}

/** Generate a nested JSON structure with some realistic-looking data */
function generateRealisticJson(targetKeys, fillRatio) {
  const names = ["alice", "bob", "carol", "dave", "eve", "frank", "grace"];
  const cities = ["New York", "London", "Tokyo", "Berlin", "Paris", "Sydney"];

  function randPick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  const obj = {
    user: {
      name: randPick(names),
      email: `${randPick(names)}@example.com`,
      city: randPick(cities),
      roles: ["admin", "user", "viewer"].slice(0, Math.ceil(Math.random() * 3)),
      metadata: {
        lastLogin: new Date().toISOString(),
        preferences: {
          theme: Math.random() > 0.5 ? "dark" : "light",
          notifications: Math.random() > 0.3,
          language: "en-US",
        },
      },
    },
    items: Array.from({ length: Math.max(1, Math.floor(targetKeys)) }, (_, i) => ({
      id: `item-${i}`,
      name: `Product ${i}`,
      price: Math.round(Math.random() * 10000) / 100,
      quantity: Math.ceil(Math.random() * 10),
      description: makeLoremBlob(200).slice(0, 200),
      tags: ["tag-a", "tag-b", "tag-c"].slice(0, Math.ceil(Math.random() * 3)),
    })),
  };

  return obj;
}

// ── Compression implementations ──────────────────────────────────────────────
function utf8ToBase64(bytes) {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function compressWith(s, algo) {
  let gz;
  switch (algo) {
    case "gzip":    gz = pako.gzip(s);     break;
    case "deflate": gz = pako.deflate(s);   break;
    case "brotli":
      if (typeof pako.brotliCompress !== "function") {
        throw new Error("brotli not available in this pako version; use pako >= 2.1.0 with brotli support or omit --algo brotli");
      }
      gz = pako.brotliCompress(s, { quality: 11 });
      break;
    default:        gz = pako.gzip(s);
  }
  return MARKER + utf8ToBase64(gz);
}

function compressField(payload, algo) {
  return { ...payload, blob: compressWith(payload.blob, algo) };
}

function base64ToUtf8With(b64, algo) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  switch (algo) {
    case "gzip":    return new TextDecoder().decode(pako.ungzip(bytes));
    case "deflate": return new TextDecoder().decode(pako.inflate(bytes));
    case "brotli":
      if (typeof pako.brotliDecompress !== "function") {
        throw new Error("brotli not available in this pako version");
      }
      return new TextDecoder().decode(pako.brotliDecompress(bytes));
    default:        return new TextDecoder().decode(pako.ungzip(bytes));
  }
}

function decompressField(parsed, algo) {
  if (typeof parsed?.blob === "string" && parsed.blob.startsWith(MARKER)) {
    return {
      ...parsed,
      blob: base64ToUtf8With(parsed.blob.slice(MARKER.length), algo),
    };
  }
  return parsed;
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function fmtDuration(ms) {
  if (ms < 1) return `${(ms * 1000).toFixed(1)} µs`;
  if (ms < 1000) return `${ms.toFixed(2)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

// ── Benchmark runner ──────────────────────────────────────────────────────────
function runBenchmark(sizesKB, algorithms, iterations, useJson, useLarge) {
  const allSizes = useLarge ? [...sizesKB, ...LARGE_SIZES_KB] : sizesKB;
  const results = [];

  for (const algo of algorithms) {
    console.log(`\n${"═".repeat(72)}`);
    console.log(`  Algorithm: ${algo.toUpperCase()}`);
    console.log(`${"═".repeat(72)}`);

    for (const sizeKB of allSizes) {
      console.log(`\n  ── Payload: ${fmtBytes(sizeKB * 1024)} (${useJson ? "realistic JSON" : "lorem ipsum"}) ──`);

      const payload = generatePayload(sizeKB * 1024, useJson);
      const rawJson = JSON.stringify(payload);
      const rawBytes = new TextEncoder().encode(rawJson).length;

      // Warmup
      for (let i = 0; i < WARMUP; i++) {
        const compressed = compressField(payload, algo);
        const decompressed = decompressField(compressed, algo);
      }

      // Timed runs
      let compressTotal = 0;
      let decompressTotal = 0;
      let wireBytes = 0;
      let matches = true;

      for (let i = 0; i < iterations; i++) {
        // --- Compress ---
        const t0 = performance.now();
        const compressed = compressField({ ...payload }, algo);
        const t1 = performance.now();
        compressTotal += t1 - t0;

        const wireJson = JSON.stringify(compressed);
        const wb = new TextEncoder().encode(wireJson).length;
        if (i === 0) wireBytes = wb;

        // --- Decompress ---
        const t2 = performance.now();
        const decompressed = decompressField(compressed, algo);
        const t3 = performance.now();
        decompressTotal += t3 - t2;

        if (decompressed.blob !== payload.blob) matches = false;
      }

      const reduction = ((1 - wireBytes / rawBytes) * 100).toFixed(1);

      const row = {
        algo,
        sizeKB,
        rawBytes,
        wireBytes,
        reductionPct: parseFloat(reduction),
        compressAvgMs: compressTotal / iterations,
        decompressAvgMs: decompressTotal / iterations,
        matches,
        dataType: useJson ? "json" : "lorem",
      };

      results.push(row);

      console.log(`    Raw JSON size:        ${fmtBytes(rawBytes)}`);
      console.log(`    Wire size:            ${fmtBytes(wireBytes)}`);
      console.log(`    Reduction:            ${reduction}%`);
      console.log(`    Compress (avg):       ${fmtDuration(row.compressAvgMs)}`);
      console.log(`    Decompress (avg):     ${fmtDuration(row.decompressAvgMs)}`);
      console.log(`    Round-trip integrity: ${matches ? "✅ OK" : "❌ FAIL"}`);
    }
  }

  return results;
}

// ── Pretty print ──────────────────────────────────────────────────────────────
function printSummary(results) {
  // Group by algo, sort by size
  const groups = {};
  for (const r of results) {
    (groups[r.algo] ??= []).push(r);
  }
  for (const [algo, rows] of Object.entries(groups)) {
    rows.sort((a, b) => a.sizeKB - b.sizeKB);
  }

  console.log(`\n\n${"█".repeat(72)}`);
  console.log("  PERFORMANCE SUMMARY");
  console.log(`${"█".repeat(72)}\n`);

  for (const [algo, rows] of Object.entries(groups)) {
    console.log(`  ${algo.toUpperCase()}`);
    console.log(`  ${"─".repeat(68)}`);
    console.log(`  ${"Size".padEnd(10)} ${"Raw".padEnd(12)} ${"Wire".padEnd(12)} ${"Reduct".padEnd(8)} ${"Compress".padEnd(14)} ${"Decompress".padEnd(14)}`);
    console.log(`  ${"".padEnd(10)} ${"".padEnd(12)} ${"".padEnd(12)} ${"".padEnd(8)} ${"(avg)".padEnd(14)} ${"(avg)".padEnd(14)}`);
    console.log(`  ${"─".repeat(68)}`);
    for (const r of rows) {
      const size = `${r.sizeKB} KB`;
      const raw = fmtBytes(r.rawBytes);
      const wire = fmtBytes(r.wireBytes);
      const red = `${r.reductionPct}%`;
      const comp = fmtDuration(r.compressAvgMs);
      const decomp = fmtDuration(r.decompressAvgMs);
      console.log(`  ${size.padEnd(10)} ${raw.padEnd(12)} ${wire.padEnd(12)} ${red.padEnd(8)} ${comp.padEnd(14)} ${decomp.padEnd(14)}`);
    }
    console.log();
  }
}

function printCSV(results) {
  console.log("algo,sizeKB,rawBytes,wireBytes,reductionPct,compressAvgMs,decompressAvgMs,dataType");
  for (const r of results) {
    console.log(`${r.algo},${r.sizeKB},${r.rawBytes},${r.wireBytes},${r.reductionPct},${r.compressAvgMs.toFixed(4)},${r.decompressAvgMs.toFixed(4)},${r.dataType}`);
  }
}

function printMarkdown(results) {
  const groups = {};
  for (const r of results) {
    (groups[r.algo] ??= []).push(r);
  }
  for (const [algo, rows] of Object.entries(groups)) {
    rows.sort((a, b) => a.sizeKB - b.sizeKB);
  }

  for (const [algo, rows] of Object.entries(groups)) {
    console.log(`\n### ${algo.toUpperCase()}`);
    console.log();
    console.log("| Size | Raw | Wire | Reduction | Compress (avg) | Decompress (avg) |");
    console.log("|------|-----|------|-----------|----------------|------------------|");
    for (const r of rows) {
      const size = `${r.sizeKB} KB`;
      const raw = fmtBytes(r.rawBytes);
      const wire = fmtBytes(r.wireBytes);
      const red = `${r.reductionPct}%`;
      const comp = fmtDuration(r.compressAvgMs);
      const decomp = fmtDuration(r.decompressAvgMs);
      console.log(`| ${size} | ${raw} | ${wire} | ${red} | ${comp} | ${decomp} |`);
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────
function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    sizes: DEFAULT_SIZES_KB,
    iterations: DEFAULT_ITER,
    algorithms: ["gzip"],
    useJson: false,
    csv: false,
    markdown: false,
    useLarge: false,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--sizes":
        const list = [];
        while (++i < args.length && !args[i].startsWith("--")) list.push(parseInt(args[i], 10));
        i--;
        opts.sizes = list;
        break;
      case "--iter":
        opts.iterations = parseInt(args[++i], 10);
        break;
      case "--algo":
        const algos = [];
        while (++i < args.length && !args[i].startsWith("--")) algos.push(args[i]);
        i--;
        opts.algorithms = algos;
        break;
      case "--json":
        opts.useJson = true;
        break;
      case "--csv":
        opts.csv = true;
        break;
      case "--markdown":
        opts.markdown = true;
        break;
      case "--large":
        opts.useLarge = true;
        break;
      case "--help":
      case "-h":
        console.log(`
Usage: node benchmark.mjs [options]

Options:
  --sizes <list>       Payload sizes in KB (default: ${DEFAULT_SIZES_KB.join(" ")})
  --iter <n>           Iterations per test (default: ${DEFAULT_ITER})
  --algo <list>        Algorithms: gzip, deflate, brotli (default: gzip)
  --json               Use realistic-ish JSON instead of lorem ipsum
  --csv                Output CSV format
  --markdown           Output markdown table
  --large              Include large sizes (${LARGE_SIZES_KB.join(" ")} KB)
  --help, -h           Show this help
`);
        process.exit(0);
    }
  }
  return opts;
}

const opts = parseArgs();
const results = runBenchmark(opts.sizes, opts.algorithms, opts.iterations, opts.useJson, opts.useLarge);

if (opts.csv) {
  printCSV(results);
} else if (opts.markdown) {
  printMarkdown(results);
} else {
  printSummary(results);
}
