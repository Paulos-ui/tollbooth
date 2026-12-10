import { parsePaymentRequirement, type PaymentRequirement } from "./x402.js";

export const STOA_MCP_URL = "https://stoadex.com/mcp";
const USER_AGENT = "tollbooth/0.1 (+x402 gasless payer)";

/** Retry a request that failed at the network level (DNS, reset, timeout). HTTP errors are returned as-is. */
export function resilient(fetchImpl: typeof fetch, tries = 4, delayMs = 1500): typeof fetch {
  return async (input, init) => {
    for (let i = 1; ; i++) {
      try {
        return await fetchImpl(input, { ...init, signal: AbortSignal.timeout(30_000) });
      } catch (err) {
        if (i >= tries) throw err;
        await new Promise((r) => setTimeout(r, delayMs * i));
      }
    }
  };
}

export interface StoaService {
  id: string;
  name: string;
  summary: string;
  category: string;
  pricePerCallUsdg: string;
  endpoint: string;
  docs?: string;
  paidCalls?: number;
  sellerWallet: string;
}

/** List paid services through Stoa's public MCP tool `agent_services`. */
export async function listServices(fetchImpl: typeof fetch = fetch): Promise<StoaService[]> {
  const res = await resilient(fetchImpl)(STOA_MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "user-agent": USER_AGENT,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "agent_services", arguments: {} } }),
  });
  if (!res.ok) throw new Error(`Stoa MCP returned HTTP ${res.status}`);
  const body = (await res.json()) as { result?: { structuredContent?: { services?: StoaService[] } }; error?: unknown };
  const services = body.result?.structuredContent?.services;
  if (!Array.isArray(services)) throw new Error(`unexpected agent_services response: ${JSON.stringify(body).slice(0, 200)}`);
  return services;
}

export function withQuery(endpoint: string, query: Record<string, string>): string {
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error(`refusing non-HTTPS service endpoint: ${endpoint}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url.toString();
}

export type FirstCall =
  | { kind: "payment-required"; req: PaymentRequirement; raw: unknown }
  | { kind: "free"; status: number; body: string };

/** Step 1–2: call the service unpaid and read its HTTP 402 requirement. */
export async function requestPaymentRequirement(url: string, fetchImpl: typeof fetch = fetch): Promise<FirstCall> {
  const res = await resilient(fetchImpl)(url, { headers: { accept: "application/json", "user-agent": USER_AGENT } });
  const text = await res.text();
  if (res.status !== 402) {
    if (res.ok) return { kind: "free", status: res.status, body: text };
    throw new Error(`service answered HTTP ${res.status} instead of 402: ${text.slice(0, 300)}`);
  }
  const raw = JSON.parse(text) as unknown;
  return { kind: "payment-required", req: parsePaymentRequirement(raw), raw };
}

export interface PaidCallResult {
  status: number;
  body: string;
  attempts: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Step 5–6: call again with the X-Stoa-Pay header. The seller looks the payment up on-chain, which
 * can lag a block or two behind our receipt, so "not paid yet" is retried with backoff. The seller
 * accepts each payment once, so a 2xx is final.
 */
export async function callWithPayment(
  url: string,
  headerName: string,
  headerValue: string,
  opts: { attempts?: number; baseDelayMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<PaidCallResult> {
  const attempts = opts.attempts ?? 8;
  const base = opts.baseDelayMs ?? 1500;
  const fetchImpl = resilient(opts.fetchImpl ?? fetch);
  let last = { status: 0, body: "" };
  for (let i = 1; i <= attempts; i++) {
    const res = await fetchImpl(url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT, [headerName]: headerValue },
    });
    last = { status: res.status, body: await res.text() };
    if (res.ok) return { ...last, attempts: i };
    const retryable = res.status === 402 || res.status === 404 || res.status === 409 || res.status >= 500;
    if (!retryable || i === attempts) break;
    await sleep(base * i);
  }
  throw Object.assign(new Error(`paid call failed with HTTP ${last.status}: ${last.body.slice(0, 300)}`), { last });
}
