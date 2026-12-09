import { dbPool } from "../../config/db.js";
import type { Game, MatchRuleset } from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export const gameQueries = {
  findById: async (id: string, db: Queryable = dbPool): Promise<Game | null> => {
    const result = await db.query<Game>("SELECT * FROM games WHERE id = $1", [id]);
    return result.rows[0] ?? null;
  },

  findBySlug: async (slug: string, db: Queryable = dbPool): Promise<Game | null> => {
    const result = await db.query<Game>("SELECT * FROM games WHERE slug = $1", [slug]);
    return result.rows[0] ?? null;
  },

  findRulesetById: async (id: string, db: Queryable = dbPool): Promise<MatchRuleset | null> => {
    const result = await db.query<MatchRuleset>("SELECT * FROM match_rulesets WHERE id = $1", [id]);
    return result.rows[0] ?? null;
  },

  findRulesetBySlug: async (
    gameId: string,
    slug: string,
    db: Queryable = dbPool
  ): Promise<MatchRuleset | null> => {
    const result = await db.query<MatchRuleset>(
      "SELECT * FROM match_rulesets WHERE game_id = $1 AND slug = $2",
      [gameId, slug]
    );

    return result.rows[0] ?? null;
  },

  listActive: async (db: Queryable = dbPool): Promise<Game[]> => {
    const result = await db.query<Game>(
      "SELECT * FROM games WHERE status = 'active' ORDER BY catalog_order ASC, name ASC"
    );
    return result.rows;
  },

  listActiveRulesets: async (db: Queryable = dbPool): Promise<MatchRuleset[]> => {
    const result = await db.query<MatchRuleset>(
      `SELECT r.*
       FROM match_rulesets r
       INNER JOIN games g ON g.id = r.game_id
       WHERE r.status = 'active'
         AND g.status = 'active'
       ORDER BY g.catalog_order ASC, g.name ASC, r.title ASC`
    );
    return result.rows;
  }
};
