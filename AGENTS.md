# Agent Instructions

- Keep this package standalone; do not import application code from `jsmono` or `jeemes`.
- Use `pnpm` only.
- Keep the public package name `@jeemce/typeorm-mariadb` and the existing public API.
- MySQL E2E tests use a real MariaDB database and read `DB_*` environment variables.
- Run `pnpm run build` before publishing package changes.
