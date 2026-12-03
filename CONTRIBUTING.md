# Contributing to Echo

Thanks for helping improve Echo by Endless Social.

## Before starting

- Search existing issues and pull requests first.
- Open an issue before substantial code changes so the approach and licensing can be discussed.
- Keep changes focused and explain the user-facing problem they solve.
- Never include production secrets, private keys, user data or copied community content.

## License notice

This repository is currently source-available under the terms in [LICENSE](LICENSE), not under an OSI-approved open-source license. The license restricts redistribution and publication of derivative versions. Obtain written maintainer permission before publishing a fork or submitting a substantial code contribution.

Documentation corrections and issue reports are welcome. Opening an issue does not grant permission beyond the repository license.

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

When a contribution has been approved:

- describe the problem and the chosen solution;
- list the checks you ran;
- include screenshots for visible interface changes;
- update documentation when behavior or configuration changes;
- keep unrelated formatting and refactors out of the same pull request.

Security vulnerabilities must follow [SECURITY.md](SECURITY.md) instead of the public issue process.
