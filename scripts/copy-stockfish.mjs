import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "public", "stockfish");
const candidates = [
  path.join(root, "node_modules", "stockfish", "bin"),
  path.join(root, "node_modules", "stockfish", "src"),
];

fs.mkdirSync(outDir, { recursive: true });

let sourceDir = null;
for (const dir of candidates) {
  if (fs.existsSync(dir)) {
    sourceDir = dir;
    break;
  }
}

if (!sourceDir) {
  const manifestPath = path.join(outDir, "manifest.json");
  if (fs.existsSync(manifestPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (existing?.available && existing?.entry) {
        console.log("[copy-stockfish] Using tracked Stockfish assets in public/stockfish/:", existing.entry);
        process.exit(0);
      }
    } catch {
      // fall through
    }
  }
  console.warn("[copy-stockfish] stockfish package not found; AI will use built-in Alpha-Beta worker.");
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ entry: null, available: false }, null, 2)
  );
  process.exit(0);
}

const allFiles = fs.readdirSync(sourceDir);
// Prefer lite-single (single-threaded WASM, no COOP/COEP required, small download)
let matching = allFiles.filter((f) => f.includes("lite-single") && /\.(js|wasm)$/i.test(f));

if (matching.length === 0) {
  // Fallback to single-threaded non-lite
  matching = allFiles.filter((f) => f.includes("-single") && !f.includes("lite") && /\.(js|wasm)$/i.test(f));
}

if (matching.length === 0) {
  console.warn("[copy-stockfish] No lite-single/single Stockfish build found; available:", allFiles.slice(0, 12));
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify({ entry: null, available: false }, null, 2)
  );
  process.exit(0);
}

// Clear stale files in public/stockfish
for (const f of fs.readdirSync(outDir)) {
  if (f !== "manifest.json") {
    fs.rmSync(path.join(outDir, f), { force: true });
  }
}

for (const file of matching) {
  const src = path.join(sourceDir, file);
  const dest = path.join(outDir, file);
  fs.copyFileSync(src, dest);
}

const jsEntry = matching.find((f) => f.endsWith(".js"));
const wasmFiles = matching.filter((f) => f.endsWith(".wasm"));

const manifest = {
  available: Boolean(jsEntry && wasmFiles.length > 0),
  entry: jsEntry ? `/api/stockfish/${jsEntry}` : null,
  wasm: wasmFiles.map((w) => `/api/stockfish/${w}`),
  files: matching,
};

fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log("[copy-stockfish] Copied:", matching.join(", "));
