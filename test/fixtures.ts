/** A real HTTP 402 body captured from https://stoadex.com/api/v1/services/example/brief on 2026-12-05. */
export const live402 = {
  x402Version: 1,
  error: "payment required",
  accepts: [
    {
      x402Version: 1,
      scheme: "exact",
      network: "eip155:4663",
      asset: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
      payTo: "0x198c5C93259BEacd55862B8bEA0474a78441f995",
      maxAmountRequired: "10000",
      resource: "https://stoadex.com/api/v1/services/example/brief",
      maxTimeoutSeconds: 3600,
      extra: { name: "Global Dollar", version: "1" },
      nonce: "0xc8ea29fb685f208f4ad69b2983c13e370fb208347dd20ccbc5d5c2e29c6779af",
      sign: {
        domain: {
          name: "Global Dollar",
          version: "1",
          chainId: 4663,
          verifyingContract: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
        },
        primaryType: "TransferWithAuthorization",
        message: {
          from: "<payer>",
          to: "0x198c5C93259BEacd55862B8bEA0474a78441f995",
          value: "10000",
          validAfter: "0",
          validBefore: "<unix time, at most 1 hour ahead>",
          nonce: "0xc8ea29fb685f208f4ad69b2983c13e370fb208347dd20ccbc5d5c2e29c6779af",
        },
      },
      submit:
        "Submit USDG.transferWithAuthorization(from, to, value, validAfter, validBefore, nonce, v, r, s) on Robinhood Chain (your runner or any relayer pays the gas). Stoa never submits or holds funds.",
      header: { "X-Stoa-Pay": "stoa3009:ed1bd215:b14b10c7c5af61bc:130670162:<payer address>" },
    },
  ],
  price: "0.01 USDG",
  buy: "https://stoadex.com/api/v1/services/ed1bd215/call",
  header: "X-Stoa-Pay",
};

/** Deep copy of the live 402 with one `accepts[0]` mutation applied. */
export function tampered(mutate: (a: Record<string, any>) => void) {
  const body = structuredClone(live402) as typeof live402 & { accepts: Record<string, any>[] };
  mutate(body.accepts[0]!);
  return body;
}

/** Well-known Hardhat test key #0. Never holds real funds. */
export const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
