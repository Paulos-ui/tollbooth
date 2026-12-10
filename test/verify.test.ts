import { encodeAbiParameters, encodeEventTopics, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { USDG_ADDRESS, usdgAbi } from "../src/chain.js";
import { extractUsdgEvents } from "../src/verify.js";

const payer = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const seller = "0x198c5C93259BEacd55862B8bEA0474a78441f995";
const nonce = ("0x" + "ab".repeat(32)) as Hex;

const transferLog = {
  address: USDG_ADDRESS,
  topics: encodeEventTopics({ abi: usdgAbi, eventName: "Transfer", args: { from: payer, to: seller } }) as Hex[],
  data: encodeAbiParameters([{ type: "uint256" }], [10_000n]),
};
const authLog = {
  address: USDG_ADDRESS,
  topics: encodeEventTopics({ abi: usdgAbi, eventName: "AuthorizationUsed", args: { authorizer: payer, nonce } }) as Hex[],
  data: "0x" as Hex,
};

describe("extractUsdgEvents", () => {
  it("decodes the EIP-3009 authorization and the transfer it caused", () => {
    const { auths, transfers } = extractUsdgEvents([authLog, transferLog]);
    expect(auths).toEqual([{ authorizer: payer, nonce }]);
    expect(transfers).toEqual([{ from: payer, to: seller, value: 10_000n }]);
  });

  it("ignores look-alike events from other contracts", () => {
    const fake = { ...transferLog, address: "0x0000000000000000000000000000000000000bad" as const };
    expect(extractUsdgEvents([fake]).transfers).toEqual([]);
  });
});
