# Agent Instructions

- Keep this package standalone; do not import application code from `jsmono` or `jeemes`.
- Use `pnpm` only.
- Keep the public package name `@jeemce/typeorm-mariadb` and the existing public API.
- MySQL E2E tests use a real MariaDB database and read `DB_*` environment variables.
- Keep public TypeScript declaration tests and MySQL E2E tests passing.
- The package requires the TypeORM 1.1.2+ API and Node.js `>=24.11.0`.
- Publish TypeScript source directly; there is no build output or `dist/` directory. Consumer runtime requires a TypeScript-aware loader such as `tsx`. Run `pnpm run typecheck` before publishing package changes.
- Keep the MIT license included in the published artifact.
