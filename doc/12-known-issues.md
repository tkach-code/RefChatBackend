# 12. Known issues, gotchas and tech debt

[← Extending](11-extending.md) · [Index](README.md)

These were found by reading the code while writing this documentation. Only open issues are listed: fixed ones are removed (see the git history of this file for what was fixed on 2026-12-20). Severity is a rough guide to priority:

- 🔴 likely bug, or a security or privacy problem
- 🟠 incorrect behaviour in edge cases, or data drift
- 🟡 code smell or developer-experience trap

Links point to the line on GitHub (`#Lnn`).

## Security and privacy

None open.

## Correctness

None open.

## Operations and developer experience

| Sev | Issue | Where |
|---|---|---|
| 🟠 | **No production deployment.** The AWS/Terraform setup was removed on 2026-12-20, and how to deploy is still to be decided. It will need MongoDB, Redis, an SMTP server and Openinary (`OPENINARY_URL`, `OPENINARY_PUBLIC_URL`, `OPENINARY_API_KEY`). Media uploaded to Cloudinary before the switch to Openinary was not migrated. Jobs left under the old Bull `bull:*` keys must be drained before the first BullMQ deploy (see [05-queues-and-workers.md](05-queues-and-workers.md)). | [10-configuration-and-deployment.md](10-configuration-and-deployment.md#103-deployment) |

## Planned work

| Task | Notes |
|---|---|
| Drop the TypeScript 6 compatibility package | `tsc` (build and `typecheck`) is TypeScript 7.1 via the `@typescript/native` alias. The `typescript` dependency is still `@typescript/typescript6` only for typescript-eslint, which uses the classic compiler API and supports TypeScript `<6.1` (8.76, checked 2026-12-20; its tsgo backend is experimental). Once it supports TypeScript 7, make `typescript` plain `typescript@7` and drop the alias. Dev (tsx) and tests (@swc/jest) don't use it. |
| Kong gateway in front of the API | Not started. |

Note: `overrides` in `package.json` forces `glob` to `^15.0.9` and `minimatch` to `^11.0.19`, the current releases, past the moderate advisories `npm audit` reported (glob ≤14.0.5, minimatch 7.0.0–11.0.7), until the packages below release fixes. Their old versions came from Jest 30.5 (`@jest/reporters`, `jest-config`, `jest-runtime`, and `test-exclude` through `babel-plugin-istanbul`) and bunyan's optional `mv` (`rimraf@2` → `glob@6`). Each of those calls only `glob()`, `glob.sync()` or `minimatch(path, pattern, options)`, which the new majors keep; `mv` always passes `disableGlob`, so rimraf only loads glob. When a Jest release depends on glob 15 itself, check `npm ls glob minimatch` and drop the overrides that are no longer needed.

Note: npm 12 blocks install scripts by default. `allowScripts` in `package.json` allows `canvas` (prebuilt binary for the seeder) and denies the optional native add-ons `@parcel/watcher`, `msgpackr-extract` and `dtrace-provider`, which all have JS fallbacks.
