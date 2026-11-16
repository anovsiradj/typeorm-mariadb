/**
 * DataSource wired to the official MariaDB connector.
 *
 * TypeORM 1.1.x has no `DriverRegistry` (that is TypeORM PR #11952, still
 * unmerged), and `DriverFactory` resolves `options.type` through a hardcoded
 * switch. So instead of registering a new database type, this DataSource
 * swaps the driver right after construction — `DataSource` only reads
 * `this.driver` lazily, so every consumer (EntityManager, Repository,
 * QueryBuilder) picks up the MariaDB driver.
 *
 * The base `DataSource` constructor still builds a `MysqlDriver`, which loads
 * `mysql2`; passing `driver: mariadb` in the options avoids that require.
 */

import { DataSource } from 'typeorm';
import type { MysqlDataSourceOptions } from 'typeorm/driver/mysql/MysqlDataSourceOptions.js';
import mariadb from 'mariadb';
import type { Pool, PoolConfig } from 'mariadb';
import { MariaDbConnectorDriver } from './MariaDbConnectorDriver.ts';

export interface MariaDbConnectorDataSourceOptions
  extends Omit<MysqlDataSourceOptions, 'type' | 'driver'> {
  /** Kept as `'mariadb'` so TypeORM's MySQL/MariaDB dialect rules apply. */
  type?: 'mariadb' | 'mysql';
  /** Reuse an existing mariadb pool — the app's raw queries and TypeORM then share one pool. */
  pool?: Pool;
  /** Extra pool options merged on top of the DataSource options. */
  poolOptions?: Partial<PoolConfig>;
}

export class MariaDbConnectorDataSource extends DataSource {
  constructor(options: MariaDbConnectorDataSourceOptions) {
    super({
      ...options,
      type: options.type ?? 'mariadb',
      // Prevents the base MysqlDriver from requiring the (unused) mysql2 package.
      driver: mariadb,
    } as unknown as MysqlDataSourceOptions);

    (this as unknown as { driver: MariaDbConnectorDriver }).driver =
      new MariaDbConnectorDriver(this, {
        pool: options.pool,
        poolOptions: options.poolOptions,
      });
  }
}

/** Build a DataSource (not yet initialized) using the MariaDB connector driver. */
export function buildMariaDbDataSource(
  options: MariaDbConnectorDataSourceOptions,
): MariaDbConnectorDataSource {
  return new MariaDbConnectorDataSource(options);
}

/** Build + initialize a DataSource using the MariaDB connector driver. */
export async function createMariaDbDataSource(
  options: MariaDbConnectorDataSourceOptions,
): Promise<MariaDbConnectorDataSource> {
  const ds = buildMariaDbDataSource(options);
  await ds.initialize();
  return ds;
}
