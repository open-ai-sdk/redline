import { createRoute, useNavigate } from '@tanstack/solid-router'
import { createSignal, Show } from 'solid-js'
import { useRedlineApp } from '../api/context'
import { ApiHttpError } from '../api/types'
import { rootRoute } from './__root'

function LoginScreen() {
  const app = useRedlineApp()
  const navigate = useNavigate()
  const [username, setUsername] = createSignal('')
  const [password, setPassword] = createSignal('')
  const [submitting, setSubmitting] = createSignal(false)
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null)
  const [throttled, setThrottled] = createSignal(false)

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setThrottled(false)
    setSubmitting(true)
    try {
      const session = await app.api.login(username(), password())
      app.setSession(session)
      void navigate({ to: '/projects' })
    } catch (err) {
      if (err instanceof ApiHttpError) {
        if (err.status === 429) {
          setThrottled(true)
          setErrorMsg(err.message)
        } else if (err.status === 0) {
          setErrorMsg('Redline server is unreachable. Check your connection and retry.')
        } else {
          setErrorMsg(err.message)
        }
      } else {
        setErrorMsg('Sign-in failed.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div class="mx-auto my-12 max-w-[440px]">
      <div class="kicker">Operator Access</div>
      <div class="card card-accent p-7">
        <div class="mb-6 border-b border-rule pb-4">
          <h1 class="display-title text-[30px]">Sign in to Redline</h1>
          <p class="mt-2 mb-0 text-ink-2 text-xs leading-relaxed">
            Local account authentication via HttpOnly SameSite=Strict session cookies and
            constant-time CSRF verification.
          </p>
        </div>

        <Show when={errorMsg()}>
          {(msg) => (
            <div
              class={throttled() ? 'banner-warn' : 'banner-error'}
              role="alert"
              data-testid="login-error-banner"
            >
              <strong>{throttled() ? 'Rate limit active (HTTP 429): ' : 'Sign-in error: '}</strong>
              <span>{msg()}</span>
            </div>
          )}
        </Show>

        <form class="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <div>
            <label
              for="login-username"
              class="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2"
            >
              Username
            </label>
            <input
              id="login-username"
              class="input w-full"
              type="text"
              autocomplete="username"
              placeholder="operator"
              required
              value={username()}
              onInput={(e) => setUsername(e.currentTarget.value)}
            />
          </div>

          <div>
            <label
              for="login-password"
              class="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2"
            >
              Password
            </label>
            <input
              id="login-password"
              class="input w-full"
              type="password"
              autocomplete="current-password"
              placeholder="••••••••••••"
              required
              value={password()}
              onInput={(e) => setPassword(e.currentTarget.value)}
            />
          </div>

          <button
            type="submit"
            class="btn btn-primary w-full py-2.5 mt-2"
            disabled={submitting()}
          >
            {submitting() ? 'Authenticating…' : 'Sign in'}
          </button>
        </form>

        <div class="mt-5 flex items-center justify-between border-t border-rule pt-3 text-[11px] uppercase tracking-[0.08em] text-ink-3">
          <span>ARGON2ID · CSRF</span>
          <span class="text-crimson-bright">ZERO WEBHOOKS</span>
        </div>
      </div>
    </div>
  )
}

export const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginScreen,
})
