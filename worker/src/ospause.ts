// Mint-safety pause: no OpenSea API calls during the DA Games mint window, so the worker does not use the shared key's rate limit.
// 2026-12-16 11:00-11:45 AM ET = 16:00-16:45 UTC. Profiles keep working from the cache (or show no OpenSea-sourced X pill).
export const OS_PAUSE_FROM = Date.UTC(2026, 11, 16, 16, 0, 0);
export const OS_PAUSE_TO = Date.UTC(2026, 11, 16, 16, 45, 0);
export const openSeaPaused = (ms: number = Date.now()) => ms >= OS_PAUSE_FROM && ms < OS_PAUSE_TO;
