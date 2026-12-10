import { decodeEventLog, getAddress, type Address, type Hex, type PublicClient } from "viem";
import { USDG_ADDRESS, usdgAbi } from "./chain.js";

export interface GaslessProof {
  txHash: Hex;
  blockNumber: bigint;
  /** Who sent the transaction and paid the gas. */
  gasPayer: Address;
  gasPaidWei: bigint;
  /** Who authorized the USDG transfer (EIP-3009 AuthorizationUsed). */
  payer: Address;
  payTo: Address;
  value: bigint;
  nonce: Hex;
  /** Payer's ETH balance in the block before and the block of the payment. */
  payerEthBefore: bigint | null;
  payerEthAfter: bigint | null;
  gasless: boolean;
  /** Problems that make the payment not a valid gasless USDG payment. */
  findings: string[];
  /** Limits of the check itself, not problems with the payment. */
  notes: string[];
}

interface DecodedAuth { authorizer: Address; nonce: Hex }
interface DecodedTransfer { from: Address; to: Address; value: bigint }

/** Pull the USDG AuthorizationUsed and Transfer events out of a receipt's logs. */
export function extractUsdgEvents(logs: readonly { address: string; data: Hex; topics: readonly Hex[] }[]) {
  const auths: DecodedAuth[] = [];
  const transfers: DecodedTransfer[] = [];
  for (const log of logs) {
    if (log.address.toLowerCase() !== USDG_ADDRESS.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: usdgAbi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      if (ev.eventName === "AuthorizationUsed") auths.push(ev.args as DecodedAuth);
      if (ev.eventName === "Transfer") transfers.push(ev.args as DecodedTransfer);
    } catch {
      // A USDG event outside our ABI subset (e.g. Approval); not relevant to the proof.
    }
  }
  return { auths, transfers };
}

/**
 * Independently prove, from chain data alone, that a payment was gasless: the USDG moved by
 * an EIP-3009 authorization from the payer, while a different address sent the transaction and paid
 * the gas, and the payer's ETH balance did not change. Needs no trust in Tollbooth's own logs.
 */
export async function proveGasless(client: PublicClient, txHash: Hex): Promise<GaslessProof> {
  const [tx, receipt] = await Promise.all([
    client.getTransaction({ hash: txHash }),
    client.getTransactionReceipt({ hash: txHash }),
  ]);
  const findings: string[] = [];
  const notes: string[] = [];
  if (receipt.status !== "success") findings.push("transaction reverted");
  if (!tx.to || tx.to.toLowerCase() !== USDG_ADDRESS.toLowerCase()) findings.push(`transaction target ${tx.to} is not USDG`);

  const { auths, transfers } = extractUsdgEvents(receipt.logs);
  const auth = auths[0];
  if (!auth) throw new Error(`no USDG AuthorizationUsed event in ${txHash}: not an EIP-3009 payment`);
  const transfer = transfers.find((t) => t.from.toLowerCase() === auth.authorizer.toLowerCase());
  if (!transfer) throw new Error(`no USDG Transfer from authorizer ${auth.authorizer} in ${txHash}`);

  const payer = getAddress(auth.authorizer);
  const gasPayer = getAddress(tx.from);
  const blockNumber = receipt.blockNumber;
  let payerEthBefore: bigint | null = null;
  let payerEthAfter: bigint | null = null;
  try {
    [payerEthBefore, payerEthAfter] = await Promise.all([
      client.getBalance({ address: payer, blockNumber: blockNumber - 1n }),
      client.getBalance({ address: payer, blockNumber }),
    ]);
  } catch {
    notes.push("RPC has no historical state for that block; payer ETH balance not compared");
  }

  if (gasPayer === payer) findings.push("payer sent the transaction itself (not gasless)");
  if (payerEthBefore !== null && payerEthAfter !== payerEthBefore) findings.push("payer ETH balance changed in the payment block");

  return {
    txHash,
    blockNumber,
    gasPayer,
    gasPaidWei: receipt.gasUsed * receipt.effectiveGasPrice,
    payer,
    payTo: getAddress(transfer.to),
    value: transfer.value,
    nonce: auth.nonce,
    payerEthBefore,
    payerEthAfter,
    gasless: findings.length === 0,
    findings,
    notes,
  };
}
