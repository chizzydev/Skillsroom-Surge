import { useQuery } from '@tanstack/react-query'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useAuthStore } from '../../store/auth-store'

export function useClock() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return now
}
export function useLiveNetwork<T>(key: string, load: () => Promise<T>, suffix = '') {
  const userId = useAuthStore((s) => s.user?.id)
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(AppState.currentState === 'active')
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  useEffect(() => {
    const s = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => s.remove()
  }, [])
  return useQuery({
    queryKey: ['network', key, userId, suffix],
    queryFn: load,
    enabled: Boolean(userId && focused && active),
    refetchInterval: 15000,
    staleTime: 5000,
    retry: 1,
  })
}
export function remaining(expires: string, now: number) {
  const seconds = Math.max(0, Math.floor((Date.parse(expires) - now) / 1000))
  return Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Expired'
}
export function exactSol(lamports: string) {
  if (!/^\d+$/.test(lamports)) return 'Unavailable'
  const value = BigInt(lamports)
  return `${value / 1000000000n}.${String(value % 1000000000n).padStart(9, '0')}`
}
