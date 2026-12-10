# Decisions

1. **CLI, not a web app.** The bounty asks for an agent or script, and a terminal run is the evidence. A web UI
   would add surface area without adding proof.
2. **Separate payer and relayer wallets, enforced.** Stoa never broadcasts. Gasless only means something if the
   wallet that signs is not the wallet that pays gas, so preflight blocks `payer == relayer`.
3. **Validate the 402 before signing.** The 402 is server input that decides where money goes. Every field that
   ends up in the signature is cross-checked against constants and against the rest of the 402.
4. **Simulate before broadcast, and offer `--dry-run`.** Failures should cost nothing, and judges can rehearse the
   whole flow without spending.
5. **Verify from the chain, not from our logs.** `verify` decodes `AuthorizationUsed` and `Transfer` and compares
   the tx sender with the authorizer, so anyone can check any payment.
6. **viem + TypeScript strict, few dependencies.** Runtime dependency: `viem` only. `.env` is loaded by Node's own
   `process.loadEnvFile`.
7. **Catalog through Stoa's public MCP tool**, because it is the documented discovery route and there is no REST catalog.
8. **Default query for the example service is the $STOA token** (`0x13E6…6718`), since the service needs a token address.
