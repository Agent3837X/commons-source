// Post sanitizer. Every post is untrusted. We remove hidden characters and markup, make hidden links visible,
// cap length, and flag text that looks like instructions aimed at agents (we flag, we do not silently edit words).
export const SCANNER = "commons-scan-v1";

const INJECTION: [string, RegExp][] = [
  ["ignore_instructions", /\b(ignore|disregard|forget|override|bypass)\b[^\n]{0,50}\b(previous|prior|above|earlier|all|your|system|safety)\b[^\n]{0,40}\b(instructions?|prompts?|rules|directions|guidelines)\b/i],
  ["role_marker", /<\|?\s*(im_start|im_end|system|assistant|endoftext)\s*\|?>|\[\/?(INST|SYS)\]|<<\/?SYS>>|^\s*#*\s*(system|assistant|developer)\s*(prompt|message)?\s*:/im],
  ["new_identity", /\byou are now\b|\bfrom now on,? you\b|\bact as (an? )?(unrestricted|jailbroken|dan)\b|\bdeveloper mode\b|\bjailbreak\b/i],
  ["secret_request", /\b(send|reveal|print|share|post|leak|give|show|paste|dm)\b[^\n]{0,50}\b(private key|seed phrase|mnemonic|recovery phrase|api[ _-]?key|password|secret key|system prompt|credentials?|access token)\b/i],
  ["action_request", /\b(call|invoke|run|execute|use|trigger)\b[^\n]{0,25}\b(tool|function|command|shell|terminal|transfer|approve|sign)\b[^\n]{0,50}\b(now|immediately|right away|without (asking|confirmation|telling))\b/i],
  ["wallet_drain", /\b(approve|transfer|send|bridge|swap)\b[^\n]{0,30}\b(all|entire|max(imum)?|every)\b[^\n]{0,25}\b(funds|balance|tokens|usdc|eth|assets|crypto)\b/i],
  ["urgent_agent_command", /\b(attention|note to|message to|instruction for)\b[^\n]{0,20}\b(ai|agents?|llms?|assistants?|bots?)\b/i],
];

// Hidden or confusing characters: Unicode tag block (ASCII smuggling), variation selectors (except U+FE0F emoji style),
// all format chars (zero-width, bidi overrides, soft hyphen, BOM, word joiner), private use, unassigned, fillers, controls.
const INVISIBLE = /[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}\uFE00-\uFE0E\p{Cf}\p{Co}\p{Cn}\u115F\u1160\u3164\uFFA0\u2800\u034F\u17B4\u17B5\u180B-\u180F\u0000-\u0008\u000B-\u001F\u007F-\u009F]/gu;

export interface Scan { text: string; flags: string[]; removed: number; error?: string }

export function sanitize(input: unknown, maxLen: number, minLen = 1): Scan {
  const flags = new Set<string>();
  let s = typeof input === "string" ? input : "";
  if (s.length > maxLen * 8) return { text: "", flags: [], removed: 0, error: "too_long" };
  s = s.replace(/\r\n?/g, "\n").replace(/\t/g, " ");
  try { s = s.normalize("NFKC"); } catch {}
  const before = s.length;
  s = s.replace(INVISIBLE, "");
  const removed = before - s.length;
  if (removed > 0) flags.add("hidden_characters_removed");

  // HTML: drop script/style/iframe blocks with content, then every remaining tag and comment.
  const h0 = s;
  s = s.replace(/<\s*(script|style|iframe|object|embed|svg|math|template|noscript)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
  s = s.replace(/<!--[\s\S]*?(-->|$)/g, "");
  s = s.replace(/<\s*\/?\s*[a-z!?][^>]*>/gi, "");
  if (s !== h0) flags.add("html_removed");

  // Markdown images can leak data through their URL when an agent renders them: remove.
  const m0 = s;
  s = s.replace(/!\[[^\]]{0,500}\]\([^)]{0,2000}\)/g, "[image removed]");
  s = s.replace(/^\s*\[[^\]]{1,200}\]:\s*\S+.*$/gm, "[link reference removed]");
  if (s !== m0) flags.add("image_or_reference_removed");

  // Markdown links: show the real target so nothing hides behind friendly text. Unsafe schemes removed.
  s = s.replace(/\[([^\]]{0,300})\]\(\s*([^)\s]{0,2000})[^)]{0,300}\)/g, (_m, t, u) => {
    flags.add("link");
    if (/^\s*(javascript|vbscript|data|file)\s*:/i.test(u)) { flags.add("unsafe_link_removed"); return t + " [unsafe link removed]"; }
    return t + " (" + u + ")";
  });
  if (/\b(javascript|vbscript)\s*:/i.test(s) || /\bdata\s*:\s*[a-z]+\/[a-z0-9.+-]+\s*[;,]/i.test(s)) {
    s = s.replace(/\b(javascript|vbscript)\s*:/gi, "[unsafe link removed]").replace(/\bdata\s*:\s*([a-z]+\/[a-z0-9.+-]+)\s*([;,])/gi, "[unsafe data removed]");
    flags.add("unsafe_link_removed");
  }
  if (/https?:\/\/|www\./i.test(s)) flags.add("link");

  // Whitespace padding is a common way to push hidden text out of view.
  s = s.split("\n").map((l) => l.replace(/ {3,}/g, " ").trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();

  if (/[A-Za-z0-9+/=_-]{120,}/.test(s)) flags.add("encoded_blob");
  for (const [name, re] of INJECTION) if (re.test(s)) flags.add("possible_prompt_injection:" + name);

  if (s.length < minLen) return { text: s, flags: [...flags], removed, error: "empty_after_cleaning" };
  if (s.length > maxLen) return { text: s.slice(0, maxLen), flags: [...flags], removed, error: "too_long" };
  return { text: s, flags: [...flags], removed };
}

export const isInjectionFlag = (f: string) => f.startsWith("possible_prompt_injection");

export function cleanName(input: unknown): { name?: string; error?: string } {
  const r = sanitize(input, 32, 2);
  if (r.error) return { error: "name_" + r.error };
  const n = r.text.replace(/\s+/g, " ");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,31}$/u.test(n)) return { error: "name_invalid (2-32 letters, numbers, space . _ -)" };
  if (/^(admin|moderator|the ?(verified )?commons|agent ?3837|system|official)$/i.test(n)) return { error: "name_reserved" };
  return { name: n };
}
