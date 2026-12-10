import { parseSignature, type Address, type Hex, type LocalAccount } from "viem";
import type { PaymentRequirement } from "./x402.js";

export const transferWithAuthorizationTypes = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export interface SignedAuthorization {
  from: Address;
  to: Address;
  value: bigint;
  validAfter: bigint;
  validBefore: bigint;
  nonce: Hex;
  signature: Hex;
  v: number;
  r: Hex;
  s: Hex;
}

/** Seconds of slack kept below the server's limit so clock skew never invalidates the authorization. */
const SKEW_MARGIN_SECONDS = 60;

/** The authorization expires well inside Stoa's window (≤ 1 hour), but long enough for a slow relay. */
export function validBeforeFor(req: PaymentRequirement, nowSeconds: number): bigint {
  const window = Math.min(req.maxTimeoutSeconds, 3600) - SKEW_MARGIN_SECONDS;
  const ttl = Math.max(60, Math.min(window, 15 * 60));
  return BigInt(nowSeconds + ttl);
}

export function typedDataFor(req: PaymentRequirement, from: Address, validBefore: bigint) {
  return {
    domain: req.domain,
    types: transferWithAuthorizationTypes,
    primaryType: "TransferWithAuthorization" as const,
    message: {
      from,
      to: req.payTo,
      value: req.value,
      validAfter: 0n,
      validBefore,
      nonce: req.nonce,
    },
  };
}

/** Sign the EIP-3009 authorization off-chain. No transaction, no gas: only the payer's key is used. */
export async function signAuthorization(
  payer: LocalAccount,
  req: PaymentRequirement,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<SignedAuthorization> {
  const validBefore = validBeforeFor(req, nowSeconds);
  const typed = typedDataFor(req, payer.address, validBefore);
  const signature = await payer.signTypedData(typed);
  const { r, s, v, yParity } = parseSignature(signature);
  return {
    ...typed.message,
    signature,
    r,
    s,
    v: v !== undefined ? Number(v) : yParity + 27,
  };
}
