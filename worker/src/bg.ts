// Per-request background work (waitUntil), Dec 19, 2026. Kept per request with AsyncLocalStorage so concurrent requests never share it.
import { AsyncLocalStorage } from "node:async_hooks";
export type Bg = (p: Promise<any>) => void;
const als = new AsyncLocalStorage<{ bg?: Bg; schoolForce?: boolean; passportForce?: boolean }>();
export function runWithBg<T>(store: { bg?: Bg; schoolForce?: boolean; passportForce?: boolean }, fn: () => T): T { return als.run(store, fn); }
export function currentBg(): Bg | undefined { try { return als.getStore()?.bg; } catch { return undefined; } }
export function schoolForce(): boolean { try { return !!als.getStore()?.schoolForce; } catch { return false; } }
export function passportForce(): boolean { try { return !!als.getStore()?.passportForce; } catch { return false; } }
export function bgOf(ctx: any): Bg | undefined {
  if (!ctx || typeof ctx.waitUntil !== "function") return undefined;
  return (p: Promise<any>) => { try { ctx.waitUntil(Promise.resolve(p).catch(() => {})); } catch {} };
}
