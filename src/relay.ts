import type { Hex, PublicClient, TransactionReceipt, WalletClient } from "viem";
import { usdgAbi } from "./chain.js";
import type { SignedAuthorization } from "./authorization.js";
import type { PaymentRequirement } from "./x402.js";

export interface RelayResult {
  txHash: Hex;
  receipt: TransactionReceipt;
}

/**
 * Submit the payer's signed authorization from the relayer wallet. The relayer is the transaction
 * sender and pays the gas; the USDG moves from the payer to the seller. The call is simulated first
 * so a bad signature or spent nonce fails for free instead of costing gas.
 */
export async function relayAuthorization(
  publicClient: PublicClient,
  relayer: WalletClient,
  req: PaymentRequirement,
  auth: SignedAuthorization,
): Promise<RelayResult> {
  const account = relayer.account;
  if (!account) throw new Error("relayer wallet has no account");

  const { request } = await publicClient.simulateContract({
    account,
    address: req.asset,
    abi: usdgAbi,
    functionName: "transferWithAuthorization",
    args: [auth.from, auth.to, auth.value, auth.validAfter, auth.validBefore, auth.nonce, auth.v, auth.r, auth.s],
  });

  const txHash = await relayer.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  if (receipt.status !== "success") {
    throw new Error(`transferWithAuthorization reverted in tx ${txHash}`);
  }
  return { txHash, receipt };
}
