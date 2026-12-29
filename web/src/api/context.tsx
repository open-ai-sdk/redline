import {
  type Accessor,
  createContext,
  createSignal,
  type JSX,
  onMount,
  useContext,
} from 'solid-js'
import type { GateState, RedlineApiClient, SessionMe } from './types'

export interface RedlineAppContextValue {
  api: RedlineApiClient
  session: Accessor<SessionMe | null>
  sessionLoaded: Accessor<boolean>
  isAdmin: Accessor<boolean>
  setSession: (next: SessionMe | null) => void
  refreshSession: () => Promise<SessionMe | null>
}

const RedlineAppContext = createContext<RedlineAppContextValue>()

export interface RedlineProviderProps {
  api: RedlineApiClient
  initialSession?: SessionMe | null
  skipAutoLoad?: boolean
  children: JSX.Element
}

export function RedlineProvider(props: RedlineProviderProps) {
  const [session, setSessionSignal] = createSignal<SessionMe | null>(
    props.initialSession ?? null,
  )
  const [sessionLoaded, setSessionLoaded] = createSignal<boolean>(
    props.initialSession !== undefined || Boolean(props.skipAutoLoad),
  )

  const setSession = (next: SessionMe | null) => {
    if (next) {
      props.api.setCsrfToken(next.csrf_token)
    } else {
      props.api.setCsrfToken('')
    }
    setSessionSignal(next)
    setSessionLoaded(true)
  }

  const refreshSession = async (): Promise<SessionMe | null> => {
    try {
      const me = await props.api.me()
      setSession(me)
      return me
    } catch {
      setSession(null)
      return null
    }
  }

  onMount(() => {
    if (!props.skipAutoLoad && props.initialSession === undefined) {
      void refreshSession()
    }
  })

  const isAdmin = () => session()?.role === 'admin'

  const ctx: RedlineAppContextValue = {
    api: props.api,
    session,
    sessionLoaded,
    isAdmin,
    setSession,
    refreshSession,
  }

  return (
    <RedlineAppContext.Provider value={ctx}>
      {props.children}
    </RedlineAppContext.Provider>
  )
}

export function useRedlineApp(): RedlineAppContextValue {
  const ctx = useContext(RedlineAppContext)
  if (!ctx) {
    throw new Error('useRedlineApp must be used inside <RedlineProvider>')
  }
  return ctx
}

export function gateBadgeClass(state: GateState): string {
  if (state === 'passed') return 'badge badge-ok'
  if (state === 'partial') return 'badge badge-warn'
  if (state === 'error') return 'badge badge-neutral'
  return 'badge badge-crit'
}
