import type { GameCatalog } from '../../types/api'

export function surgeRulesets(catalog: GameCatalog | undefined, gameSlug: string) {
  const game = catalog?.games.find((item) => item.slug === gameSlug)
  if (!game) return []
  // /games currently returns PostgreSQL rulesets with game_id and title.
  return (catalog?.rulesets ?? [])
    .filter((rule) => rule.game_slug === gameSlug || (game.id && rule.game_id === game.id))
    .map((rule) => ({
      slug: rule.slug,
      name: rule.name || (typeof rule.title === 'string' ? rule.title : rule.slug),
    }))
}
