import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_FILE_RE = /^stockfish-[a-zA-Z0-9._-]+\.(js|wasm)$/;
const assetCache = new Map<string, Buffer>();

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params;
  if (!ALLOWED_FILE_RE.test(file)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let data = assetCache.get(file);
  if (!data) {
    const filePath = path.join(process.cwd(), "public", "stockfish", file);
    try {
      data = await fs.readFile(filePath);
      assetCache.set(file, data);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "ENOENT") {
        return NextResponse.json({ error: "Asset missing" }, { status: 404 });
      }
      console.error("[/api/stockfish] read error:", err);
      return NextResponse.json({ error: "Failed to read asset" }, { status: 500 });
    }
  }

  const contentType = file.endsWith(".wasm")
    ? "application/wasm"
    : "application/javascript; charset=utf-8";

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
