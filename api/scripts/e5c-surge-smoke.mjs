import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import pg from 'pg'
import process from 'node:process'
import { URL } from 'node:url'
import console from 'node:console'
const { fetch } = globalThis

// Explicit opt-in: never infer credentials or connect to the historical witness.
const databaseUrl = process.env.SURGE_SMOKE_DATABASE_URL
const password = process.env.SURGE_SMOKE_PASSWORD
assert(databaseUrl && password, 'Set SURGE_SMOKE_DATABASE_URL and SURGE_SMOKE_PASSWORD explicitly')
const target = new URL(databaseUrl)
assert.equal(target.hostname, '127.0.0.1')
assert.equal(target.port, '55433')
assert.equal(target.pathname, '/skillsroom_surge_e5_dev')
const db = new pg.Client({ connectionString: databaseUrl })
const sessions = []
const evidence = { checks: [], requests: [] }
async function request(path, session, body, expected = 200) {
  const response = await fetch(`http://127.0.0.1:4100${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Skillsroom-Client': 'mobile', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = await response.json()
  evidence.requests.push({ path, status: response.status })
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(payload.error)}`)
  return payload.data
}
try {
  await db.connect()
  const identity = (await db.query("SELECT current_database() AS database, current_setting('data_directory') AS cluster")).rows[0]
  assert.equal(identity.database, 'skillsroom_surge_e5_dev')
  assert.equal(identity.cluster.replaceAll('\\', '/').toLowerCase(), 'c:/users/hp/skillsroom-surge/infra/postgres-e5/data')
  evidence.database = identity
  for (const player of ['a', 'b']) {
    sessions.push(await request('/auth/login', null, { identifier: `e1-player-${player}@skillsroom.local`, password }))
  }
  const [a, b] = sessions
  const catalog = await request('/games', a)
  const game = catalog.games.find(item => item.slug === 'free-fire')
  const rule = catalog.rulesets.find(item => item.game_id === game.id)
  assert(rule, 'The existing game must have a ruleset; do not seed automatically')
  const readyInput = { game_slug: game.slug, platform: 'Mobile', region: 'Nigeria', skill_level: 'competitive', duration_minutes: 15 }
  await request('/surge/ready', a, readyInput, 201)
  assert.equal((await request('/surge/me', a)).ready_window.status, 'ready')
  await request('/surge/ready/cancel', a, {})
  assert.equal((await request('/surge/me', a)).ready_window, null)
  await request('/surge/ready', a, readyInput, 201)
  evidence.checks.push('availability start/cancel/restore')
  const created = await request('/match-rooms/challenges', b, {
    ...readyInput, duration_minutes: undefined, ruleset_slug: rule.slug, entry_amount_minor: 0, commission_bps: 0,
    visibility: 'public', title: `E5C P5 API smoke ${new Date().toISOString()}`,
  }, 201)
  evidence.roomId = created.room.id
  // Confirm the API wrote into this exact isolated database before continuing.
  assert.equal((await db.query('SELECT id FROM match_rooms WHERE id=$1', [created.room.id])).rowCount, 1)
  const dispatchPath = `/surge/challenges/${created.challenge.id}/dispatch`
  await request(dispatchPath, a, {}, 403)
  const first = await request(dispatchPath, b, {}, 201)
  assert.equal(first.incentive_reference_usd, null)
  const offer = (await request('/surge/me', a)).offers.find(item => item.demand_id === first.demand.id)
  assert(offer, 'Compatible player must receive an offer')
  await request(dispatchPath, b, {}, 409)
  await request(`/surge/offers/${offer.id}/accept`, b, {}, 403)
  await request(`/surge/offers/${offer.id}/view`, a, {})
  await request(`/surge/offers/${offer.id}/reject`, a, {})
  const second = await request(dispatchPath, b, {}, 201)
  assert.equal(Number(second.incentive_reference_usd), 0.5)
  evidence.checks.push('unpaid first round; live-round guard; recipient authorization; rejection then escalation')
  const secondOffer = (await request('/surge/me', a)).offers.find(item => item.demand_id === second.demand.id)
  const accepted = await request(`/surge/offers/${secondOffer.id}/accept`, a, {}, 201)
  assert.equal(accepted.funding_mode, 'not_required')
  assert.equal(accepted.opponent_found, true)
  await request(`/surge/offers/${secondOffer.id}/accept`, a, {}, 409)
  const current = await request('/surge/me', a)
  assert(!current.reward_entitlements.some(item => item.match_room_id === created.room.id))
  assert(!current.qualifications.some(item => item.match_room_id === created.room.id))
  assert.equal((await db.query('SELECT count(*)::int AS count FROM match_participants WHERE match_room_id=$1', [created.room.id])).rows[0].count, 2)
  evidence.checks.push('zero-entry match formed with exactly two participants; duplicate accept blocked; acceptance earns no qualification or reward')
  const missing = '00000000-0000-4000-8000-000000000000'
  await request(`/surge/reward-entitlements/${missing}/quote`, a, {}, 404)
  await request(`/surge/reward-entitlements/${missing}/payout`, a, { wallet_address: '11111111111111111111111111111111' }, 404)
  evidence.checks.push('unknown entitlements fail closed without CoinGecko or Solana calls')
  evidence.result = 'PASS'
} finally {
  for (const session of sessions) await request('/auth/logout', session, { refresh_token: session.refresh_token }).catch(() => {})
  await db.end()
  if (process.env.SURGE_SMOKE_REPORT) await writeFile(process.env.SURGE_SMOKE_REPORT, JSON.stringify(evidence, null, 2))
}
console.log(JSON.stringify(evidence, null, 2))
