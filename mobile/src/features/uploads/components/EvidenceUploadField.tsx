import { useEffect, useRef, useState } from 'react'
import { Image, Text, View, StyleSheet, NativeModules, Platform } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { uploadEvidenceFile, type UploadedEvidence, type EvidenceMimeType } from '../../../api/uploads'
import { plainApiError } from '../../../api/errors'
import { AppButton } from '../../../components/ui/AppButton'
import { FormNotice } from '../../../components/ui/FormNotice'
import { colors, spacing } from '../../../constants/theme'
import { useAuthStore } from '../../../store/auth-store'
import { EvidenceImage } from './EvidenceImage'
import { beginEvidenceDraft, clearEvidenceDraft, saveEvidenceDraftImage } from '../evidence-draft'

type Picked = { uri: string; name?: string; mime: EvidenceMimeType; size: number }
export function EvidenceUploadField({
  roomId,
  disabled,
  onUploaded,
  onBusyChange,
  draftFields,
  uploadedEvidence,
}: {
  roomId: string
  disabled?: boolean
  onUploaded: (e: UploadedEvidence | null) => void
  onBusyChange: (busy: boolean) => void
  draftFields?: { score: string; link: string }
  uploadedEvidence?: UploadedEvidence | null
}) {
  const [picked, setPicked] = useState<Picked | null>(null),
    [uploaded, setUploaded] = useState(false),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false)
  const generation = useRef(0),
    activeDraft = useRef<string | undefined>(undefined),
    selecting = useRef(false),
    userId = useAuthStore((s) => s.user?.id)
  useEffect(
    () => () => {
      generation.current++
    },
    [roomId, userId],
  )
  async function upload(file: Picked, draftId = activeDraft.current) {
    const owner = userId
    if (!owner || useAuthStore.getState().user?.id !== owner) return
    const operation = ++generation.current
    setPicked(file)
    setUploaded(false)
    setError(null)
    setBusy(true)
    onBusyChange(true)
    onUploaded(null)
    try {
      const evidence = await uploadEvidenceFile({
        context_type: 'match_room',
        context_id: roomId,
        uri: file.uri,
        mime_type: file.mime,
        original_name: file.name,
        byte_size: file.size,
      })
      if (generation.current === operation && useAuthStore.getState().user?.id === owner) {
        if (draftId) await saveEvidenceDraftImage(draftId, evidence, () => useAuthStore.getState().user?.id === owner)
        if (generation.current !== operation || useAuthStore.getState().user?.id !== owner) return
        setUploaded(true)
        onUploaded(evidence)
      }
    } catch (e) {
      if (generation.current === operation) setError(plainApiError(e, 'Image upload did not finish. Retry the upload.'))
    } finally {
      if (generation.current === operation) {
        setBusy(false)
        onBusyChange(false)
      }
    }
  }
  async function select(source: 'photos' | 'files') {
    if (busy || disabled || selecting.current) return
    setError(null)
    const owner = userId,
      started = generation.current
    if (!owner) return
    selecting.current = true
    let protectedSession = false,
      draftId: string | undefined
    setBusy(true)
    onBusyChange(true)
    try {
      const draft = await beginEvidenceDraft(owner, roomId, draftFields?.score ?? '', draftFields?.link ?? '')
      draftId = draft.id
      activeDraft.current = draft.id
      const cancelSelection = async () => {
        if (uploadedEvidence)
          await saveEvidenceDraftImage(draft.id, uploadedEvidence, () => useAuthStore.getState().user?.id === owner)
        else await clearEvidenceDraft(draft.id)
      }
      if (useAuthStore.getState().user?.id !== owner || started !== generation.current) return
      if (Platform.OS === 'android') {
        if (!NativeModules.SurgeWalletSession?.beginEvidence)
          throw Error('Update Skillsroom before choosing result evidence.')
        await NativeModules.SurgeWalletSession.beginEvidence(roomId)
        protectedSession = true
      }
      let uri: string, name: string | undefined, mime: string | undefined, size: number | undefined
      if (source === 'photos') {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsMultipleSelection: false,
          quality: 1,
        })
        if (result.canceled) {
          await cancelSelection()
          return
        }
        const asset = result.assets[0]
        if (!asset) return
        uri = asset.uri
        name = asset.fileName ?? undefined
        mime = asset.mimeType ?? undefined
        size = asset.fileSize
      } else {
        const result = await DocumentPicker.getDocumentAsync({
          type: ['image/jpeg', 'image/png', 'image/webp'],
          copyToCacheDirectory: true,
          multiple: false,
        })
        if (result.canceled) {
          await cancelSelection()
          return
        }
        const asset = result.assets[0]
        if (!asset) return
        uri = asset.uri
        name = asset.name
        mime = asset.mimeType
        size = asset.size
      }
      if (useAuthStore.getState().user?.id !== owner || started !== generation.current) return
      mime = mime === 'image/jpg' ? 'image/jpeg' : mime
      if (!mime) {
        const ext = (name ?? uri).split('.').pop()?.toLowerCase()
        mime =
          ext === 'jpg' || ext === 'jpeg'
            ? 'image/jpeg'
            : ext === 'png'
              ? 'image/png'
              : ext === 'webp'
                ? 'image/webp'
                : undefined
      }
      if (!mime || !['image/jpeg', 'image/png', 'image/webp'].includes(mime))
        throw new Error('Choose a JPG, PNG, or WEBP image.')
      if (!size) {
        const info = await FileSystem.getInfoAsync(uri)
        size = info.exists ? info.size : undefined
      }
      if (!size || size > 8 * 1024 * 1024) throw new Error('Choose an image smaller than 8 MB.')
      await upload({ uri, name, mime: mime as EvidenceMimeType, size }, draftId)
    } catch (e) {
      if (useAuthStore.getState().user?.id === owner && started === generation.current)
        setError(plainApiError(e, 'Could not open the image picker.'))
    } finally {
      selecting.current = false
      if (protectedSession) await NativeModules.SurgeWalletSession.end().catch(() => {})
      if (started === generation.current && useAuthStore.getState().user?.id === owner) {
        setBusy(false)
        onBusyChange(false)
      }
    }
  }
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Image evidence (required)</Text>
      <View style={styles.actions}>
        <AppButton
          style={styles.button}
          variant="secondary"
          disabled={disabled || busy}
          onPress={() => void select('photos')}
        >
          Photos
        </AppButton>
        <AppButton
          style={styles.button}
          variant="secondary"
          disabled={disabled || busy}
          onPress={() => void select('files')}
        >
          Files
        </AppButton>
      </View>
      {picked ? (
        <Image
          accessibilityLabel="Selected image evidence"
          source={{ uri: picked.uri }}
          style={styles.preview}
          resizeMode="contain"
        />
      ) : uploadedEvidence ? (
        <EvidenceImage uri={uploadedEvidence.url} />
      ) : null}
      {busy ? (
        <Text style={styles.copy}>Uploading image…</Text>
      ) : uploaded || uploadedEvidence ? (
        <Text style={styles.success}>Image uploaded and ready to submit.</Text>
      ) : null}
      {error ? (
        <>
          <FormNotice tone="error" message={error} />
          {picked && !busy ? (
            <AppButton variant="secondary" onPress={() => void upload(picked)}>
              Retry image upload
            </AppButton>
          ) : null}
        </>
      ) : null}
    </View>
  )
}
const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  label: { fontWeight: '800', color: colors.ink },
  actions: { flexDirection: 'row', gap: spacing.sm },
  button: { flex: 1 },
  preview: { width: '100%', height: 220 },
  copy: { color: colors.muted },
  success: { color: colors.greenDark, fontWeight: '700' },
})
