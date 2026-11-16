/**
 * QueryRunner for the official MariaDB connector.
 *
 * TypeORM's `MysqlQueryRunner` is written against mysql2 and reaches the
 * database through `connection.promise().query(sql, params)` (a mysql2-only
 * shape). The official `mariadb` connector is promise-first and has no
 * `.promise()` accessor, so this runner hands the base class a thin adapter
 * around the real connector connection and keeps everything else (broadcaster
 * events, slow-query logging, `QueryResult` shaping, error wrapping,
 * transactions via SQL statements) inherited from the base implementation.
 */

import { MysqlQueryRunner } from 'typeorm/driver/mysql/MysqlQueryRunner.js';
import type { ReplicationMode } from 'typeorm/driver/types/ReplicationMode.js';
import type { ReadStream } from 'typeorm/platform/PlatformTools.js';
import { Transform, type Readable } from 'node:stream';
import type { PoolConnection } from 'mariadb';
import type { MariaDbConnectorDriver } from './MariaDbConnectorDriver.ts';
import { normalizeResult, normalizeValue } from './normalize.ts';

/** Connection shape the mysql2-oriented base query runner expects. */
interface QueryRunnerConnection {
  promise(): {
    query(sql: string | { sql: string; timeout?: number }, values?: unknown[]): Promise<[unknown]>;
  };
  release(): void;
  queryStream(sql: string, values?: unknown[]): Readable;
}

/**
 * Adapt a mariadb `PoolConnection` to the small mysql2-shaped surface the
 * base query runner touches.
 */
function adaptConnection(conn: PoolConnection): QueryRunnerConnection {
  let released = false;
  return {
    promise: () => ({
      query: async (sql, values = []) => {
        const statement = typeof sql === 'string' ? sql : sql.sql;
        const result = await conn.query(statement, values);
        // mysql2 resolves `[rows, fields]`; the base runner destructures `[raw]`.
        return [normalizeResult(result)];
      },
    }),
    release() {
      if (released) return;
      released = true;
      void conn.release();
    },
    queryStream: (sql, values = []) => conn.queryStream(sql, values) as unknown as ReadStream,
  };
}

export class MariaDbConnectorQueryRunner extends MysqlQueryRunner {
  constructor(driver: MariaDbConnectorDriver, mode: ReplicationMode) {
    super(driver, mode);
  }

  /**
   * Obtain a connection from the driver's mariadb pool and adapt it for the
   * base query runner.
   */
  async connect(): Promise<any> {
    if (this.databaseConnection) return this.databaseConnection;
    if (!this.databaseConnectionPromise) {
      const obtaining =
        this.mode === 'slave' && this.driver.isReplicated
          ? this.driver.obtainSlaveConnection()
          : this.driver.obtainMasterConnection();
      this.databaseConnectionPromise = obtaining.then((connection) => {
        this.databaseConnection = adaptConnection(connection);
        return this.databaseConnection;
      });
    }
    return this.databaseConnectionPromise;
  }

  /**
   * Streaming uses the connector's own `queryStream` (the base implementation
   * expects mysql2's callback query object).
   *
   * The connector streams rows **raw** — BIGINT columns arrive as JS `BigInt`,
   * which would break `JSON.stringify` for consumers. The raw stream is
   * therefore piped through a normalizing `Transform` so streamed rows follow
   * the same BIGINT → string contract as regular queries.
   */
  async stream(
    query: string,
    parameters?: unknown[],
    onEnd?: (...args: unknown[]) => void,
    onError?: (...args: unknown[]) => void,
  ): Promise<ReadStream> {
    const connection = await this.connect();
    const source = connection.queryStream(query, parameters ?? []);

    const normalized = new Transform({
      objectMode: true,
      transform(chunk: unknown, _encoding: BufferEncoding, callback: (error?: Error | null, data?: unknown) => void) {
        callback(null, normalizeValue(chunk));
      },
    });

    // `pipe()` does NOT forward errors — relay them explicitly so the
    // consumer sees a failed stream instead of a silent hang.
    source.on('error', (error: Error) => normalized.destroy(error));
    source.pipe(normalized);

    if (onEnd) normalized.on('end', onEnd);
    if (onError) normalized.on('error', onError);

    return normalized as unknown as ReadStream;
  }
}
