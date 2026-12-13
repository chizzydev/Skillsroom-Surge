import { env } from '../config/env'
import { clearStoredTokens, getStoredTokens, setStoredTokens } from './session'

type ApiEnvelope<T> = {
  ok?: boolean
  data?: T
  error?: { message?: string; code?: string }
  message?: string
}

type ApiRequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  headers?: Record<string, string>
  auth?: boolean
  retryOnAuth?: boolean
  signal?: AbortSignal
  expectedAccessToken?: string
}

let authFailureHandler: (() => void) | null = null
let activeRefreshRequest: Promise<string | null> | null = null

export async function boundedApiFetch(input: string, options: RequestInit = {}, timeoutMs = 20000) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (options.signal?.aborted) cancel()
  else options.signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, timeoutMs)
  try {
    return await fetch(input, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', cancel)
  }
}

export function setAuthFailureHandler(handler: (() => void) | null) {
  authFailureHandler = handler
}

export class ApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

function unwrap<T>(payload: ApiEnvelope<T> | T): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as ApiEnvelope<T>).data as T
  }
  return payload as T
}

// An ownership fence only; the server still authenticates every token.
function tokenSession(token: string | null) {
  if (!token || token.length > 16384) return null
  try {
    const part = token.split('.')[1]
    if (!part || !/^[A-Za-z0-9_-]+$/.test(part)) return null
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    let bits = 0,
      value = 0,
      json = ''
    for (const char of part) {
      value = (value << 6) | alphabet.indexOf(char)
      bits += 6
      if (bits >= 8) {
        bits -= 8
        json += String.fromCharCode((value >>> bits) & 255)
        value &= (1 << bits) - 1
      }
    }
    const payload = JSON.parse(json)
    return typeof payload?.sub === 'string' && payload.sub
      ? JSON.stringify([payload.iss ?? '', payload.sub, payload.sid ?? payload.auth_time ?? null])
      : null
  } catch {
    return null
  }
}
export function sameSession(a: string | null, b: string | null) {
  const key = tokenSession(a)
  return key !== null && key === tokenSession(b)
}

async function requestFreshAccessToken() {
  const { refreshToken } = await getStoredTokens()
  if (!refreshToken) return null

  let response: Response
  try {
    response = await boundedApiFetch(`${env.apiBaseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Skillsroom-Client': 'mobile',
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    })
  } catch {
    throw new ApiError(
      'Skillsroom is not reachable right now. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
    )
  }

  if (!response.ok) {
    const contentType = response.headers.get('content-type') ?? ''
    const payload = contentType.includes('application/json') ? await response.json() : null
    const message =
      payload?.error?.message ?? payload?.message ?? 'Skillsroom could not refresh your session right now. Try again.'

    if (response.status !== 401 && response.status !== 403) {
      throw new ApiError(message, response.status, payload?.error?.code)
    }

    if ((await getStoredTokens()).refreshToken !== refreshToken) return null
    await clearStoredTokens()
    return null
  }

  const payload = unwrap<{
    access_token?: string
    refresh_token?: string
    accessToken?: string
    refreshToken?: string
  }>(await response.json())
  const accessToken = payload.access_token ?? payload.accessToken ?? null
  const nextRefreshToken = payload.refresh_token ?? payload.refreshToken ?? refreshToken

  if ((await getStoredTokens()).refreshToken !== refreshToken) return null
  await setStoredTokens(accessToken, nextRefreshToken)
  return accessToken
}

export async function refreshAccessToken() {
  if (activeRefreshRequest) return activeRefreshRequest

  activeRefreshRequest = requestFreshAccessToken().finally(() => {
    activeRefreshRequest = null
  })

  return activeRefreshRequest
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers: extraHeaders = {}, auth = true, retryOnAuth = true } = options
  const { accessToken } = await getStoredTokens()
  if (
    auth &&
    options.expectedAccessToken &&
    accessToken !== options.expectedAccessToken &&
    !sameSession(accessToken, options.expectedAccessToken)
  )
    throw new ApiError('Your account changed while this request was pending.', 409, 'AUTH_ACCOUNT_CHANGED')

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Skillsroom-Client': 'mobile',
    ...extraHeaders,
  }
  if (body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`

  let response: Response
  try {
    response = await boundedApiFetch(`${env.apiBaseUrl}${path}`, {
      method,
      signal: options.signal,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(
      'Skillsroom is not reachable right now. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
    )
  }

  if (response.status === 401 && auth) {
    const latest = (await getStoredTokens()).accessToken
    if (latest !== accessToken) {
      if (retryOnAuth && latest && sameSession(accessToken, latest))
        return apiRequest<T>(path, { ...options, retryOnAuth: false, expectedAccessToken: latest })
      throw new ApiError('Your session changed while this request was pending. Try again.', 409, 'AUTH_ACCOUNT_CHANGED')
    }
  }
  if (response.status === 401 && auth && retryOnAuth) {
    const nextAccessToken = await refreshAccessToken()
    if (nextAccessToken) {
      return apiRequest<T>(path, { ...options, retryOnAuth: false, expectedAccessToken: nextAccessToken })
    }
    const remaining = await getStoredTokens()
    if (!remaining.accessToken && !remaining.refreshToken) authFailureHandler?.()
  }

  const contentType = response.headers.get('content-type') ?? ''
  const payload = contentType.includes('application/json') ? await response.json() : null

  if (!response.ok) {
    if (response.status === 401 && auth && (await getStoredTokens()).accessToken === accessToken) {
      authFailureHandler?.()
    }

    const message =
      payload?.error?.message ??
      payload?.message ??
      (response.status === 403 ? 'You do not have permission to do that yet.' : 'Something went wrong.')
    throw new ApiError(message, response.status, payload?.error?.code)
  }

  return unwrap<T>(payload)
}
