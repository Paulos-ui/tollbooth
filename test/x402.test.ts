import { describe, expect, it } from "vitest";
import { buildPayHeader, parsePaymentRequirement, PaymentRequirementError } from "../src/x402.js";
import { live402, tampered } from "./fixtures.js";

describe("parsePaymentRequirement", () => {
  it("accepts the live Stoa 402", () => {
    const req = parsePaymentRequirement(live402);
    expect(req.value).toBe(10_000n);
    expect(req.payTo).toBe("0x198c5C93259BEacd55862B8bEA0474a78441f995");
    expect(req.domain).toEqual({
      name: "Global Dollar",
      version: "1",
      chainId: 4663,
      verifyingContract: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
    });
    expect(req.headerName).toBe("X-Stoa-Pay");
    expect(req.priceLabel).toBe("0.01 USDG");
  });

  const refusals: [string, (a: Record<string, any>) => void, RegExp][] = [
    ["another chain", (a) => (a.network = "eip155:1"), /network/],
    ["a non-USDG asset", (a) => (a.asset = "0x0000000000000000000000000000000000000001"), /not USDG/],
    ["a domain for another contract", (a) => (a.sign.domain.verifyingContract = "0x0000000000000000000000000000000000000002"), /verifyingContract/],
    ["a domain on another chain", (a) => (a.sign.domain.chainId = 1), /chainId/],
    ["a recipient that differs from payTo", (a) => (a.sign.message.to = "0x0000000000000000000000000000000000000003"), /payTo/],
    ["a signed value above the quoted price", (a) => (a.sign.message.value = "99999999"), /value/],
    ["a mismatched nonce", (a) => (a.sign.message.nonce = "0x" + "11".repeat(32)), /nonce/],
    ["a short nonce", (a) => (a.nonce = "0x1234"), /32 bytes/],
    ["a non-integer price", (a) => (a.maxAmountRequired = "0.01"), /integer/],
    ["a wrong primary type", (a) => (a.sign.primaryType = "Permit"), /primaryType/],
    ["a header without a payer slot", (a) => (a.header["X-Stoa-Pay"] = "stoa3009:x:y:z"), /payer address/],
  ];

  for (const [what, mutate, msg] of refusals) {
    it(`refuses ${what}`, () => {
      expect(() => parsePaymentRequirement(tampered(mutate))).toThrow(PaymentRequirementError);
      expect(() => parsePaymentRequirement(tampered(mutate))).toThrow(msg);
    });
  }

  it("refuses an unknown x402 version", () => {
    expect(() => parsePaymentRequirement({ ...live402, x402Version: 2 })).toThrow(/x402Version/);
  });
});

describe("buildPayHeader", () => {
  it("fills the payer slot with a checksummed address", () => {
    const req = parsePaymentRequirement(live402);
    expect(buildPayHeader(req, "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266")).toBe(
      "stoa3009:ed1bd215:b14b10c7c5af61bc:130670162:0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    );
  });
});
