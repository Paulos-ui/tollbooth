# Brief: Nomad × Stoa bounty, "Pay a Stoa agent service gaslessly with USDG"

## Confirmed, from the live Stoa API on 2026-12-05
- Catalog (MCP `agent_services` at `https://stoadex.com/mcp`) lists one paid service: *Stoa trade brief (example)*,
  id `ed1bd215`, 0.01 USDG, endpoint `https://stoadex.com/api/v1/services/example/brief?token=<address>`.
- Unpaid call returns HTTP 402, `x402Version: 1`, scheme `exact`, network `eip155:4663`.
- USDG: `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168`, 6 decimals, EIP-712 domain `Global Dollar` / `1` / 4663.
  On-chain `name()` returns "Global Dollar".
- Header: `X-Stoa-Pay: stoa3009:<serviceId>:<id>:<block>:<payer address>`, tied to the 402's nonce.
- Stoa does not submit transactions. The payer's runner or a relayer pays the gas.
- Official RPC `https://rpc.mainnet.chain.robinhood.com/` answers `eth_chainId = 0x1237` (4663).

## From the bounty text the owner provided (I could not fetch the bounty page to confirm it)
- 40 USDG to each of 5 winners, co-sponsored by Stoa and Nomad.
- Required: call a paid service, read the 402, sign a USDG TransferWithAuthorization, have it relayed,
  call again with `X-Stoa-Pay`, receive the result, on Robinhood Chain mainnet after the bounty opened.
- Submit: public GitHub repo with README, the tx hash, a note or recording of the result, no secrets.
- One entry per Nomad account. Validation happens when you submit.

## Assumptions
- Winners may be chosen in order of valid submissions, so submitting early may matter. This is not confirmed.
- The official example scripts (`StoaDex/Stoa` on GitHub) were not reachable. The repo returned 404, so the
  implementation follows the live 402 response instead.
