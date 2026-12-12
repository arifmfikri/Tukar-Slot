import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, errorMessage, type Concert, type Session } from './api'

export function useSource<T>(path: string) {
  const generation = useRef(0)
  const [value, setValue] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const set = useCallback((value: T | undefined) => {
    generation.current++
    setValue(value)
    setError('')
    setLoading(false)
  }, [])

  const refresh = useCallback(async () => {
    const request = ++generation.current
    setLoading(true)
    try {
      const next = await api<T>(path)
      if (generation.current === request) {
        setValue(next)
        setError('')
      }
    } catch (error) {
      if (generation.current === request) setError(errorMessage(error))
    } finally {
      if (generation.current === request) setLoading(false)
    }
  }, [path])

  useEffect(() => {
    void refresh()
    return () => { generation.current++ }
  }, [refresh])

  return { value, error, loading, set, refresh }
}

const SessionContext = createContext<ReturnType<typeof useSource<Session | null>> | null>(null)
const CatalogContext = createContext<ReturnType<typeof useSource<Concert[]>> | null>(null)

export function AppData({ children }: { children: ReactNode }) {
  const session = useSource<Session | null>('/session')
  const catalog = useSource<Concert[]>('/events')
  return <SessionContext.Provider value={session}>
    <CatalogContext.Provider value={catalog}>{children}</CatalogContext.Provider>
  </SessionContext.Provider>
}

export const useSession = () => useContext(SessionContext)!
export const useCatalog = () => useContext(CatalogContext)!
