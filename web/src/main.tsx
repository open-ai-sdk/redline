import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { RouterProvider } from '@tanstack/solid-router'
import { render } from 'solid-js/web'
import { RedlineProvider } from './api/context'
import { HttpRedlineClient } from './api/http'
import { MockRedlineClient } from './api/mock'
import { createRedlineRouter } from './router'
import './styles.css'

const useMock = import.meta.env.VITE_REDLINE_MOCK === 'true'
const router = createRedlineRouter()

const api = useMock
  ? new MockRedlineClient()
  : new HttpRedlineClient({
      onUnauthorized: () => {
        void router.navigate({ to: '/login' })
      },
    })

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
})

const rootEl = document.getElementById('root')
if (rootEl) {
  render(
    () => (
      <QueryClientProvider client={queryClient}>
        <RedlineProvider api={api}>
          <RouterProvider router={router} />
        </RedlineProvider>
      </QueryClientProvider>
    ),
    rootEl,
  )
}
