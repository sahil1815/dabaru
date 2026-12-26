import fs from "node:fs";
import path from "node:path";

let cachedBuildId: string | null = null;

/**
 * Returns a stable identifier for the currently running server build.
 * Used by clients to silently reload when a new production deployment is live
 * while the player is idle in the lobby.
 */
export function getServerBuildId(): string {
  if (cachedBuildId) return cachedBuildId;

  if (process.env.NODE_ENV !== "production") {
    cachedBuildId = "development";
    return cachedBuildId;
  }

  const envId =
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.RAILWAY_DEPLOYMENT_ID ||
    process.env.RENDER_GIT_COMMIT ||
    process.env.NEXT_PUBLIC_BUILD_ID;

  if (envId && envId.trim()) {
    cachedBuildId = envId.trim();
    return cachedBuildId;
  }

  try {
    const buildIdPath = path.join(process.cwd(), ".next", "BUILD_ID");
    const fileId = fs.readFileSync(buildIdPath, "utf8").trim();
    if (fileId) {
      cachedBuildId = fileId;
      return cachedBuildId;
    }
  } catch {
    // Fall through to per-process boot token
  }

  cachedBuildId = `boot-${process.pid}-${Date.now().toString(36)}`;
  return cachedBuildId;
}
