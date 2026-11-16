# @jeemce/typeorm-mariadb

TypeORM 1.x driver untuk **official MariaDB connector** ([mariadb-corporation/mariadb-connector-nodejs](https://github.com/mariadb-corporation/mariadb-connector-nodejs), package npm [`mariadb`](https://www.npmjs.com/package/mariadb)).

## Kenapa Package Ini Ada

TypeORM belum memiliki driver MariaDB-native. Dengan `type: 'mariadb'`, TypeORM memakai `MysqlDriver` yang menggunakan API mysql2:

| Yang TypeORM (`MysqlDriver`) gunakan | Yang connector `mariadb` provide |
| --- | --- |
| `pool.getConnection((err, conn) => …)` — callback | `pool.getConnection()` — Promise |
| `conn.promise().query(sql, params)` → `[rows]` | `conn.query(sql, params)` — Promise, tanpa `.promise()` |
| `pool.end((err) => …)` — callback | `pool.end()` — Promise |
| opsi pool mysql2 | opsi pool `mariadb` |

Memberikan connector `mariadb` langsung sebagai `options.driver` kepada TypeORM dapat membuat `DataSource.initialize()` hang.

Package ini menyediakan driver TypeORM dan query runner di atas official connector tanpa mengubah behavior TypeORM lainnya.

## Install

`mariadb` (`^3.0.0`) dan `typeorm` (`^1.1.2`) adalah peer dependency; `tsx` (`^4.0.0`) adalah peer loader. Package membutuhkan Node.js `>=24.11.0`. Node.js tidak menjalankan file `.ts` di bawah `node_modules`, jadi gunakan `tsx` sebagai loader:

```sh
pnpm add @jeemce/typeorm-mariadb mariadb typeorm
pnpm add --save-dev tsx
```

Jalankan aplikasi melalui loader:

```sh
tsx app.ts
# atau
node --import=tsx app.js
```

Gunakan rilis patched terbaru `mariadb` (3.5.5+ saat paket ini dibuat). Peer range `^3.0.0` menyatakan kompatibilitas API, bukan security floor; rilis lama dalam range tersebut memiliki advisory keamanan.

## Public API

API tetap menggunakan nama yang sama dengan implementasi awal:

```ts
export { MariaDbConnectorDriver } from '@jeemce/typeorm-mariadb';
export { MariaDbConnectorQueryRunner } from '@jeemce/typeorm-mariadb';
export {
	MariaDbConnectorDataSource,
	buildMariaDbDataSource,
	createMariaDbDataSource,
} from '@jeemce/typeorm-mariadb';
export { normalizeResult, normalizeValue } from '@jeemce/typeorm-mariadb';
```

Import module individual secara langsung:

- `@jeemce/typeorm-mariadb/MariaDbConnectorDriver.ts`
- `@jeemce/typeorm-mariadb/MariaDbConnectorQueryRunner.ts`
- `@jeemce/typeorm-mariadb/MariaDbConnectorDataSource.ts`

Consumer TypeScript perlu mengizinkan import berekstensi `.ts`:

```json
{
	"compilerOptions": {
		"allowImportingTsExtensions": true,
		"rewriteRelativeImportExtensions": true
	}
}
```

## Pemakaian

### Pool Sendiri

```ts
import { createMariaDbDataSource } from '@jeemce/typeorm-mariadb';

const dataSource = await createMariaDbDataSource({
	host: process.env.DB_HOST,
	port: Number(process.env.DB_PORT),
	username: process.env.DB_USERNAME,
	password: process.env.DB_PASSWORD,
	database: process.env.DB_NAME,
	entities: [FileEntity],
	synchronize: false,
});
```

### Reuse Pool Milik Caller

Raw query dan TypeORM dapat memakai pool yang sama:

```ts
import { getPool } from './db.js';
import { buildMariaDbDataSource } from '@jeemce/typeorm-mariadb';

const dataSource = buildMariaDbDataSource({
	pool: getPool(),
	entities: [FileEntity],
});
await dataSource.initialize();
```

Pool yang diberikan caller tidak pernah ditutup oleh driver. `dataSource.destroy()` hanya melepas driver dan pool tersebut tetap dapat digunakan.

### Opsi Pool

Semua opsi native connector diteruskan melalui `extra` atau `poolOptions`:

```ts
buildMariaDbDataSource({
	...credentials,
	extra: {
		connectTimeout: 5000,
		connectionLimit: 10,
	},
});
```

Opsi mysql2-specific milik TypeORM (`supportBigNumbers`, `bigNumberStrings`, `dateStrings`, `stringifyObjects`) diabaikan. Driver menggunakan opsi native connector:

- `bigIntAsNumber: false`
- `decimalAsNumber: false`
- `checkNumberRange: false`

## Arsitektur

| File | Isi |
| --- | --- |
| `MariaDbConnectorDriver.ts` | `MariaDbConnectorDriver extends MysqlDriver` — pool, connection, version, dan capability MariaDB. |
| `MariaDbConnectorQueryRunner.ts` | `MariaDbConnectorQueryRunner extends MysqlQueryRunner` — query dan streaming di atas official connector. |
| `MariaDbConnectorDataSource.ts` | `MariaDbConnectorDataSource extends DataSource` — memasang driver MariaDB. |
| `normalize.ts` | Normalisasi hasil query. |

`MariaDbConnectorDataSource` menukar driver setelah constructor `DataSource` selesai. TypeORM membaca `this.driver` secara lazy, sehingga `EntityManager`, `Repository`, dan `QueryBuilder` memakai driver MariaDB.

Capability MariaDB mengikuti versi server:

- delete `RETURNING`: MariaDB >= 10.0.5
- insert `RETURNING`: MariaDB >= 10.5.0
- CTE: MariaDB >= 10.2.0
- UUID column type: MariaDB >= 10.7.0

## Kontrak Data

Raw result dari driver dinormalisasi:

- `BIGINT` → **string** agar JSON-safe dan lossless.
- `DECIMAL` → **string**.
- OkPacket `insertId` → **number**, karena TypeORM menghitung `insertId + entityIndex` untuk generated column.
- `Date` dan `Buffer` tidak diubah.

Streaming memakai `queryStream()` connector dan melewati `Transform` normalisasi yang sama. Error stream diteruskan secara eksplisit karena `pipe()` tidak mem-forward error secara otomatis.

Entity tetap menentukan tipe final kolomnya. Contohnya, generated bigint primary key dibaca sebagai string, sedangkan non-generated bigint dapat memakai `ValueTransformer` untuk mengubahnya menjadi number.

## Development

```sh
pnpm install
cp .env.example .env
pnpm test
```

`pnpm test` menjalankan MySQL E2E test terhadap MariaDB nyata dan membaca environment:

- `DB_HOST`
- `DB_PORT`
- `DB_USERNAME` atau `DB_USER`
- `DB_PASSWORD` atau `DB_PASS`
- `DB_NAME` atau `DB_DATABASE`

Test membuat tabel dengan nama unik dan membersihkannya setelah selesai. Cakupannya meliputi driver installation, normalization, repository CRUD, pagination, QueryBuilder, transaction commit/rollback, streaming, duplicate-key error mapping, raw query, caller-owned pool, owned pool, dan lifecycle cleanup. Test dapat dijalankan per bagian dengan `pnpm test:types` dan `pnpm test:e2e`.

## Source dan Publish

Source TypeScript berada di root package dan dipublikasikan langsung. Tidak ada build output atau direktori `dist/`; consumer menjalankan source melalui loader `tsx`.

Package tidak memakai export map. Field `main` dan `types` menunjuk ke `index.ts`, sedangkan module individual dapat diimpor langsung dari file `.ts` di root package. Jalankan `pnpm pack` atau publish workflow untuk menghasilkan package tarball yang siap dipakai consumer Node.js dan TypeScript.

Package memakai branch `trunk` dan tidak memiliki Git remote. Karena pnpm membutuhkan remote untuk provenance dan branch check, release lokal dilakukan dengan:

```sh
pnpm run publish:package
```

Script tersebut memakai `pnpm publish --no-git-checks`; tambahkan registry authentication sebelum eksekusi. Package ini menggunakan MIT License.

## Batasan

- Replikasi belum didukung; `obtainSlaveConnection()` memakai pool yang sama dengan master.
- `synchronize` tetap discouraged ketika schema dikelola oleh migration tool.
- `INSERT ... RETURNING` membutuhkan MariaDB >= 10.5.
