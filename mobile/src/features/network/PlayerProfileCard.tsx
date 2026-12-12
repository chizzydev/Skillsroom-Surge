import { useState } from 'react'
import { Text, TextInput, Switch, View } from 'react-native'
import { profileDetails, saveProfile, saveGameAccount } from '../../api/profile'
import { getGames } from '../../api/rooms'
import { plainApiError } from '../../api/errors'
import { useAuthStore } from '../../store/auth-store'
import { AppButton } from '../../components/ui/AppButton'
import { SurfaceCard } from '../../components/ui/SurfaceCard'
import { FormNotice } from '../../components/ui/FormNotice'
import { useLiveNetwork } from './use-live-network'
import { networkStyles as s } from './network-ui'
export function PlayerProfileCard() {
  const user = useAuthStore((x) => x.user),
    q = useLiveNetwork('player-profile', profileDetails),
    games = useLiveNetwork('profile-games', getGames)
  const [nameDraft, setName] = useState<string | null>(null),
    [ageDraft, setAge] = useState<boolean | null>(null),
    [game, setGame] = useState(''),
    [handle, setHandle] = useState(''),
    [uid, setUid] = useState(''),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState(false),
    [showGameChoices, setShowGameChoices] = useState(false),
    [notice, setNotice] = useState<string | null>(null)
  const name = nameDraft ?? q.data?.profile?.username ?? user?.username ?? ''
  const age = ageDraft ?? Boolean(q.data?.profile?.age_confirmed_at)
  const primary = q.data?.game_accounts?.find((a) => a.is_primary)
  if (q.data?.profile?.age_confirmed_at && primary && !editing)
    return (
      <SurfaceCard>
        <Text style={s.title}>Ready-to-play profile</Text>
        <Text style={s.copy}>
          {q.data.profile.username} ·{' '}
          {games.data?.games.find((g) => g.slug === primary.game_slug)?.name ?? primary.game_slug} · {primary.handle}
        </Text>
        <Text style={s.copy}>Your player details are complete.</Text>
        {notice && <FormNotice tone="info" message={notice} />}
        <AppButton variant="secondary" onPress={() => setEditing(true)}>
          Edit player details
        </AppButton>
      </SurfaceCard>
    )

  return (
    <SurfaceCard>
      <Text style={s.title}>Ready-to-play profile</Text>
      <Text style={s.copy}>
        A username, age confirmation and primary game account are needed before Ready Now. Your game runs outside
        Skillsroom.
      </Text>
      <Text style={s.strong}>Skillsroom username</Text>
      <TextInput
        accessibilityLabel="Skillsroom username"
        value={name}
        onChangeText={setName}
        autoCapitalize="none"
        style={[s.chip, s.copy]}
      />
      <View style={s.row}>
        <Text style={s.copy}>I confirm I am at least 18</Text>
        <Switch accessibilityLabel="I confirm I am at least 18" value={age} onValueChange={setAge} />
      </View>
      <AppButton
        disabled={busy || !name.trim() || !age}
        onPress={() => {
          setBusy(true)
          void saveProfile({ username: name.trim(), age_confirmed: age })
            .then(async () => {
              useAuthStore.getState().updateUserIdentity({ username: name.trim() })
              await q.refetch()
              setNotice('Player profile saved.')
            })
            .catch((e) => setNotice(plainApiError(e, 'Could not save your profile.')))
            .finally(() => setBusy(false))
        }}
      >
        Save player profile
      </AppButton>
      <Text style={s.strong}>Your game accounts</Text>
      {q.data?.game_accounts?.map((a) => (
        <Text key={a.id} style={s.copy}>
          {games.data?.games.find((g) => g.slug === a.game_slug)?.name ?? a.game_slug ?? 'Game account'} · {a.handle}
          {a.is_primary ? ' · primary' : ''}
        </Text>
      ))}
      <AppButton variant="secondary" onPress={() => setShowGameChoices(!showGameChoices)}>
        {game ? (games.data?.games.find((g) => g.slug === game)?.name ?? game) : 'Choose your game'}
      </AppButton>
      {showGameChoices &&
        games.data?.games.map((g) => (
          <AppButton
            key={g.id}
            variant="secondary"
            onPress={() => {
              setGame(g.slug)
              setShowGameChoices(false)
            }}
          >
            {game === g.slug ? '✓ ' : ''}
            {g.name}
          </AppButton>
        ))}
      <TextInput
        accessibilityLabel="In-game player name"
        placeholder="In-game player name"
        value={handle}
        onChangeText={setHandle}
        style={[s.chip, s.copy]}
      />
      <TextInput
        accessibilityLabel="In-game player ID, optional"
        placeholder="In-game player ID (optional)"
        value={uid}
        onChangeText={setUid}
        style={[s.chip, s.copy]}
      />
      <AppButton
        variant="secondary"
        disabled={busy || !game || !handle.trim()}
        onPress={() => {
          setBusy(true)
          void saveGameAccount({
            game_slug: game,
            handle: handle.trim(),
            external_uid: uid.trim() || undefined,
            is_primary: true,
          })
            .then(async () => {
              await q.refetch()
              setNotice('Primary game account saved. You can now set Ready Now.')
            })
            .catch((e) => setNotice(plainApiError(e, 'Could not save the game account.')))
            .finally(() => setBusy(false))
        }}
      >
        Save primary game account
      </AppButton>
      {notice && <FormNotice tone="info" message={notice} />}{' '}
      {q.isError && (
        <AppButton variant="secondary" onPress={() => void q.refetch()}>
          Retry profile
        </AppButton>
      )}
    </SurfaceCard>
  )
}
