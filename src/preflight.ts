import { formatEther, formatUnits, type Address, type PublicClient } from "viem";
import { USDG_DECIMALS, usdgAbi } from "./chain.js";
import type { PaymentRequirement } from "./x402.js";

export interface PreflightInput {
  req: PaymentRequirement;
  payer: Address;
  relayer: Address;
  maxPrice: bigint;
}

export interface PreflightReport {
  ok: boolean;
  checks: { name: string; ok: boolean; detail: string }[];
  payerUsdg: bigint;
  payerEth: bigint;
  relayerEth: bigint;
}

/**
 * Read-only checks before anything is signed. Each one prevents a specific way of losing money
 * or burning gas: overpaying, paying from an empty wallet, replaying a used nonce, signing with
 * the gas payer's own key (which would make the payment not gasless), or a relayer that cannot pay.
 */
export async function preflight(client: PublicClient, input: PreflightInput): Promise<PreflightReport> {
  const { req, payer, relayer, maxPrice } = input;
  const [onchainName, payerUsdg, payerEth, relayerEth, nonceUsed] = await Promise.all([
    client.readContract({ address: req.asset, abi: usdgAbi, functionName: "name" }),
    client.readContract({ address: req.asset, abi: usdgAbi, functionName: "balanceOf", args: [payer] }),
    client.getBalance({ address: payer }),
    client.getBalance({ address: relayer }),
    client.readContract({ address: req.asset, abi: usdgAbi, functionName: "authorizationState", args: [payer, req.nonce] }),
  ]);

  const usdg = (x: bigint) => `${formatUnits(x, USDG_DECIMALS)} USDG`;
  const checks = [
    {
      name: "price within cap",
      ok: req.value <= maxPrice,
      detail: `${usdg(req.value)} asked, cap ${usdg(maxPrice)}`,
    },
    {
      name: "EIP-712 domain matches token",
      ok: onchainName === req.domain.name,
      detail: `token name() = "${onchainName}", 402 domain = "${req.domain.name}"`,
    },
    {
      name: "payer can afford it",
      ok: payerUsdg >= req.value,
      detail: `payer holds ${usdg(payerUsdg)}`,
    },
    {
      name: "nonce unused",
      ok: !nonceUsed,
      detail: nonceUsed ? "authorization nonce already consumed on-chain" : "authorizationState = false",
    },
    {
      name: "payer and gas payer are different wallets",
      ok: payer.toLowerCase() !== relayer.toLowerCase(),
      detail: `payer ${payer}, relayer ${relayer}`,
    },
    {
      name: "relayer has gas",
      ok: relayerEth > 0n,
      detail: `relayer holds ${formatEther(relayerEth)} ETH`,
    },
  ];

  return { ok: checks.every((c) => c.ok), checks, payerUsdg, payerEth, relayerEth };
}
