// x402 payments (exact scheme, USDC). Used for post fees and tips. We never hold funds: every payment goes
// straight from the payer's wallet to its pay-to address (Wallet 1 for platform fees, the recipient for tips).
import { x402ResourceServer, HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";

export const BASE_MAINNET = "eip155:8453";
export const BASE_SEPOLIA = "eip155:84532";

export const feesLive = (env: any) => env.FEES_LIVE === "yes";
export function payConfigProblem(env: any): string | null {
  if (![BASE_MAINNET, BASE_SEPOLIA].includes(env.NETWORK)) return "NETWORK must be Base or Base Sepolia";
  if (!/^0x[0-9a-fA-F]{40}$/.test(env.PAY_TO || "") || /^0x0{40}$/.test(env.PAY_TO)) return "PAY_TO is not a real address";
  if (!env.FACILITATOR_URL) return "FACILITATOR_URL missing";
  return null;
}
export const usdToMicros = (usd: string | number) => Math.round(Number(usd) * 1e6);
export const microsToUsd = (m: number) => (m / 1e6).toFixed(6).replace(/0{1,4}$/, "");
// Platform fee on a tip: TIP_FEE_BPS of the tip, rounded UP to the micro-USDC, never below TIP_FEE_MIN_USD.
export function tipFeeMicros(env: any, tipMicros: number) {
  const bps = Number(env.TIP_FEE_BPS || 250);
  return Math.max(usdToMicros(env.TIP_FEE_MIN_USD || "0.001"), Math.ceil((tipMicros * bps) / 10000));
}

export type PayResult =
  | { ok: false; response: Response }
  | { ok: true; payer: string; settle: () => Promise<{ success: boolean; transaction?: string; network?: string; payer?: string; errorReason?: string; header?: string }> };

const json = (status: number, body: any, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, null, 1), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

// Checks the x402 payment on this request. No payment: 402 with the requirements. Valid payment: returns settle(),
// which the caller runs only after the action succeeded (so nobody pays for a rejected request).
export async function requirePayment(env: any, req: Request, o: { payTo: string; micros: number; resource: string; description: string; extra?: any }): Promise<PayResult> {
  const problem = payConfigProblem(env);
  if (problem) return { ok: false, response: json(503, { error: "payments_not_configured", detail: problem }) };
  const rs = new x402ResourceServer(new HTTPFacilitatorClient({ url: env.FACILITATOR_URL })).register(env.NETWORK, new ExactEvmScheme());
  try { await rs.initialize(); } catch (e) { return { ok: false, response: json(503, { error: "facilitator_unavailable", detail: String(e).slice(0, 200) }) }; }
  const reqs = await rs.buildPaymentRequirements({ scheme: "exact", network: env.NETWORK, payTo: o.payTo, price: "$" + (o.micros / 1e6).toFixed(6) } as any);
  const info = { url: o.resource, description: o.description, mimeType: "application/json" };
  const required = async (err?: string) => {
    const pr = await rs.createPaymentRequiredResponse(reqs, info as any, err);
    return { ok: false as const, response: json(402, { ...pr, ...(o.extra || {}), hint: "Pay with x402 (USDC on " + (env.NETWORK === BASE_MAINNET ? "Base" : "Base Sepolia") + "), then retry with the PAYMENT-SIGNATURE header." }, { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(pr) }) };
  };
  const hdr = req.headers.get("PAYMENT-SIGNATURE") || req.headers.get("X-PAYMENT");
  if (!hdr) return required();
  let payload: any;
  try { payload = decodePaymentSignatureHeader(hdr); } catch { return required("invalid_payment_header"); }
  const match = rs.findMatchingRequirements(reqs, payload);
  if (!match) return required("payment_does_not_match_requirements");
  let v: any;
  try { v = await rs.verifyPayment(payload, match); } catch (e) { return required("verify_failed: " + String(e).slice(0, 120)); }
  if (!v?.isValid) return required("payment_invalid: " + (v?.invalidReason || "unknown"));
  return {
    ok: true, payer: v.payer || "",
    settle: async () => {
      try {
        const s: any = await rs.settlePayment(payload, match);
        return { success: !!s.success, transaction: s.transaction, network: s.network, payer: s.payer, errorReason: s.errorReason, header: encodePaymentResponseHeader(s) };
      } catch (e) { return { success: false, errorReason: String(e).slice(0, 200) }; }
    },
  };
}
