// In-process room change pub/sub & first-delivery timestamps for low-latency long-poll
// move delivery and server-verified capped lag compensation.

interface RoomBusState {
  listeners: Map<string, Set<() => void>>;
  deliveredAt: Map<string, { ply: number; ts: number }>;
}

declare global {
  // eslint-disable-next-line no-var
  var __dabaruRoomBus: RoomBusState | undefined;
}

const MAX_DELIVERED_ENTRIES = 2_000;

function getBus(): RoomBusState {
  if (!globalThis.__dabaruRoomBus) {
    globalThis.__dabaruRoomBus = {
      listeners: new Map(),
      deliveredAt: new Map(),
    };
  }
  return globalThis.__dabaruRoomBus;
}

function norm(roomId: string): string {
  return roomId.trim().toUpperCase();
}

export function notifyRoomChange(roomId: string): void {
  const key = norm(roomId);
  if (!key) return;
  const set = getBus().listeners.get(key);
  if (!set || set.size === 0) return;
  const callbacks = Array.from(set);
  set.clear();
  for (const cb of callbacks) {
    try {
      cb();
    } catch {
      // ignore listener error
    }
  }
}

export function waitForRoomChange(
  roomId: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<boolean> {
  const key = norm(roomId);
  if (!key || timeoutMs <= 0 || signal?.aborted) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    const bus = getBus();
    let set = bus.listeners.get(key);
    if (!set) {
      set = new Set();
      bus.listeners.set(key, set);
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      const currentSet = bus.listeners.get(key);
      if (currentSet) {
        currentSet.delete(onNotify);
        if (currentSet.size === 0) {
          bus.listeners.delete(key);
        }
      }
      signal?.removeEventListener("abort", onAbort);
    };

    const finish = (woken: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(woken);
    };

    const onNotify = () => finish(true);
    const onAbort = () => finish(false);

    set.add(onNotify);
    signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => finish(false), timeoutMs);
  });
}

export function recordTurnDelivered(roomId: string, ply: number, ts: number): void {
  const key = norm(roomId);
  if (!key || !Number.isFinite(ply) || !Number.isFinite(ts)) return;
  const map = getBus().deliveredAt;
  const existing = map.get(key);
  if (existing && existing.ply === ply) return;

  map.set(key, { ply, ts });
  if (map.size > MAX_DELIVERED_ENTRIES) {
    const overflow = map.size - MAX_DELIVERED_ENTRIES;
    let removed = 0;
    for (const k of map.keys()) {
      map.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

export function getTurnDelivered(roomId: string, ply: number): number | null {
  const key = norm(roomId);
  if (!key) return null;
  const existing = getBus().deliveredAt.get(key);
  if (existing && existing.ply === ply) return existing.ts;
  return null;
}

export function clearRoomState(roomId: string): void {
  const key = norm(roomId);
  if (!key) return;
  getBus().deliveredAt.delete(key);
  notifyRoomChange(key);
}
