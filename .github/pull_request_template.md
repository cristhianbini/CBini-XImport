## What and why
<!-- Problem, approach, linked issue (#…). -->

## Risk
<!-- Security, data, compatibility. Touches safe/, sandbox/, auth, deploy/ or .github/? Then founder approval is required. -->

## Verification
- [ ] `npm run typecheck`
- [ ] `XIMPORT_LOG=silent npm test`
- [ ] `npm run test:ui`
- [ ] panel build to a temporary directory
- [ ] `node scripts/secrets-audit.ts`
- [ ] regression/adversarial test added (bug fix or security rule)
- [ ] docs updated (`CHANGELOG.md`, `docs/status.md`, `docs/decisions.md` if a decision was made)

**Not tested / only simulated:** <!-- be explicit -->

## Provenance
- [ ] commits signed off (`git commit -s`)
- [ ] AI assistance declared with `Assisted-by:` (if any)
- [ ] no new dependency (or approved beforehand)
