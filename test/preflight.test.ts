import type { Address, PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import { preflight } from "../src/preflight.js";
import { parsePaymentRequirement } from "../src/x402.js";
import { live402 } from "./fixtures.js";

const PAYER: Address = "0x00000000000000000000000000000000000000a1";
const RELAYER: Address = "0x00000000000000000000000000000000000000b2";

function fakeChain(state: { name?: string; usdg?: bigint; eth?: Record<string, bigint>; nonceUsed?: boolean }) {
  return {
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === "name") return state.name ?? "Global Dollar";
      if (functionName === "balanceOf") return state.usdg ?? 1_000_000n;
      if (functionName === "authorizationState") return state.nonceUsed ?? false;
      throw new Error(functionName);
    },
    getBalance: async ({ address }: { address: Address }) => state.eth?.[address] ?? (address === RELAYER ? 10n ** 15n : 0n),
  } as unknown as PublicClient;
}

const req = parsePaymentRequirement(live402);
const failing = (r: Awaited<ReturnType<typeof preflight>>) => r.checks.filter((c) => !c.ok).map((c) => c.name);

describe("preflight", () => {
  it("passes a funded payer with zero ETH and a funded relayer", async () => {
    const r = await preflight(fakeChain({}), { req, payer: PAYER, relayer: RELAYER, maxPrice: 50_000n });
    expect(failing(r)).toEqual([]);
    expect(r.payerEth).toBe(0n);
  });

  it("blocks a price above the cap", async () => {
    const r = await preflight(fakeChain({}), { req, payer: PAYER, relayer: RELAYER, maxPrice: 9_999n });
    expect(failing(r)).toEqual(["price within cap"]);
  });

  it("blocks an empty payer, a spent nonce and a broke relayer together", async () => {
    const r = await preflight(fakeChain({ usdg: 0n, nonceUsed: true, eth: { [RELAYER]: 0n } }), {
      req, payer: PAYER, relayer: RELAYER, maxPrice: 50_000n,
    });
    expect(failing(r)).toEqual(["payer can afford it", "nonce unused", "relayer has gas"]);
  });

  it("refuses to let the payer pay its own gas", async () => {
    const r = await preflight(fakeChain({}), { req, payer: PAYER, relayer: PAYER, maxPrice: 50_000n });
    expect(failing(r)).toContain("payer and gas payer are different wallets");
  });

  it("catches a 402 whose EIP-712 domain name does not match the token", async () => {
    const r = await preflight(fakeChain({ name: "Fake Dollar" }), { req, payer: PAYER, relayer: RELAYER, maxPrice: 50_000n });
    expect(failing(r)).toEqual(["EIP-712 domain matches token"]);
  });
});
