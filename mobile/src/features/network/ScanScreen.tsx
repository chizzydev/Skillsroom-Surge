import { useRef, useState } from 'react'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { router } from 'expo-router'
import { Text, View } from 'react-native'
import { AppScreen } from '../../components/screen/AppScreen'
import { AppButton } from '../../components/ui/AppButton'
import { FormNotice } from '../../components/ui/FormNotice'
import { NetworkHero, networkStyles as s } from './network-ui'
import { parseSurgeTarget, targetUri } from './targets'
export function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions(),
    [candidate, setCandidate] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null)
  const locked = useRef(false)
  return (
    <AppScreen>
      <AppButton variant="secondary" onPress={() => router.back()}>
        Back
      </AppButton>
      <NetworkHero label="SCAN TO RESCUE" title="Find the right match.">
        <Text style={s.heroCopy}>
          Only Skillsroom rescue codes are supported. Scanning never accepts a match or opens an outside website.
        </Text>
      </NetworkHero>
      {!permission?.granted ? (
        <>
          <Text style={s.copy}>
            {permission?.canAskAgain === false
              ? 'Camera access is denied. You can still browse every current opportunity in Radar.'
              : 'Camera access is used only to scan a rescue code.'}
          </Text>
          {permission?.canAskAgain !== false && (
            <AppButton onPress={() => void requestPermission()}>Allow camera for QR scanning</AppButton>
          )}
          <AppButton variant="secondary" onPress={() => router.replace('/(app)/(tabs)/radar')}>
            Use Radar instead
          </AppButton>
        </>
      ) : (
        <View style={{ height: 300, borderRadius: 24, overflow: 'hidden' }}>
          <CameraView
            style={{ flex: 1 }}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={
              candidate
                ? undefined
                : ({ data }) => {
                    if (locked.current) return
                    locked.current = true
                    try {
                      const target = parseSurgeTarget(data)
                      setCandidate(targetUri(target))
                      setError(null)
                    } catch (e) {
                      setError((e as Error).message)
                    }
                  }
            }
          />
        </View>
      )}
      {error && <FormNotice tone="error" message={error} />}
      {candidate && (
        <>
          <FormNotice
            tone="info"
            message="Skillsroom rescue code recognized. Check current server availability before deciding to join."
          />
          <AppButton
            onPress={() => {
              try {
                parseSurgeTarget(candidate)
                router.push({ pathname: '/(app)/target', params: { uri: candidate } })
              } catch (e) {
                setError((e as Error).message)
                setCandidate(null)
              }
            }}
          >
            Check this rescue
          </AppButton>
        </>
      )}
      {(candidate || error) && (
        <AppButton
          variant="secondary"
          onPress={() => {
            locked.current = false
            setCandidate(null)
            setError(null)
          }}
        >
          Scan another code
        </AppButton>
      )}
    </AppScreen>
  )
}
