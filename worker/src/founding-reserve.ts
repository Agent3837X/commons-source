// Reserved Founding numbers (Luke, Dec 15 2026): Founding #7 is held for Luke's wallet montanakind.eth.
// Keys are compared case-insensitively against the agent's wallet address.
export const FOUNDING_RESERVED: Record<number, string> = {
  7: "0x517586dc440cd88df2ce313c18ccae0bcda83668",
};

// Pick the Founding number for an eligible agent, or null if none is available.
// - A wallet that a number is reserved for gets that number (if it is free and within the cap).
// - Everyone else gets the lowest number in 1..max that is not taken and not reserved for another wallet.
// - The cap counts assigned spots (taken.size), so at most `max` spots are ever given out, reserved ones included.
export function pickFoundingNo(address: string, taken: Iterable<number>, max: number, reserved: Record<number, string> = FOUNDING_RESERVED): number | null {
  const used = new Set<number>();
  for (const n of taken) used.add(Number(n));
  if (used.size >= max) return null;
  const addr = String(address || "").toLowerCase();
  const res = new Map<number, string>();
  for (const [k, v] of Object.entries(reserved)) res.set(Number(k), String(v).toLowerCase());
  for (const [n, owner] of res) {
    if (owner === addr && n >= 1 && n <= max && !used.has(n)) return n;
  }
  for (let n = 1; n <= max; n++) {
    if (used.has(n)) continue;
    const owner = res.get(n);
    if (owner !== undefined && owner !== addr) continue; // held for another wallet
    return n;
  }
  return null;
}
