/**
 * Result normalization for the MariaDB connector.
 *
 * The official `mariadb` connector returns BIGINT columns as JS `BigInt` by
 * default, which breaks `JSON.stringify` and TypeORM's generated-column
 * arithmetic (`insertResult.insertId + entityIndex`).
 *
 * Policy (mirrors mysql2's `supportBigNumbers` + `bigNumberStrings`):
 * - BIGINT / DECIMAL values → **string** (lossless, JSON-safe)
 * - OkPacket `insertId` → **number** (TypeORM adds `entityIndex` to it)
 */

/**
 * Recursively turn JS `BigInt` into a string so results stay JSON-safe.
 * Only plain objects/arrays are rebuilt — Buffers, Dates and class instances
 * are passed through untouched.
 */
export function normalizeValue(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = normalizeValue(v);
      return out;
    }
  }
  return value;
}

/**
 * Normalize a raw query result for TypeORM:
 * - `BigInt` → string
 * - OkPacket `insertId` → number, because TypeORM computes
 *   `insertResult.insertId + entityIndex` for generated columns.
 */
export function normalizeResult(result: unknown): unknown {
  const out = normalizeValue(result);
  if (out && typeof out === 'object' && !Array.isArray(out)) {
    const packet = out as Record<string, unknown>;
    const looksLikeOkPacket = 'affectedRows' in packet || 'warningStatus' in packet;
    const id = packet.insertId;
    if (looksLikeOkPacket && (typeof id === 'string' || typeof id === 'bigint')) {
      packet.insertId = Number(id);
    }
  }
  return out;
}
