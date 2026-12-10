# Tollbooth

A small agent that pays for a Stoa agent service on **Robinhood Chain** with **USDG**, without the paying wallet ever holding ETH. Afterwards it proves, from chain data alone, that the payment really was gasless.

```
1/6 call service unpaid           → HTTP 402 (x402)
2/6 read the payment requirement  → validated field by field before anything is signed
3/6 sign TransferWithAuthorization (EIP-3009 / EIP-712), off-chain, payer key only
4/6 relayer submits it            → a different wallet sends the tx and pays the gas
5/6 call again with X-Stoa-Pay
6/6 service result                → written to a receipt with an on-chain gasless proof
```

## Why it exists

"Gasless" in x402 means the payer signs and *someone else* broadcasts. Stoa does not broadcast for you:
its 402 says *"your runner or any relayer pays the gas. Stoa never submits or holds funds."* So a
gasless agent needs two roles, and Tollbooth keeps them apart on purpose:

| Role | Holds | Key used for |
|---|---|---|
| **Payer** | USDG only | one EIP-712 signature per call |
| **Relayer** | a little ETH | sending `transferWithAuthorization` |

Tollbooth refuses to run if both roles are the same wallet, because then the payment would not be gasless.

## What it does beyond the basic flow

- **Treats the 402 as untrusted input.** The asset must be USDG at `0x5fc5…d168`, the network `eip155:4663`,
  the EIP-712 domain must point at that same contract on chain 4663, and the signed `to`/`value`/`nonce`
  must equal `payTo`/`maxAmountRequired`/`nonce`. A response that fails any of these is rejected before signing.
- **Preflight checks on-chain, read-only:** price under your cap, token `name()` equals the 402's domain name,
  payer has enough USDG, nonce not already used (`authorizationState`), relayer has ETH.
- **Simulates before sending.** A bad signature or spent nonce fails in `eth_call`, not as a reverted tx that costs gas.
  `--dry-run` stops there: you can rehearse the entire payment without broadcasting anything.
- **Waits for the seller to see the payment.** "not paid yet" right after the receipt is retried with backoff.
- **Keeps evidence even when things go wrong.** If the paid call fails after the USDG has moved, the receipt
  still records the tx hash and the error.
- **`verify <txHash>`** proves a payment was gasless from chain data only: it decodes USDG's
  `AuthorizationUsed` and `Transfer` events, compares the tx sender with the authorizer, and compares the
  payer's ETH balance in the block before and the block of the payment. It works on anyone's payment, not just Tollbooth's.
  For example, `verify 0x5c329bb6cfdfb771abe46a495e5425b0b7e4e543d018944fd09c7a2b3b60b66e` checks a payment
  to the same Stoa service made by someone else.

## Requirements

- Node.js 20.12 or newer (uses `process.loadEnvFile`)
- A payer wallet with ≥ 0.02 USDG on Robinhood Chain, and no ETH needed
- A relayer wallet with a small amount of ETH on Robinhood Chain. One relayed payment costs about
  0.0000017 ETH of gas (measured on mainnet), so 0.0001 ETH covers dozens of calls.

## Setup

```bash
npm install
npm run tollbooth -- init      # writes .env with two fresh keys, prints only the addresses
```

`npm install` also compiles the CLI to `dist/`, and `npm run tollbooth` runs that plain JavaScript.
Install and run in the same environment. A `node_modules` folder installed on Windows does not work from WSL
for the dev tools (TypeScript 7 and tsx ship native binaries for each platform). `npm run tollbooth` itself only needs `viem`.

Or copy `.env.example` to `.env` and fill in your own keys. Fund the two printed addresses, then:

```bash
npm run tollbooth -- wallets   # balances of payer and relayer
npm run tollbooth -- services  # live Stoa catalog (via Stoa's public MCP tool agent_services)
npm run tollbooth -- pay --dry-run   # everything except broadcasting
npm run tollbooth -- pay             # real payment, real result
npm run tollbooth -- verify 0x<txHash>
npm run tollbooth -- sign-message "<text>"   # prove you own the agent wallet (e.g. for Nomad)
```

