import { useState, useEffect } from 'react'

export interface User {
  id: string
  email: string
  name?: string
  role?: string
}

export interface SyncState {
  v: string
  jobs?: any[]
  creators?: any[]
  accounts?: any
  ai?: any
  unread?: number
}

export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    credentials: 'include',
    ...options,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error(err.detail || err.error || `HTTP ${res.status}`)
  }
  return res.json()
}

export function useSync(): SyncState | null {
  const [syncState, setSyncState] = useState<SyncState | null>(null)
  useEffect(() => {
    let active = true
    const poll = async () => {
      try {
        const data = await apiFetch<SyncState>('/api/sync')
        if (active) setSyncState(data)
      } catch {
        // silent retry on network blip
      }
      if (active) setTimeout(poll, 3000)
    }
    queueMicrotask(poll)
    return () => { active = false }
  }, [])
  return syncState
}
