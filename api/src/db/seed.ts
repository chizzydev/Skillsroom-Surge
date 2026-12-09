import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { dbPool } from "../config/db.js";
import { env } from "../config/env.js";
import { hashPassword } from "../services/passwordService.js";
import { withRoomIssueRules } from "../services/roomIssueRules.js";
import { logger } from "../utils/logger.js";

type SeedGame = {
  slug: string;
  name: string;
  platform: string;
  catalogOrder: number;
  ruleset: {
    slug: string;
    title: string;
    summary: string;
    rules: Record<string, unknown>;
    evidence: Record<string, unknown>;
  };
};

const seedGames: SeedGame[] = [
  {
    slug: "free-fire",
    name: "Free Fire",
    platform: "mobile",
    catalogOrder: 1,
    ruleset: {
      slug: "free-fire-clash-squad-solo-beta",
      title: "Free Fire Clash Squad Solo Beta",
      summary: "Closed-beta starter ruleset for admin-reviewed Free Fire private challenge rooms.",
      rules: {
        match_mode: "clash_squad_solo",
        room_type: "private_room",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required when any player reports a disconnect or remake request."
      },
      evidence: {
        pre_match: ["custom_room_lobby_screenshot", "opponent_handle_visible"],
        post_match: ["result_screen_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "pubg-mobile",
    name: "PUBG MOBILE",
    platform: "mobile",
    catalogOrder: 2,
    ruleset: {
      slug: "pubg-mobile-room-duel-starter",
      title: "PUBG MOBILE Room Duel Starter",
      summary: "Private-room starter flow for PUBG MOBILE challenges with evidence-backed settlement.",
      rules: {
        match_mode: "private_room_duel",
        room_type: "private_room",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, remakes, and host-side room issues."
      },
      evidence: {
        pre_match: ["room_lobby_screenshot", "opponent_name_visible"],
        post_match: ["results_or_scoreboard_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "cod-mobile",
    name: "Call of Duty Mobile",
    platform: "mobile",
    catalogOrder: 3,
    ruleset: {
      slug: "cod-mobile-1v1-beta",
      title: "COD Mobile 1v1 Starter",
      summary: "Admin-reviewed private COD Mobile 1v1 rooms with full evidence and settlement flow.",
      rules: {
        game_mode: "1v1",
        private_room_required: true,
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required when either player reports disconnect, remake, or lobby failure."
      },
      evidence: {
        pre_match: ["lobby_screenshot", "opponent_uid_visible"],
        post_match: ["scoreboard_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "mobile-legends-bang-bang",
    name: "Mobile Legends: Bang Bang",
    platform: "mobile",
    catalogOrder: 4,
    ruleset: {
      slug: "mobile-legends-custom-duel-starter",
      title: "Mobile Legends Custom Duel Starter",
      summary: "Custom-room duel starter for Mobile Legends private match challenges.",
      rules: {
        match_mode: "custom_duel",
        room_type: "custom_room",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, pauses, or restart claims."
      },
      evidence: {
        pre_match: ["custom_room_lobby_screenshot", "opponent_profile_visible"],
        post_match: ["victory_or_results_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "honor-of-kings",
    name: "Honor of Kings",
    platform: "mobile",
    catalogOrder: 5,
    ruleset: {
      slug: "honor-of-kings-duel-starter",
      title: "Honor of Kings Duel Starter",
      summary: "Skillsroom starter flow for Honor of Kings private duel rooms.",
      rules: {
        match_mode: "private_duel",
        room_type: "custom_room",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, remakes, or lobby errors."
      },
      evidence: {
        pre_match: ["room_lobby_screenshot", "opponent_profile_visible"],
        post_match: ["result_screen_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "ea-sports-fc-mobile",
    name: "EA SPORTS FC Mobile",
    platform: "mobile",
    catalogOrder: 6,
    ruleset: {
      slug: "ea-sports-fc-mobile-h2h-starter",
      title: "EA SPORTS FC Mobile Head-to-Head Starter",
      summary: "Head-to-head football room starter for Skillsroom-administered score review.",
      rules: {
        match_mode: "head_to_head",
        room_type: "friendly_match",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects before full-time or agreement disputes."
      },
      evidence: {
        pre_match: ["friendly_lobby_screenshot", "opponent_name_visible"],
        post_match: ["full_time_score_screenshot"],
        optional: ["match_summary_clip"]
      }
    }
  },
  {
    slug: "efootball",
    name: "eFootball",
    platform: "mobile",
    catalogOrder: 7,
    ruleset: {
      slug: "efootball-h2h-starter",
      title: "eFootball Head-to-Head Starter",
      summary: "Private eFootball challenge starter for admin-reviewed results.",
      rules: {
        match_mode: "head_to_head",
        room_type: "friendly_match",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, remakes, or unfinished fixtures."
      },
      evidence: {
        pre_match: ["match_lobby_screenshot", "opponent_name_visible"],
        post_match: ["full_time_score_screenshot"],
        optional: ["match_summary_clip"]
      }
    }
  },
  {
    slug: "brawl-stars",
    name: "Brawl Stars",
    platform: "mobile",
    catalogOrder: 8,
    ruleset: {
      slug: "brawl-stars-friendly-starter",
      title: "Brawl Stars Friendly Match Starter",
      summary: "Friendly-room starter flow for Brawl Stars private challenge matches.",
      rules: {
        match_mode: "friendly_match",
        room_type: "friendly_room",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for connection drops, abandoned rounds, or remakes."
      },
      evidence: {
        pre_match: ["friendly_lobby_screenshot", "opponent_profile_visible"],
        post_match: ["results_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "clash-royale",
    name: "Clash Royale",
    platform: "mobile",
    catalogOrder: 9,
    ruleset: {
      slug: "clash-royale-friendly-battle-starter",
      title: "Clash Royale Friendly Battle Starter",
      summary: "Friendly-battle starter for Clash Royale room challenges with screenshot-backed review.",
      rules: {
        match_mode: "friendly_battle",
        room_type: "friendly_match",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for dropped connections or incomplete battles."
      },
      evidence: {
        pre_match: ["battle_setup_screenshot", "opponent_name_visible"],
        post_match: ["result_screen_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "stumble-guys",
    name: "Stumble Guys",
    platform: "mobile",
    catalogOrder: 10,
    ruleset: {
      slug: "stumble-guys-custom-race-starter",
      title: "Stumble Guys Custom Race Starter",
      summary: "Custom-race starter for admin-reviewed Stumble Guys challenge rooms.",
      rules: {
        match_mode: "custom_race",
        room_type: "private_lobby",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, failed joins, or contested finishes."
      },
      evidence: {
        pre_match: ["custom_lobby_screenshot", "opponent_name_visible"],
        post_match: ["finish_order_screenshot"],
        optional: ["finish_clip"]
      }
    }
  },
  {
    slug: "arena-breakout",
    name: "Arena Breakout",
    platform: "mobile",
    catalogOrder: 11,
    ruleset: {
      slug: "arena-breakout-private-challenge-starter",
      title: "Arena Breakout Private Challenge Starter",
      summary: "Extraction-shooter starter flow for private Arena Breakout challenge rooms.",
      rules: {
        match_mode: "private_challenge",
        room_type: "private_room",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for server drops, extraction disputes, or remake requests."
      },
      evidence: {
        pre_match: ["room_setup_screenshot", "opponent_profile_visible"],
        post_match: ["result_or_extraction_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "blood-strike",
    name: "Blood Strike",
    platform: "mobile",
    catalogOrder: 12,
    ruleset: {
      slug: "blood-strike-private-room-starter",
      title: "Blood Strike Private Room Starter",
      summary: "Private-room starter flow for Blood Strike matches under Skillsroom review.",
      rules: {
        match_mode: "private_room_duel",
        room_type: "private_room",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, remakes, or lobby issues."
      },
      evidence: {
        pre_match: ["room_lobby_screenshot", "opponent_profile_visible"],
        post_match: ["scoreboard_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "valorant",
    name: "VALORANT",
    platform: "pc",
    catalogOrder: 13,
    ruleset: {
      slug: "valorant-custom-lobby-starter",
      title: "VALORANT Custom Lobby Starter",
      summary: "Custom-lobby starter for VALORANT challenge matches with admin-reviewed settlement.",
      rules: {
        match_mode: "custom_lobby",
        room_type: "private_lobby",
        team_size: 1,
        result_upload_deadline_minutes: 20,
        disconnect_rule: "Admin review is required for remake votes, server issues, or lobby disconnects."
      },
      evidence: {
        pre_match: ["custom_lobby_screenshot", "opponent_riot_id_visible"],
        post_match: ["final_scoreboard_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "ea-sports-fc",
    name: "EA SPORTS FC",
    platform: "pc_console",
    catalogOrder: 14,
    ruleset: {
      slug: "ea-sports-fc-head-to-head-starter",
      title: "EA SPORTS FC Head-to-Head Starter",
      summary: "Console and PC head-to-head starter flow for current EA SPORTS FC seasons with screenshot-backed score review.",
      rules: {
        match_mode: "head_to_head",
        room_type: "friendly_match",
        team_size: 1,
        result_upload_deadline_minutes: 20,
        disconnect_rule: "Admin review is required for unfinished fixtures, disconnects, or disputed scores."
      },
      evidence: {
        pre_match: ["fixture_lobby_screenshot", "opponent_id_visible"],
        post_match: ["full_time_score_screenshot"],
        optional: ["match_summary_clip"]
      }
    }
  },
  {
    slug: "rocket-league",
    name: "Rocket League",
    platform: "pc_console",
    catalogOrder: 15,
    ruleset: {
      slug: "rocket-league-private-match-starter",
      title: "Rocket League Private Match Starter",
      summary: "Private-match starter flow for Rocket League challenge rooms.",
      rules: {
        match_mode: "private_match",
        room_type: "private_lobby",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, lobby resets, or overtime disputes."
      },
      evidence: {
        pre_match: ["private_match_lobby_screenshot", "opponent_id_visible"],
        post_match: ["match_result_screenshot"],
        optional: ["goal_or_summary_clip"]
      }
    }
  },
  {
    slug: "tekken-8",
    name: "Tekken 8",
    platform: "pc_console",
    catalogOrder: 16,
    ruleset: {
      slug: "tekken-8-private-set-starter",
      title: "Tekken 8 Private Set Starter",
      summary: "Private-set starter flow for Tekken 8 challenge rooms and admin-reviewed results.",
      rules: {
        match_mode: "private_set",
        room_type: "private_lobby",
        team_size: 1,
        result_upload_deadline_minutes: 15,
        disconnect_rule: "Admin review is required for disconnects, set restarts, or score disputes."
      },
      evidence: {
        pre_match: ["lobby_screenshot", "opponent_id_visible"],
        post_match: ["set_result_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  },
  {
    slug: "fortnite",
    name: "Fortnite",
    platform: "cross_platform",
    catalogOrder: 17,
    ruleset: {
      slug: "fortnite-private-match-starter",
      title: "Fortnite Private Match Starter",
      summary: "Private-match starter flow for Fortnite competitive challenge rooms.",
      rules: {
        match_mode: "private_match",
        room_type: "private_lobby",
        team_size: 1,
        result_upload_deadline_minutes: 20,
        disconnect_rule: "Admin review is required for matchmaking issues, disconnects, or contested finishes."
      },
      evidence: {
        pre_match: ["private_lobby_screenshot", "opponent_display_name_visible"],
        post_match: ["placement_or_result_screenshot"],
        optional: ["short_video_clip"]
      }
    }
  }
];

export async function seedCoreDomain() {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");

    for (const game of seedGames) {
      const gameResult = await client.query<{ id: string }>(
        `INSERT INTO games (slug, name, platform, catalog_order, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (slug) DO UPDATE
           SET name = EXCLUDED.name,
               platform = EXCLUDED.platform,
               catalog_order = EXCLUDED.catalog_order,
               status = EXCLUDED.status,
               updated_at = NOW()
         RETURNING id`,
        [game.slug, game.name, game.platform, game.catalogOrder]
      );

      const gameId = gameResult.rows[0]?.id;
      if (!gameId) {
        throw new Error(`${game.name} seed failed.`);
      }

      await client.query(
        `INSERT INTO match_rulesets (
           game_id,
           slug,
           title,
           summary,
           rules,
           evidence_requirements,
           status
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 'active')
         ON CONFLICT (game_id, slug) DO UPDATE
           SET title = EXCLUDED.title,
               summary = EXCLUDED.summary,
               rules = EXCLUDED.rules,
               evidence_requirements = EXCLUDED.evidence_requirements,
               status = EXCLUDED.status,
               updated_at = NOW()`,
        [
          gameId,
          game.ruleset.slug,
          game.ruleset.title,
          game.ruleset.summary,
          JSON.stringify(withRoomIssueRules(game.ruleset.rules)),
          JSON.stringify(game.ruleset.evidence)
        ]
      );
    }

    if (env.SKILL_ROOMS_OWNER_EMAIL && env.SKILL_ROOMS_OWNER_PASSWORD) {
      const existingOwner = await client.query<{ id: string }>(
        "SELECT id FROM app_users WHERE LOWER(email) = LOWER($1) LIMIT 1",
        [env.SKILL_ROOMS_OWNER_EMAIL]
      );
      const ownerId = existingOwner.rows[0]?.id ?? randomUUID();

      await client.query(
        `INSERT INTO app_users (id, email, display_name, role, status)
         VALUES ($1, $2, $3, 'owner', 'active')
         ON CONFLICT (id) DO UPDATE
           SET email = EXCLUDED.email,
               display_name = COALESCE(app_users.display_name, EXCLUDED.display_name),
               role = 'owner',
               status = 'active',
               updated_at = NOW()`,
        [ownerId, env.SKILL_ROOMS_OWNER_EMAIL, "Skillsroom Owner"]
      );

      await client.query(
        `INSERT INTO auth_password_credentials (user_id, password_hash)
         VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE
           SET password_hash = EXCLUDED.password_hash,
               password_updated_at = NOW(),
               updated_at = NOW()`,
        [ownerId, await hashPassword(env.SKILL_ROOMS_OWNER_PASSWORD)]
      );

      await client.query(
        `INSERT INTO team_members (user_id, role, status, is_platform_owner, ownership_percentage, activated_at)
         VALUES ($1, 'owner', 'active', TRUE, 100, NOW())
         ON CONFLICT (is_platform_owner) WHERE is_platform_owner = TRUE DO UPDATE
           SET user_id = EXCLUDED.user_id,
               role = 'owner',
               status = 'active',
               ownership_percentage = 100,
               activated_at = COALESCE(team_members.activated_at, NOW()),
               updated_at = NOW()`,
        [ownerId]
      );
    }

    await client.query("COMMIT");
    logger.info({ seeded_games: seedGames.map((game) => game.slug) }, "Core domain seed completed");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedCoreDomain()
    .catch((error) => {
      logger.error({ err: error }, "Seed failed");
      process.exitCode = 1;
    })
    .finally(async () => {
      await dbPool.end();
    });
}
