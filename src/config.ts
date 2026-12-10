import { existsSync } from "node:fs";
import { parseUnits, type Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { DEFAULT_RPC_URL, USDG_DECIMALS } from "./chain.js";

export interface Config {
  rpcUrl: string;
  maxPrice: bigint;
  payer?: PrivateKeyAccount;
  relayer?: PrivateKeyAccount;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

/** Load `.env` from the working directory if present. Real environment variables win. */
export function loadDotEnv(path = ".env") {
  if (existsSync(path)) process.loadEnvFile(path);
}

function readKey(name: string, env: NodeJS.ProcessEnv): PrivateKeyAccount | undefined {
  const raw = env[name]?.trim();
  if (!raw) return undefined;
  const hex = (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) throw new ConfigError(`${name} is not a 32-byte hex private key`);
  return privateKeyToAccount(hex);
}

export function parseUsdg(amount: string, what: string): bigint {
  if (!/^\d+(\.\d{1,6})?$/.test(amount)) throw new ConfigError(`${what} must be a USDG amount like 0.05, got "${amount}"`);
  return parseUnits(amount, USDG_DECIMALS);
}

export function readConfig(env: NodeJS.ProcessEnv = process.env, maxPriceOverride?: string): Config {
  const rpcUrl = env.RPC_URL?.trim() || DEFAULT_RPC_URL;
  if (!/^https:\/\//.test(rpcUrl)) throw new ConfigError("RPC_URL must be an https:// URL");
  return {
    rpcUrl,
    maxPrice: parseUsdg(maxPriceOverride ?? env.MAX_PRICE_USDG?.trim() ?? "0.05", "MAX_PRICE_USDG"),
    payer: readKey("PAYER_PRIVATE_KEY", env),
    relayer: readKey("RELAYER_PRIVATE_KEY", env),
  };
}

export function requireAccounts(cfg: Config): { payer: PrivateKeyAccount; relayer: PrivateKeyAccount } {
  if (!cfg.payer || !cfg.relayer) {
    throw new ConfigError("PAYER_PRIVATE_KEY and RELAYER_PRIVATE_KEY must be set (run `npm run tollbooth -- init` to create them)");
  }
  return { payer: cfg.payer, relayer: cfg.relayer };
}
