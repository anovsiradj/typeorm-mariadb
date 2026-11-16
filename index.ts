/**
 * typeorm-mariadb — TypeORM 1.x driver for the official MariaDB connector
 * (mariadb-corporation/mariadb-connector-nodejs).
 *
 * Problem: TypeORM ships no MariaDB-native driver. With `type: 'mariadb'` it
 * resolves to `MysqlDriver`, which is hard-wired to mysql2:
 *   - callback-style pool (`pool.getConnection((err, conn) => …)`)
 *   - the mysql2-only `connection.promise().query(…)` accessor
 *   - mysql2 pool options
 * The official `mariadb` connector is promise-first and has none of those
 * shapes, so handing it to TypeORM directly hangs `DataSource.initialize()`.
 *
 * This package provides a real TypeORM driver + query runner on top of the
 * official connector, and a DataSource that installs it.
 *
 * Usage:
 *
 * ```ts
 * import { createMariaDbDataSource } from '@jeemce/typeorm-mariadb';
 *
 * const ds = await createMariaDbDataSource({
 *   host: process.env.DB_HOST,
 *   port: Number(process.env.DB_PORT),
 *   username: process.env.DB_USERNAME,
 *   password: process.env.DB_PASSWORD,
 *   database: process.env.DB_NAME,
 *   entities: [FileEntity],
 * });
 * const users = await User.find();
 * ```
 *
 * Reuse an existing pool (raw queries and TypeORM sharing one pool):
 *
 * ```ts
 * import { createPool } from 'mariadb';
 * import { createMariaDbDataSource } from '@jeemce/typeorm-mariadb';
 *
 * const ds = await createMariaDbDataSource({
 *   pool: existingMariaDbPool,
 *   entities: [FileEntity],
 * });
 * ```
 */

export { MariaDbConnectorDriver } from './MariaDbConnectorDriver.ts';
export type { MariaDbConnectorDriverOptions } from './MariaDbConnectorDriver.ts';
export { MariaDbConnectorQueryRunner } from './MariaDbConnectorQueryRunner.ts';
export {
  MariaDbConnectorDataSource,
  buildMariaDbDataSource,
  createMariaDbDataSource,
} from './MariaDbConnectorDataSource.ts';
export type { MariaDbConnectorDataSourceOptions } from './MariaDbConnectorDataSource.ts';
export { normalizeResult, normalizeValue } from './normalize.ts';
