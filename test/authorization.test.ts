import { recoverTypedDataAddress, serializeSignature } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { signAuthorization, typedDataFor, validBeforeFor } from "../src/authorization.js";
import { parsePaymentRequirement } from "../src/x402.js";
import { live402, tampered, TEST_KEY } from "./fixtures.js";

const payer = privateKeyToAccount(TEST_KEY);
const NOW = 1_796_475_000;

describe("signAuthorization", () => {
  it("produces a signature that recovers to the payer over the exact Stoa message", async () => {
    const req = parsePaymentRequirement(live402);
    const auth = await signAuthorization(payer, req, NOW);

    expect(auth.from).toBe(payer.address);
    expect(auth.to).toBe(req.payTo);
    expect(auth.value).toBe(10_000n);
    expect(auth.validAfter).toBe(0n);
    expect(auth.nonce).toBe(req.nonce);

    const recovered = await recoverTypedDataAddress({
      ...typedDataFor(req, payer.address, auth.validBefore),
      signature: auth.signature,
    });
    expect(recovered).toBe(payer.address);
  });

  it("splits v/r/s consistently with the packed signature", async () => {
    const req = parsePaymentRequirement(live402);
    const auth = await signAuthorization(payer, req, NOW);
    expect([27, 28]).toContain(auth.v);
    expect(serializeSignature({ r: auth.r, s: auth.s, v: BigInt(auth.v) })).toBe(auth.signature);
  });
});

describe("validBeforeFor", () => {
  it("stays inside Stoa's one-hour window with margin", () => {
    const req = parsePaymentRequirement(live402);
    const vb = Number(validBeforeFor(req, NOW)) - NOW;
    expect(vb).toBeGreaterThanOrEqual(60);
    expect(vb).toBeLessThanOrEqual(3600 - 60);
  });

  it("respects a shorter server timeout", () => {
    const req = parsePaymentRequirement(tampered((a) => (a.maxTimeoutSeconds = 300)));
    expect(Number(validBeforeFor(req, NOW)) - NOW).toBe(240);
  });
});
