import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_FILE_RE = /^stockfish-[a-zA-Z0-9._-]+\.(js|wasm)$/;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params;
  if (!ALLOWED_FILE_RE.test(file)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const filePath = path.join(process.cwd(), "public", "stockfish", file);
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Asset missing" }, { status: 404 });
  }

  const data = fs.readFileSync(filePath);
  const contentType = file.endsWith(".wasm")
    ? "application/wasm"
    : "application/javascript; charset=utf-8";

  return new NextResponse(data, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
