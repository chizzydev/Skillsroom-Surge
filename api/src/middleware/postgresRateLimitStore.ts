import { createHash } from "node:crypto";
import type { Options, Store } from "express-rate-limit";
import { dbPool } from "../config/db.js";
import type { Queryable } from "../db/dbTypes.js";

/** Shared, atomic fixed windows; API replica/restart does not reset economic limits. */
export class PostgresRateLimitStore implements Store {
  localKeys = false;
  windowMs = 60000;
  constructor(
    private readonly namespace: string,
    private readonly db: Queryable = dbPool,
  ) {}
  init(options: Options) {
    this.windowMs = options.windowMs;
  }
  private key(key: string) {
    return createHash("sha256").update(key).digest("hex");
  }
  async increment(key: string) {
    const row = (
      await this.db.query<{ hits: number; expires_at: Date }>(
        `WITH t AS (
      SELECT floor(extract(epoch FROM clock_timestamp())*1000/$3)::bigint AS bucket)
      INSERT INTO release_rate_limits(namespace,key_hash,window_start,hits,expires_at)
      SELECT $1,$2,bucket,1,to_timestamp((bucket+1)*$3/1000.0) FROM t
      ON CONFLICT(namespace,key_hash,window_start) DO UPDATE SET hits=release_rate_limits.hits+1
      RETURNING hits,expires_at`,
        [this.namespace, this.key(key), this.windowMs],
      )
    ).rows[0]!;
    return { totalHits: row.hits, resetTime: new Date(row.expires_at) };
  }
  async decrement(key: string) {
    await this.db.query(
      `UPDATE release_rate_limits SET hits=greatest(0,hits-1)
    WHERE namespace=$1 AND key_hash=$2 AND expires_at>clock_timestamp()`,
      [this.namespace, this.key(key)],
    );
  }
  async resetKey(key: string) {
    await this.db.query(
      "DELETE FROM release_rate_limits WHERE namespace=$1 AND key_hash=$2",
      [this.namespace, this.key(key)],
    );
  }
}