### Pay options

| Flag | Meaning |
|---|---|
| `--service <id>` | Stoa service id (default: first listed) |
| `--url <https url>` | call an endpoint directly |
| `--query k=v` | query parameter, repeatable. The example brief service defaults to `token=` the $STOA token |
| `--max-price <usdg>` | hard cap per call (default `MAX_PRICE_USDG`, else 0.05) |
| `--dry-run` | sign and simulate only |

### Environment variables

| Name | Required | Notes |
|---|---|---|
| `PAYER_PRIVATE_KEY` | yes | holds USDG only |
| `RELAYER_PRIVATE_KEY` | yes | holds ETH for gas; must differ from the payer |
| `RPC_URL` | no | default `https://rpc.mainnet.chain.robinhood.com/` |
| `MAX_PRICE_USDG` | no | default `0.05` |
| `EXPLORER_URL` | no | base URL for tx links in receipts |

## Output

Each paid call writes `receipts/<time>-<tx>.json` and `.md`: service, price, payer, relayer, gas paid, tx hash,
block, the `X-Stoa-Pay` header sent, the gasless proof, the response's SHA-256 and the response itself.
Receipts contain public on-chain data only, never keys.

## Testing

```bash
npm test          # unit tests (no network, no keys)
npm run typecheck
npm run build
```

The tests use a real 402 body captured from Stoa and cover: rejection of tampered 402s (wrong chain, wrong asset,
redirected recipient, inflated value, mismatched nonce…), signature recovery over the exact EIP-712 message,
v/r/s splitting, expiry window, preflight decisions, event decoding, and the retry behaviour of the paid call.

## Proof of a real payment

Real mainnet run on 2026-12-10, paying the *Stoa trade brief (example)* service 0.01 USDG:

| | |
|---|---|
| Transaction | `0x0279de431ef316ed90f4c3cb0d1abcb3b2247e05d15da0258c46cb928138fbcc` |
| Block | 134750494 (Robinhood Chain, 4663) |
| Payer (signed, held no ETH) | `0xA3E8B7B4d7c3c3A406101e770611f9aFb3f550Bc`, ETH before / after: 0 / 0 |
| Gas paid by relayer | `0x29f6ADa6bA658F14f5629c0300098A099BF5A65F`, 0.0000022 ETH |
| Seller | `0x198c5C93259BEacd55862B8bEA0474a78441f995` |
| Service response | HTTP 200: STOA safety verdict `ok` plus market context |
| Full receipt | [`receipts/2026-12-10T13-49-24-127Z-0279de43.md`](receipts/2026-12-10T13-49-24-127Z-0279de43.md) |

Check it yourself without trusting this repo's logs:

```bash
npm run tollbooth -- verify 0x0279de431ef316ed90f4c3cb0d1abcb3b2247e05d15da0258c46cb928138fbcc
# GASLESS: verified. The payer signed; someone else paid the gas.
```

## Limitations

- Handles the x402 `exact` scheme for USDG on Robinhood Chain only. That is all Stoa currently offers.
- The relayer is a local wallet you fund. There is no hosted relayer service.
- The payer ETH before/after comparison needs an RPC that serves recent historical state. If it does not,
  `verify` says so and relies on the sender ≠ authorizer check.
- Services are listed by their sellers; Stoa does not run or check them. Start with small calls.

## Project layout

```
src/x402.ts           parse + validate the 402, build the X-Stoa-Pay header
src/authorization.ts  EIP-712 TransferWithAuthorization signing
src/preflight.ts      read-only on-chain safety checks
src/relay.ts          simulate + submit from the relayer wallet
src/stoa.ts           catalog lookup, unpaid call, paid call with retry
src/verify.ts         independent gasless proof from a tx hash
src/receipt.ts        JSON + Markdown evidence
src/pay.ts            the six-step flow
src/cli.ts            commands
```

## License

MIT
