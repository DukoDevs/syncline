# Security policy

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | Yes |

Before 1.0 only the latest minor version receives fixes.

## Reporting a vulnerability

**Please do not open a public issue.** Report it privately through GitHub: on the repository's **Security** tab choose **Report a vulnerability** ([direct link](https://github.com/DukoDevs/syncline/security/advisories/new)). Only the maintainers can see it.

Please include the affected package and version, what an attacker could do, and the steps or code to reproduce it.

What happens next:

- We acknowledge the report within 3 working days.
- We confirm the problem, or explain why we think it is not one, within 10 working days.
- We fix confirmed problems as fast as their severity calls for, publish a patched release, and then publish a GitHub security advisory crediting you, unless you prefer not to be named.

## What counts

In scope: the published `@dukodevs/syncline*` packages, the sync protocol (`spec/PROTOCOL.md`), and the release process (for example, a way to publish a package that did not come from this repository).

Out of scope: the example apps and the example server, which use demonstration authentication on purpose; problems that need a compromised device or browser; and missing hardening that the docs already list as the application's job.

## Things to know when you deploy Syncline

These are documented behaviours, not vulnerabilities, but they matter:

- **The server's default is open.** Without `partitions` or `authorize`, every authenticated user can read and write every record. Configure access before production. See the [backend guide](docs/guides/backend.md).
- **Local data is not encrypted** by Syncline. It is stored in the app's private SQLite database or the browser's IndexedDB. Apps with sensitive data should rely on device encryption or wrap the storage adapter.
- **Authentication is your server's job.** The server must authenticate every request before it calls Syncline.

## Supply chain

Every package has zero runtime dependencies and is published only from GitHub Actions on a version tag, after a maintainer approves, with [npm provenance](https://docs.npmjs.com/generating-provenance-statements). You can check a package's origin with `npm audit signatures`.
