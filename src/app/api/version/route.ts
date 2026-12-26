import { NextResponse } from "next/server";
import { getServerBuildId } from "@/lib/buildId";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { buildId: getServerBuildId() },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
