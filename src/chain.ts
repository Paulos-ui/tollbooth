import { defineChain, getAddress, parseAbi } from "viem";

export const ROBINHOOD_CHAIN_ID = 4663;

/** USDG (Global Dollar, Paxos) on Robinhood Chain. Confirmed via eth_call name() = "Global Dollar". */
export const USDG_ADDRESS = getAddress("0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168");
export const USDG_DECIMALS = 6;

export const DEFAULT_RPC_URL = "https://rpc.mainnet.chain.robinhood.com/";

/** Public RPCs that answered eth_chainId = 4663 on 2026-12-05. Used after RPC_URL if it times out. */
export const FALLBACK_RPC_URLS = ["https://robinhood-rpc.publicnode.com", "https://4663.rpc.thirdweb.com"];

export function robinhoodChain(rpcUrl: string) {
  return defineChain({
    id: ROBINHOOD_CHAIN_ID,
    name: "Robinhood Chain",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

/** The subset of the USDG (EIP-3009) interface Tollbooth touches. */
export const usdgAbi = parseAbi([
  "function name() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)",
]);
