import { useEffect, useState } from 'react'
import { Image, Text } from 'react-native'
import { getStoredTokens } from '../../../api/session'
import { refreshAccessToken } from '../../../api/client'
import { env } from '../../../config/env'
export function EvidenceImage({ uri }: { uri: string }) {
  const [token, setToken] = useState<string | null>(null),
    [failed, setFailed] = useState(false),
    [retried, setRetried] = useState(false)
  const file = /^\/api\/evidence-files\/(evidence-v1_[A-Za-z0-9_-]+\.(?:jpg|png|webp))$/i.exec(uri)?.[1]
  useEffect(() => {
    let mounted = true
    void getStoredTokens().then((t) => {
      if (mounted) setToken(t.accessToken)
    })
    return () => {
      mounted = false
    }
  }, [uri])
  if (!file || !token) return null
  return (
    <>
      {failed ? (
        <Text>Could not open this image. Refresh the result and try again.</Text>
      ) : (
        <Image
          accessibilityLabel="Submitted result image"
          source={{
            uri: `${env.apiBaseUrl}/evidence/files/${encodeURIComponent(file)}`,
            headers: { Authorization: `Bearer ${token}` },
          }}
          style={{ width: '100%', height: 260 }}
          resizeMode="contain"
          onError={() => {
            if (retried) {
              setFailed(true)
              return
            }
            setRetried(true)
            void refreshAccessToken()
              .then((t) => (t ? setToken(t) : setFailed(true)))
              .catch(() => setFailed(true))
          }}
        />
      )}
    </>
  )
}
