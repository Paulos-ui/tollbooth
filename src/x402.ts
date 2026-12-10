import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import { ROBINHOOD_CHAIN_ID, USDG_ADDRESS } from "./chain.js";

/**
 * A Stoa payment requirement, reduced to the fields Tollbooth trusts after validation.
 * Everything here was checked against the chain constants and against itself.
 */
export interface PaymentRequirement {
  resource: string;
  asset: Address;
  payTo: Address;
  value: bigint;
  maxTimeoutSeconds: number;
  nonce: Hex;
  domain: { name: string; version: string; chainId: number; verifyingContract: Address };
  /** Header template with `<payer address>` still in place, e.g. `stoa3009:<svc>:<id>:<block>:<payer address>`. */
  headerTemplate: string;
  headerName: string;
  priceLabel?: string;
}

export class PaymentRequirementError extends Error {
  override name = "PaymentRequirementError";
}

const PAYER_PLACEHOLDER = "<payer address>";

function fail(msg: string): never {
  throw new PaymentRequirementError(msg);
}

function asRecord(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(`${what} is not an object`);
  return v as Record<string, unknown>;
}

function asString(v: unknown, what: string): string {
  if (typeof v !== "string" || v.length === 0) fail(`${what} is missing`);
  return v;
}

function asAddress(v: unknown, what: string): Address {
  const s = asString(v, what);
  if (!isAddress(s, { strict: false })) fail(`${what} is not an address: ${s}`);
  return getAddress(s);
}

function sameAddress(a: Address, b: Address) {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Parse the body of a Stoa HTTP 402 response and refuse anything that does not describe
 * exactly one USDG TransferWithAuthorization on Robinhood Chain.
 *
 * The 402 is server-supplied input that we are about to sign; every field that ends up in the
 * signature is cross-checked so a tampered or misconfigured response cannot redirect funds.
 */
export function parsePaymentRequirement(body: unknown): PaymentRequirement {
  const root = asRecord(body, "402 body");
  if (root.x402Version !== 1) fail(`unsupported x402Version: ${String(root.x402Version)}`);
  const accepts = root.accepts;
  if (!Array.isArray(accepts) || accepts.length === 0) fail("402 body has no `accepts` entries");

  const a = asRecord(
    accepts.find((x) => typeof x === "object" && x !== null && (x as Record<string, unknown>).scheme === "exact"),
    "`exact` scheme entry",
  );

  if (a.network !== `eip155:${ROBINHOOD_CHAIN_ID}`) fail(`network must be eip155:${ROBINHOOD_CHAIN_ID}, got ${String(a.network)}`);

  const asset = asAddress(a.asset, "asset");
  if (!sameAddress(asset, USDG_ADDRESS)) fail(`asset ${asset} is not USDG (${USDG_ADDRESS})`);

  const payTo = asAddress(a.payTo, "payTo");
  const valueStr = asString(a.maxAmountRequired, "maxAmountRequired");
  if (!/^\d+$/.test(valueStr)) fail(`maxAmountRequired is not an integer: ${valueStr}`);
  const value = BigInt(valueStr);
  if (value <= 0n) fail("maxAmountRequired must be positive");

  const nonce = asString(a.nonce, "nonce");
  if (!isHex(nonce) || nonce.length !== 66) fail(`nonce must be 32 bytes hex, got ${nonce}`);

  const timeout = Number(a.maxTimeoutSeconds ?? 3600);
  if (!Number.isFinite(timeout) || timeout <= 0) fail("maxTimeoutSeconds is invalid");

  const sign = asRecord(a.sign, "sign");
  const d = asRecord(sign.domain, "sign.domain");
  const domain = {
    name: asString(d.name, "sign.domain.name"),
    version: asString(d.version, "sign.domain.version"),
    chainId: Number(d.chainId),
    verifyingContract: asAddress(d.verifyingContract, "sign.domain.verifyingContract"),
  };
  if (domain.chainId !== ROBINHOOD_CHAIN_ID) fail(`sign.domain.chainId must be ${ROBINHOOD_CHAIN_ID}`);
  if (!sameAddress(domain.verifyingContract, asset)) fail("sign.domain.verifyingContract does not match asset");
  if (sign.primaryType !== "TransferWithAuthorization") fail(`unexpected primaryType: ${String(sign.primaryType)}`);

  const m = asRecord(sign.message, "sign.message");
  if (!sameAddress(asAddress(m.to, "sign.message.to"), payTo)) fail("sign.message.to does not match payTo");
  if (String(m.value) !== valueStr) fail("sign.message.value does not match maxAmountRequired");
  if (String(m.nonce).toLowerCase() !== nonce.toLowerCase()) fail("sign.message.nonce does not match nonce");

  const header = asRecord(a.header, "header");
  const headerNames = Object.keys(header);
  if (headerNames.length !== 1) fail("expected exactly one payment header");
  const headerName = headerNames[0]!;
  const headerTemplate = asString(header[headerName], `header.${headerName}`);
  if (!headerTemplate.endsWith(PAYER_PLACEHOLDER)) fail(`header template has no ${PAYER_PLACEHOLDER} slot`);

  return {
    resource: asString(a.resource, "resource"),
    asset,
    payTo,
    value,
    maxTimeoutSeconds: timeout,
    nonce: nonce as Hex,
    domain,
    headerTemplate,
    headerName,
    priceLabel: typeof root.price === "string" ? root.price : undefined,
  };
}

/** Fill the payer slot of the header template. */
export function buildPayHeader(req: PaymentRequirement, payer: Address): string {
  return req.headerTemplate.slice(0, -PAYER_PLACEHOLDER.length) + getAddress(payer);
}
