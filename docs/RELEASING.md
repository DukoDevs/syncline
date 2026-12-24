# Releasing

Packages are published to npm by the [release workflow](../.github/workflows/release.yml) when a `v*` tag is pushed, with [provenance](https://docs.npmjs.com/generating-provenance-statements): npm shows which commit and workflow built each version. Nobody publishes from a laptop.

## One-time setup

1. **The npm scope.** The packages are published under the npm organization `dukodevs` ([ADR 0025](adr/0025-package-names-under-dukodevs.md)).
2. **Two-factor authentication** on the npm account, for writes.
3. **Trusted publishing, no token.** Each package's *Settings* page on npmjs.com has a trusted publisher: GitHub Actions, organization `DukoDevs`, repository `syncline`, workflow `release.yml`, environment `npm`, with *Allow npm publish* ticked. npm then accepts a publish only from that workflow, in that environment, and there is no token to leak or renew.
4. **An approval for every publish.** In GitHub, the `npm` environment of `DukoDevs/syncline` names a required reviewer and accepts only `v*` tags, so every publish waits for a maintainer.

**A package published for the first time** (for example `@dukodevs/syncline-react`) cannot have a trusted publisher yet, because npm only offers it for packages that exist. [`scripts/publish.mjs`](../scripts/publish.mjs), which the workflow runs, gives that package, and only that one, the environment secret `NPM_TOKEN`; the others still publish with OIDC. Without the secret it stops before publishing anything. `node scripts/publish.mjs --dry-run` shows which packages need it. So:

1. On npmjs.com, create a granular access token: *Read and write* on the `@dukodevs` scope (it cannot name a package that does not exist yet), expiring in 1 day.
2. Store it in the `npm` environment, not as a repository secret: `! pbpaste | gh secret set NPM_TOKEN --env npm --repo DukoDevs/syncline`.
3. Release as below.
4. Add the trusted publisher to each new package (step 3 above), then remove the secret (`gh secret delete NPM_TOKEN --env npm --repo DukoDevs/syncline`) and revoke the token on npmjs.com.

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

The workflow checks that the tag matches every package's version, runs `npm run verify` again and publishes every package that is not private, `core` first. A version with a suffix (`0.2.0-next.1`) goes to the `next` dist-tag; others to `latest`.

**After it is on npm**, move the [starter](../starter/README.md) to the new version. It installs from npm, so it cannot move before the release is published:

```bash
git switch -c chore/starter-0.1.0
node scripts/bump-starter.mjs 0.1.0
npm run test:examples -- starter       # installs from npm, then the self-test against the starter server
git commit -am "chore(starter): use 0.1.0"   # then a pull request
```

Then add a GitHub Release for the tag, with the changelog section as its notes.

## Rules

- Every package has the same version, and names the others as exact peers. A release always publishes all of them.
- Until 1.0, a minor version may break the API; the changelog says how to migrate. The protocol is frozen at v1.
- A published version is never changed. To fix one, release the next patch. Unpublishing is only for accidents, within npm's 72 hours.
