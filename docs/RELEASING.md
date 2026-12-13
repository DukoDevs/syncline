# Releasing

Packages are published to npm by the [release workflow](../.github/workflows/release.yml) when a `v*` tag is pushed, with [provenance](https://docs.npmjs.com/generating-provenance-statements): npm shows which commit and workflow built each version. Nobody publishes from a laptop.

## One-time setup

1. **The npm scope.** Create the free npm organization `syncline` (npmjs.com → Add organization). If the name is taken, the packages need other names (ENGINEERING.md §17, Q1).
2. **Two-factor authentication** on the npm account, for writes.
3. **A token for the workflow.** On npmjs.com create a granular access token that can publish the `@syncline` packages, with an expiry. In GitHub: Settings → Environments → new environment `npm`, add it as the secret `NPM_TOKEN`, and add yourself as a required reviewer, so every publish waits for your approval.
4. After the first release, you can switch each package to npm's trusted publishing (no token) and delete the secret.

## Each release

```bash
git switch main && git pull
git switch -c chore/release-0.1.0
node scripts/release.mjs 0.1.0        # versions, "private" removed, CHANGELOG.md draft
# edit CHANGELOG.md: what changed for users, and how to migrate
npm run build && npm run api:update && npm run verify
git commit -am "chore: release 0.1.0"  # then a pull request, CI, merge
git switch main && git pull
git tag v0.1.0 && git push origin v0.1.0
```

The workflow checks that the tag matches every package's version, runs `npm run verify` again and publishes `core` first. A version with a suffix (`0.2.0-next.1`) goes to the `next` dist-tag; others to `latest`.

## Rules

- Every package has the same version, and names the others as exact peers. A release always publishes all of them.
- Until 1.0, a minor version may break the API; the changelog says how to migrate. The protocol is frozen at v1.
- A published version is never changed. To fix one, release the next patch. Unpublishing is only for accidents, within npm's 72 hours.
