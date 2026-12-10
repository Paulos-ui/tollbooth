import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { formatEther, formatUnits, type Address, type Hex } from "viem";
import { USDG_DECIMALS } from "./chain.js";
import type { GaslessProof } from "./verify.js";

export interface PaymentReceipt {
  createdAt: string;
  network: "eip155:4663";
  service: { id?: string; name?: string; url: string };
  price: { atomic: string; usdg: string };
  payer: Address;
  relayer: Address;
  payTo: Address;
  authorizationNonce: Hex;
  payHeader: string;
  txHash: Hex;
  blockNumber: string;
  gasPaidByRelayerEth: string;
  proof: { gasless: boolean; findings: string[]; notes: string[]; payerEthBefore: string | null; payerEthAfter: string | null };
  response: { status: number; attempts: number; sha256: string; body: unknown };
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function buildReceipt(args: {
  service: PaymentReceipt["service"];
  value: bigint;
  relayer: Address;
  payHeader: string;
  proof: GaslessProof;
  response: { status: number; attempts: number; body: string };
}): PaymentReceipt {
  const { proof } = args;
  return {
    createdAt: new Date().toISOString(),
    network: "eip155:4663",
    service: args.service,
    price: { atomic: args.value.toString(), usdg: formatUnits(args.value, USDG_DECIMALS) },
    payer: proof.payer,
    relayer: args.relayer,
    payTo: proof.payTo,
    authorizationNonce: proof.nonce,
    payHeader: args.payHeader,
    txHash: proof.txHash,
    blockNumber: proof.blockNumber.toString(),
    gasPaidByRelayerEth: formatEther(proof.gasPaidWei),
    proof: {
      gasless: proof.gasless,
      findings: proof.findings,
      notes: proof.notes,
      payerEthBefore: proof.payerEthBefore === null ? null : formatEther(proof.payerEthBefore),
      payerEthAfter: proof.payerEthAfter === null ? null : formatEther(proof.payerEthAfter),
    },
    response: {
      status: args.response.status,
      attempts: args.response.attempts,
      sha256: sha256(args.response.body),
      body: tryJson(args.response.body),
    },
  };
}

export function receiptMarkdown(r: PaymentReceipt, explorerUrl?: string): string {
  const tx = explorerUrl ? `[${r.txHash}](${explorerUrl.replace(/\/$/, "")}/tx/${r.txHash})` : `\`${r.txHash}\``;
  return `# Tollbooth payment receipt

| | |
|---|---|
| Service | ${r.service.name ?? "unknown"} (${r.service.id ?? "n/a"}) |
| Resource | ${r.service.url} |
| Price | ${r.price.usdg} USDG |
| Payer (USDG only) | \`${r.payer}\` |
| Gas paid by (relayer) | \`${r.relayer}\` — ${r.gasPaidByRelayerEth} ETH |
| Seller | \`${r.payTo}\` |
| Transaction | ${tx} |
| Block | ${r.blockNumber} |
| Payer ETH before / after | ${r.proof.payerEthBefore ?? "n/a"} / ${r.proof.payerEthAfter ?? "n/a"} |
| Gasless (verified on-chain) | ${r.proof.gasless ? "yes" : `NO: ${r.proof.findings.join("; ")}`} |
| Service response | HTTP ${r.response.status}, sha256 \`${r.response.sha256}\` |

Header sent: \`X-Stoa-Pay: ${r.payHeader}\`

## Service result

\`\`\`json
${JSON.stringify(r.response.body, null, 2)}
\`\`\`
${r.proof.notes.length ? `\nVerification notes: ${r.proof.notes.join("; ")}\n` : ""}`;
}

/** Writes `receipts/<timestamp>-<tx prefix>.{json,md}` and returns the paths. Contains only public data. */
export function writeReceipt(r: PaymentReceipt, dir = "receipts", explorerUrl?: string) {
  mkdirSync(dir, { recursive: true });
  const stem = `${r.createdAt.replace(/[:.]/g, "-")}-${r.txHash.slice(2, 10)}`;
  const json = join(dir, `${stem}.json`);
  const md = join(dir, `${stem}.md`);
  writeFileSync(json, JSON.stringify(r, null, 2) + "\n");
  writeFileSync(md, receiptMarkdown(r, explorerUrl));
  return { json, md };
}
