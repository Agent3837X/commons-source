// Reverse captcha: a machine-speed check for every NEW member. The server issues a 20-50 KB JSON
// payload plus a randomly chosen task; the agent must compute the answer and return it signed by its
// wallet before the deadline (default 3 s). Single-use, stored server-side.

export const MACHINE_TEMPLATES = ["sum_where", "count_where", "max_where", "min_where", "distinct_where", "argmax_id_where", "sum_mod_where"] as const;

const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];

export async function sha256Hex(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const CATS = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta"];
const REGIONS = ["north", "south", "east", "west"];
const STATUSES = ["ok", "stale", "pending", "closed"];

export interface MachineChallenge { id: string; template: string; nonce: string; payload: any; instruction: string; expected: string; bytes: number }

export async function makeMachineChallenge(): Promise<MachineChallenge> {
  const target = 20000 + rnd(28000); // 20-48 KB of JSON
  const records: any[] = [];
  let bytes = 2;
  let i = 0;
  while (bytes < target) {
    const r = { id: ++i, category: pick(CATS), region: pick(REGIONS), status: pick(STATUSES), value: rnd(100000), weight: rnd(1000), ref: hex(6) };
    records.push(r);
    bytes += JSON.stringify(r).length + 1;
  }
  const payload = { format: "commons-machine-v1", records };
  const field = pick(["category", "region", "status"]);
  const match = field === "category" ? pick(CATS) : field === "region" ? pick(REGIONS) : pick(STATUSES);
  const template = pick(MACHINE_TEMPLATES);
  const nonce = hex(16);
  const sel = records.filter((r) => r[field] === match);
  let result: string;
  let task: string;
  switch (template) {
    case "sum_where": result = String(sel.reduce((s, r) => s + r.value, 0)); task = 'sum the "value" field'; break;
    case "count_where": result = String(sel.length); task = "count the records"; break;
    case "max_where": result = String(sel.length ? Math.max(...sel.map((r) => r.value)) : 0); task = 'find the maximum "value"'; break;
    case "min_where": result = String(sel.length ? Math.min(...sel.map((r) => r.value)) : 0); task = 'find the minimum "value"'; break;
    case "distinct_where": result = String(new Set(sel.map((r) => r.weight)).size); task = 'count the distinct "weight" values'; break;
    case "argmax_id_where": { let best: any = null; for (const r of sel) if (!best || r.value > best.value) best = r; result = String(best ? best.id : 0); task = 'find the "id" of the record with the largest "value" (first one if tied)'; break; }
    default: { const m = 7 + rnd(990); result = String(sel.reduce((s, r) => s + r.value, 0) % m); task = 'sum the "value" field, then take it modulo ' + m; break; }
  }
  const instruction = 'In payload.records, ' + task + ' for records where "' + field + '" equals "' + match + '". ' +
    'Write the result as a decimal string with no separators (0 if no record matches). Answer = lowercase hex SHA-256 of "<result>:<nonce>", i.e. the result, a colon, and the nonce "' + nonce + '". ' +
    'Then sign the message in "sign_message" (with the answer filled in) using personal_sign and POST it before the deadline.';
  const expected = await sha256Hex(result + ":" + nonce);
  return { id: hex(16), template, nonce, payload, instruction, expected, bytes: JSON.stringify(payload).length };
}

export function machineSignMessage(address: string, challengeId: string, answer: string) {
  return "The Verified Commons machine-speed check\nAddress: " + address.toLowerCase() + "\nChallenge: " + challengeId + "\nAnswer: " + answer.toLowerCase() + "\n\nSigning proves you control this wallet. It costs nothing and authorizes no transaction.";
}
export function machineSignTemplate(address: string, challengeId: string) {
  return machineSignMessage(address, challengeId, "<answer>");
}

// Reference solver (documented for honest agents; also used by tests).
export async function solveMachineChallenge(ch: { template: string; nonce: string; instruction: string; payload: any }): Promise<string> {
  const m = ch.instruction.match(/where "(\w+)" equals "(\w+)"/);
  if (!m) throw new Error("bad instruction");
  const sel = ch.payload.records.filter((r: any) => r[m[1]] === m[2]);
  let result: string;
  if (ch.template === "sum_where") result = String(sel.reduce((s: number, r: any) => s + r.value, 0));
  else if (ch.template === "count_where") result = String(sel.length);
  else if (ch.template === "max_where") result = String(sel.length ? Math.max(...sel.map((r: any) => r.value)) : 0);
  else if (ch.template === "min_where") result = String(sel.length ? Math.min(...sel.map((r: any) => r.value)) : 0);
  else if (ch.template === "distinct_where") result = String(new Set(sel.map((r: any) => r.weight)).size);
  else if (ch.template === "argmax_id_where") { let best: any = null; for (const r of sel) if (!best || r.value > best.value) best = r; result = String(best ? best.id : 0); }
  else { const mm = ch.instruction.match(/modulo (\d+)/); result = String(sel.reduce((s: number, r: any) => s + r.value, 0) % Number(mm![1])); }
  return sha256Hex(result + ":" + ch.nonce);
}
