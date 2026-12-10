# Release checklist

- [x] `npm test` (31 passed), `npm run typecheck` and `npm run build` pass
- [x] `npm run tollbooth -- pay --dry-run` passes against mainnet
- [x] Real payment made: tx `0x0279de43…38fbcc`, and the receipt shows `Gasless: yes`
- [x] `npm run tollbooth -- verify <txHash>` prints GASLESS: verified
- [x] README "Proof of a real payment" filled in with the tx hash and receipt path
- [x] Receipt `.md` committed under `receipts/`, containing public data only
- [x] No secrets: `.env` is git-ignored, and the actual keys grep-checked against every committable file
- [ ] Screen recording or terminal capture of the run
- [ ] Repo pushed public under github.com/paulos-ui (owner approves before pushing)
- [ ] Submitted on Nomad with repo URL, tx hash and result note
