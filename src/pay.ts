import { createPublicClient, createWalletClient, fallback, formatUnits, http, type PublicClient } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { FALLBACK_RPC_URLS, robinhoodChain, USDG_DECIMALS, usdgAbi } from "./chain.js";
import { signAuthorization } from "./authorization.js";
import { preflight, type PreflightReport } from "./preflight.js";
import { buildReceipt, type PaymentReceipt } from "./receipt.js";
import { relayAuthorization } from "./relay.js";
import { callWithPayment, requestPaymentRequirement } from "./stoa.js";
import { proveGasless } from "./verify.js";
import { buildPayHeader, type PaymentRequirement } from "./x402.js";

export type StepLog = (step: string, detail?: string) => void;

export interface PayOptions {
  url: string;
  service?: { id?: string; name?: string };
  payer: PrivateKeyAccount;
  relayer: PrivateKeyAccount;
  rpcUrl: string;
  maxPrice: bigint;
  dryRun: boolean;
  log: StepLog;
}

export type PayOutcome =
  | { kind: "free"; status: number; body: string }
  | { kind: "blocked"; req: PaymentRequirement; preflight: PreflightReport }
  | { kind: "dry-run"; req: PaymentRequirement; preflight: PreflightReport; payHeader: string }
  | { kind: "paid"; receipt: PaymentReceipt };

/** RPC_URL first, then public fallbacks, so one slow node does not stop a payment. */
export function transportFor(rpcUrl: string) {
  const urls = [rpcUrl, ...FALLBACK_RPC_URLS.filter((u) => u !== rpcUrl)];
  // Short per-RPC timeout and no per-RPC retry: a slow node hands over to the next one within seconds.
  return fallback(urls.map((u) => http(u, { timeout: 8_000, retryCount: 0 })), { retryCount: 2 });
}

export function publicClientFor(rpcUrl: string): PublicClient {
  return createPublicClient({ chain: robinhoodChain(rpcUrl), transport: transportFor(rpcUrl) }) as PublicClient;
}

const usdg = (x: bigint) => `${formatUnits(x, USDG_DECIMALS)} USDG`;

/**
 * The whole bounty flow: 402 → validate → preflight → sign EIP-3009 → relayer submits →
 * call with X-Stoa-Pay → prove gasless on-chain → receipt. Stops before spending anything if a check fails.
 */
export async function payForCall(o: PayOptions): Promise<PayOutcome> {
  const client = publicClientFor(o.rpcUrl);

  o.log("1/6 call service unpaid", o.url);
  const first = await requestPaymentRequirement(o.url);
  if (first.kind === "free") return first;
  const { req } = first;

  o.log(
    "2/6 read HTTP 402",
    `${usdg(req.value)} to ${req.payTo}, asset USDG, chain ${req.domain.chainId}, nonce ${req.nonce.slice(0, 10)}…`,
  );

  const report = await preflight(client, {
    req,
    payer: o.payer.address,
    relayer: o.relayer.address,
    maxPrice: o.maxPrice,
  });
  for (const c of report.checks) o.log(`   ${c.ok ? "pass" : "FAIL"}  ${c.name}`, c.detail);
  if (!report.ok) return { kind: "blocked", req, preflight: report };

  const payHeader = buildPayHeader(req, o.payer.address);
  const auth = await signAuthorization(o.payer, req);
  o.log("3/6 sign TransferWithAuthorization (EIP-712, off-chain)", `payer ${o.payer.address}, valid until ${new Date(Number(auth.validBefore) * 1000).toISOString()}`);

  if (o.dryRun) {
    await client.simulateContract({
      account: o.relayer.address,
      address: req.asset,
      abi: usdgAbi,
      functionName: "transferWithAuthorization",
      args: [auth.from, auth.to, auth.value, auth.validAfter, auth.validBefore, auth.nonce, auth.v, auth.r, auth.s],
    });
    o.log("4/6 relay simulated (dry run, nothing broadcast)", `relayer ${o.relayer.address} would send it; signature accepted by USDG`);
    return { kind: "dry-run", req, preflight: report, payHeader };
  }

  const wallet = createWalletClient({ account: o.relayer, chain: robinhoodChain(o.rpcUrl), transport: transportFor(o.rpcUrl) });
  const { txHash, receipt } = await relayAuthorization(client, wallet, req, auth);
  o.log("4/6 relayer submitted transferWithAuthorization", `${txHash} (block ${receipt.blockNumber}, gas paid by ${o.relayer.address})`);

  o.log(`5/6 call again with ${req.headerName}`, payHeader);
  // The money has moved at this point, so a failed call must still produce a receipt
  // (tx hash + error) instead of losing the evidence.
  let response: { status: number; attempts: number; body: string };
  try {
    response = await callWithPayment(o.url, req.headerName, payHeader);
    o.log("6/6 service result received", `HTTP ${response.status} after ${response.attempts} attempt(s), ${response.body.length} bytes`);
  } catch (err) {
    const last = (err as { last?: { status: number; body: string } }).last ?? { status: 0, body: String(err) };
    response = { ...last, attempts: -1 };
    o.log("6/6 FAIL paid call did not return a result", `HTTP ${last.status}: ${last.body.slice(0, 200)}`);
  }

  const proof = await proveGasless(client, txHash);
  const paidReceipt = buildReceipt({
    service: { ...o.service, url: o.url },
    value: req.value,
    relayer: o.relayer.address,
    payHeader,
    proof,
    response,
  });
  return { kind: "paid", receipt: paidReceipt };
}
