# Contributing to Echo

Thanks for helping improve Echo by Endless Social.

## Before starting

- Search existing issues and pull requests first.
- Open an issue before substantial code changes so the approach and licensing can be discussed.
- Keep changes focused and explain the user-facing problem they solve.
- Never include production secrets, private keys, user data or copied community content.

## License and contributions

Echo is open-source under the [GNU Affero General Public License v3.0](LICENSE). Forks and derivative works are permitted under that license.

By submitting a contribution, you agree to license it under AGPL-3.0 and certify that you wrote it or otherwise have the right to submit it under those terms. Copyright remains with its respective contributors.

The software license does not grant rights to use Echo or Endless Social branding for an unofficial product or service. Read [TRADEMARKS.md](TRADEMARKS.md) before publishing a branded fork.

## Development checks

Use Node.js 20 or newer, then run:

```bash
npm install
npm test
npm run typecheck
npm run lint
npm run build
```

Some platform-specific desktop and Android checks require their native toolchains.

## Pull requests

For a pull request:

- describe the problem and the chosen solution;
- list the checks you ran;
- include screenshots for visible interface changes;
- update documentation when behavior or configuration changes;
- keep unrelated formatting and refactors out of the same pull request.

Security vulnerabilities must follow [SECURITY.md](SECURITY.md) instead of the public issue process.
