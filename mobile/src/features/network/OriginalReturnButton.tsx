import { useState } from 'react'
import { Alert, Text } from 'react-native'
import { apiRequest } from '../../api/client'
import { plainApiError } from '../../api/errors'
import { AppButton } from '../../components/ui/AppButton'
import { FormNotice } from '../../components/ui/FormNotice'
import { useClock, remaining } from './use-live-network'
import { networkStyles as s } from './network-ui'
export function OriginalReturnButton({
  vacancy,
  onChanged,
}: {
  vacancy: { id: string; version: number; expires_at: string }
  onChanged: () => Promise<unknown>
}) {
  const now = useClock(),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState<string | null>(null)
  return (
    <>
      <Text style={s.copy}>Your event place is awaiting a replacement. {remaining(vacancy.expires_at, now)} left.</Text>
      <AppButton
        variant="secondary"
        loading={busy}
        disabled={Date.parse(vacancy.expires_at) <= now}
        onPress={() =>
          Alert.alert(
            'Return to your event?',
            'The server checks whether your place is still open. A replacement may already have accepted.',
            [
              { text: 'Go back', style: 'cancel' },
              {
                text: 'Return to my place',
                onPress: () => {
                  setBusy(true)
                  void apiRequest(`/network/vacancies/${vacancy.id}/return`, {
                    method: 'POST',
                    body: { version: vacancy.version },
                  })
                    .then(async () => {
                      await onChanged()
                      setNotice('Your return was confirmed. Open the current event match.')
                    })
                    .catch((e) => setNotice(plainApiError(e, 'This place is no longer available. Refresh Activity.')))
                    .finally(() => setBusy(false))
                },
              },
            ],
          )
        }
      >
        I’m back — return to my event
      </AppButton>
      {notice && <FormNotice tone="info" message={notice} />}
    </>
  )
}
