/**
 * TypeORM driver backed by the official MariaDB connector
 * (mariadb-corporation/mariadb-connector-nodejs).
 *
 * TypeORM 1.x has no MariaDB-native driver: `type: 'mariadb'` resolves to
 * `MysqlDriver`, which is hard-wired to mysql2 (callback-style pool, the
 * mysql2-only `connection.promise()` accessor, mysql2 pool options).
 *
 * This driver reuses all of `MysqlDriver`'s dialect knowledge (supported data
 * types, escaping, value preparation, schema builder, …) and replaces only the
 * parts that talk to the database:
 * - pool creation / teardown → `mariadb.createPool()`
 * - connection acquisition → `pool.getConnection()` (promise API)
 * - query execution → `MariaDbConnectorQueryRunner`
 */

import { MysqlDriver } from 'typeorm/driver/mysql/MysqlDriver.js';
import { TypeORMError } from 'typeorm/error/index.js';
import type { DataSource } from 'typeorm/data-source/DataSource.js';
import type { MysqlConnectionCredentialsOptions } from 'typeorm/driver/mysql/MysqlConnectionCredentialsOptions.js';
import type { MysqlDataSourceOptions } from 'typeorm/driver/mysql/MysqlDataSourceOptions.js';
import type { ReplicationMode } from 'typeorm/driver/types/ReplicationMode.js';
import mariadb from 'mariadb';
import type { Pool, PoolConfig, PoolConnection } from 'mariadb';
import { MariaDbConnectorQueryRunner } from './MariaDbConnectorQueryRunner.ts';

export interface MariaDbConnectorDriverOptions {
  /** Reuse an existing mariadb pool (e.g. the app's shared pool). Never closed by this driver. */
  pool?: Pool;
  /** Extra pool options merged on top of the DataSource options. */
  poolOptions?: Partial<PoolConfig>;
}

/** Compare two dotted version strings (`"13.0.2"` vs `"10.5.0"`). */
function isVersionAtLeast(actual: string | undefined, required: string): boolean {
  if (!actual) return false;
  const a = actual.split('.').map((part) => parseInt(part, 10) || 0);
  const b = required.split('.').map((part) => parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left > right;
  }
  return true;
}

export class MariaDbConnectorDriver extends MysqlDriver {
  /** Pool created and owned by this driver (closed on disconnect). */
  private ownedPool?: Pool;
  /** Pool supplied by the caller — borrowed, never closed by this driver. */
  private readonly borrowedPool?: Pool;
  /** Caller supplied pool options, merged last. */
  private readonly extraPoolOptions: Partial<PoolConfig>;

  constructor(dataSource: DataSource, options: MariaDbConnectorDriverOptions = {}) {
    super(dataSource);
    this.borrowedPool = options.pool;
    this.extraPoolOptions = options.poolOptions ?? {};
  }

  /**
   * The base driver loads `mysql2` here. This driver never uses the mysql2 API,
   * so the dependency is satisfied by the `mariadb` package instead.
   */
  protected loadDependencies(): void {
    this.mysql = mariadb;
  }

  /**
   * Build the mariadb pool configuration from TypeORM's MySQL-shaped options.
   * `extra` is the documented escape hatch for driver-specific options.
   *
   * The base class declares this as `Promise<any>` (its runtime implementation
   * returns a plain object) — the signature is kept for override compatibility.
   */
  protected async createConnectionOptions(
    options: MysqlDataSourceOptions,
    credentials: MysqlConnectionCredentialsOptions,
  ): Promise<PoolConfig> {
    const poolConfig: PoolConfig & { checkNumberRange?: boolean } = {
      host: credentials.host ?? options.host,
      port: credentials.port ?? options.port,
      user: credentials.username ?? options.username,
      password: credentials.password ?? options.password,
      database: credentials.database ?? options.database,
      connectTimeout: options.connectTimeout,
      acquireTimeout: options.acquireTimeout,
      charset: options.charset,
      timezone: options.timezone,
      ssl: options.ssl as PoolConfig['ssl'],
      socketPath: credentials.socketPath ?? options.socketPath,
      multipleStatements: options.multipleStatements,
      connectionLimit: credentials.poolSize ?? options.poolSize,
      // BIGINT/DECIMAL biarkan non-number di connector (`bigIntAsNumber`/`decimalAsNumber`
      // = false, default) → BigInt/string. Hasil akhir dinormalisasi `normalize.ts`
      // (BigInt → string) supaya konsisten, baik pool milik driver maupun pool pemanggil.
      bigIntAsNumber: false,
      decimalAsNumber: false,
      checkNumberRange: false,
      ...(options.extra as Partial<PoolConfig> | undefined),
      ...this.extraPoolOptions,
    };

    for (const key of Object.keys(poolConfig)) {
      if (poolConfig[key as keyof PoolConfig] === undefined) {
        delete poolConfig[key as keyof PoolConfig];
      }
    }
    return poolConfig;
  }

  async connect(): Promise<void> {
    if (this.borrowedPool) {
      this.pool = this.borrowedPool;
    } else {
      this.ownedPool = mariadb.createPool(
        await this.createConnectionOptions(this.options, this.options),
      );
      this.pool = this.ownedPool;
    }

    if (!this.database) {
      const queryRunner = this.createQueryRunner('master');
      this.database = await queryRunner.getCurrentDatabase();
      await queryRunner.release();
    }

    const queryRunner = this.createQueryRunner('master');
    this.version = await queryRunner.getVersion();
    await queryRunner.release();

    this.applyVersionCapabilities();
  }

  /**
   * MariaDB feature gating, mirroring `MysqlDriver.connect()`.
   * `_isReturningSqlSupported` / `uuidColumnTypeSuported` are private on the
   * base class, so they are reached through a cast.
   */
  private applyVersionCapabilities(): void {
    if (this.options.type !== 'mariadb') return;
    const internals = this as unknown as {
      _isReturningSqlSupported: { delete: boolean; insert: boolean; update: boolean };
      uuidColumnTypeSuported: boolean;
    };

    if (isVersionAtLeast(this.version, '10.0.5')) internals._isReturningSqlSupported.delete = true;
    if (isVersionAtLeast(this.version, '10.5.0')) internals._isReturningSqlSupported.insert = true;
    if (isVersionAtLeast(this.version, '10.2.0')) this.cteCapabilities.enabled = true;
    if (isVersionAtLeast(this.version, '10.7.0')) internals.uuidColumnTypeSuported = true;
  }

  async disconnect(): Promise<void> {
    const pool = this.ownedPool;
    this.ownedPool = undefined;
    this.pool = undefined;
    // A borrowed pool belongs to the caller — closing it would break the app.
    if (pool) await pool.end();
  }

  async obtainMasterConnection(): Promise<PoolConnection> {
    const pool = this.ownedPool ?? this.borrowedPool;
    if (!pool) {
      throw new TypeORMError('Connection is not established with MariaDB database');
    }
    const connection = await pool.getConnection();
    // mariadb 3.0.x exposes `on()` but not EventEmitter#listeners(), so the
    // listener check used by newer connector releases cannot be used here.
    connection.on('error', (error) =>
      this.dataSource.logger.log('warn', `MariaDB connection raised an error. ${error}`),
    );
    return connection;
  }

  async obtainSlaveConnection(): Promise<PoolConnection> {
    // Replication is not supported by this driver; reads use the same pool.
    return this.obtainMasterConnection();
  }

  createQueryRunner(mode: ReplicationMode): MariaDbConnectorQueryRunner {
    return new MariaDbConnectorQueryRunner(this, mode);
  }
}
