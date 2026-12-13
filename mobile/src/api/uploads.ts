import * as FileSystem from 'expo-file-system/legacy'
import { env } from '../config/env'
import { getStoredTokens } from './session'
import { apiRequest, ApiError, refreshAccessToken, sameSession } from './client'

export type EvidenceUploadContextType = 'match_room' | 'tournament' | 'wallet'
export type EvidenceMimeType =
  'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4' | 'video/webm' | 'video/quicktime'

export type UploadedEvidence = {
  file_name: string
  url: string
  context_type: EvidenceUploadContextType
  context_id: string
  evidence_type: 'screenshot' | 'video'
  mime_type: EvidenceMimeType
  byte_size: number
  sha256: string
}

type InitiateUploadResponse = {
  upload: {
    id: string
    status: 'initiated'
    method: 'PUT'
    upload_url: string
    expires_at: string
    max_bytes: number
    mime_type: EvidenceMimeType
  }
}

type CompleteUploadResponse = {
  upload: {
    id: string
    status: 'completed'
  }
  evidence: UploadedEvidence
}

function absoluteApiUrl(pathOrUrl: string) {
  if (!/^\/evidence\/uploads\/[0-9a-f-]+\/content$/i.test(pathOrUrl))
    throw new Error('Invalid evidence upload destination.')
  return `${env.apiBaseUrl}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`
}

function parseUploadError(status: number, body?: string | null) {
  if (!body) return 'Could not upload this file.'
  try {
    const payload = JSON.parse(body) as { error?: { message?: string }; message?: string }
    return payload.error?.message ?? payload.message ?? 'Could not upload this file.'
  } catch {
    return status >= 500 ? 'Skillsroom could not store this file right now.' : 'Could not upload this file.'
  }
}

export async function uploadEvidenceFile(input: {
  context_type: EvidenceUploadContextType
  context_id: string
  uri: string
  mime_type: EvidenceMimeType
  original_name?: string
  byte_size?: number
}) {
  const initialToken = (await getStoredTokens()).accessToken
  if (!initialToken) throw new ApiError('Sign in again before uploading evidence.', 401, 'AUTH_REQUIRED')
  const checkOwner = (token: string | null) => {
    if (!token || (token !== initialToken && !sameSession(token, initialToken)))
      throw new ApiError('Your account changed while this upload was pending.', 409, 'AUTH_ACCOUNT_CHANGED')
    return token
  }
  const initiated = await apiRequest<InitiateUploadResponse>('/evidence/uploads', {
    method: 'POST',
    expectedAccessToken: initialToken,
    body: {
      context_type: input.context_type,
      context_id: input.context_id,
      original_name: input.original_name,
      mime_type: input.mime_type,
      byte_size: input.byte_size,
    },
  })

  const { accessToken } = await getStoredTokens()
  checkOwner(accessToken)

  const send = async (token: string) => {
    const task = FileSystem.createUploadTask(absoluteApiUrl(initiated.upload.upload_url), input.uri, {
      httpMethod: 'PUT',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'X-Skillsroom-Client': 'mobile',
      },
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        void task.cancelAsync().catch(() => {})
        reject(new ApiError('Upload timed out. Your earlier proof is kept; check your connection and retry.', 0, 'UPLOAD_TIMEOUT'))
      }, 45000)
    })
    try {
      const result = await Promise.race([task.uploadAsync(), deadline])
      if (!result) throw new ApiError('Upload was cancelled. You can choose the image again.', 0, 'UPLOAD_CANCELLED')
      return result
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  let uploadResult = await send(checkOwner(accessToken))
  if (uploadResult.status === 401) {
    checkOwner((await getStoredTokens()).accessToken)
    const refreshed = await refreshAccessToken()
    if (refreshed) uploadResult = await send(checkOwner(refreshed))
  }

  if (uploadResult.status < 200 || uploadResult.status >= 300) {
    throw new ApiError(parseUploadError(uploadResult.status, uploadResult.body), uploadResult.status)
  }

  const completed = await apiRequest<CompleteUploadResponse>(`/evidence/uploads/${initiated.upload.id}/complete`, {
    method: 'POST',
    expectedAccessToken: initialToken,
    body: {},
  })

  return completed.evidence
}
