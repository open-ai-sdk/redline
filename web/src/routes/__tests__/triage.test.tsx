import { fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/solid-router'
import { describe, expect, it, vi } from 'vitest'
import { RedlineProvider } from '../../api/context'
import { HttpRedlineClient } from '../../api/http'
import { MockRedlineClient } from '../../api/mock'
import { ApiHttpError, CSRF_HEADER_NAME, type IssueDetail, type SessionMe } from '../../api/types'
import { createRedlineRouter } from '../../router'

function renderWithRouter(
  initialUrl: string,
  mockClient: MockRedlineClient,
  initialSession: SessionMe,
) {
  const history = createMemoryHistory({ initialEntries: [initialUrl] })
  const router = createRedlineRouter(history)
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

  const view = render(() => (
    <QueryClientProvider client={queryClient}>
      <RedlineProvider api={mockClient} initialSession={initialSession} skipAutoLoad>
        <RouterProvider router={router} />
      </RedlineProvider>
    </QueryClientProvider>
  ))

  return { ...view, router, history }
}

describe('Phase 5 SolidJS + TanStack Router triage, deep-links, RBAC, CSRF, and XSS escaping', () => {
  it('opens exact filtered PR issue view from GitHub deep-link /projects/1/issues?pr=42&newOnly=true&severity=blocker and renders cross-file taint', async () => {
    const client = new MockRedlineClient()
    const adminSession: SessionMe = {
      username: 'admin',
      role: 'admin',
      csrf_token: 'csrf_test_123',
    }

    const { history } = renderWithRouter(
      '/projects/1/issues?pr=42&newOnly=true&severity=blocker',
      client,
      adminSession,
    )

    // Only issue #101 (`is_new: true`, `severity: blocker`, `pr: 42`) matches; non-new minor #102 is filtered out!
    await waitFor(() => {
      expect(screen.getByTestId('issue-row-101')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('issue-row-102')).toBeNull()
    expect(history.location.search).toContain('pr=42')
    expect(history.location.search).toContain('newOnly=true')
    expect(history.location.search).toContain('severity=blocker')

    // Cross-file taint viewer displays hops across `src/routes/orders.ts` -> `src/db/queries.ts` -> `src/routes/orders.ts`
    expect(screen.getByTestId('taint-path-viewer')).toBeInTheDocument()
    expect(screen.getAllByText('cross-file hop').length).toBe(2)

    // Manual triage actions exclude server-managed `fixed`
    expect(screen.queryByTestId('triage-btn-fixed')).toBeNull()

    // Marking issue #101 as `false_positive` clears the violation; the scan itself stays partial
    fireEvent.click(screen.getByTestId('triage-btn-false_positive'))
    await waitFor(() => {
      expect(screen.getByTestId('updated-gate-status')).toHaveTextContent('Updated Gate: partial')
    })
  })

  it('escapes <script>alert(1)</script> in issue message, snippet, and taint hops strictly as literal text (zero innerHTML)', async () => {
    const xssPayload = '<script>alert(1)</script><img src=x onerror=alert(2)>'
    const hostileIssue: IssueDetail = {
      id: 999,
      fingerprint: '9999999999999999999999999999999999999999999999999999999999999999',
      rule_id: 'js/xss-sink',
      severity: 'blocker',
      category: 'vulnerability',
      status: 'open',
      reason: null,
      assignee: null,
      message: `Hostile message: ${xssPayload}`,
      path: 'src/xss.tsx',
      line: 1,
      col: 1,
      end_line: 1,
      end_col: 25,
      effort_minutes: 15,
      is_new: true,
      snippet: {
        start_line: 1,
        lines: [`const html = "${xssPayload}";`],
        highlight_ranges: [{ line: 1, start_col: 15, end_col: 40 }],
        truncated: false,
      },
      taint_steps: [
        {
          file_path: 'src/xss.tsx',
          line: 1,
          col: 15,
          end_line: 1,
          end_col: 40,
          kind: 'sink',
          message: `Taint hop: ${xssPayload}`,
          snippet: {
            start_line: 1,
            lines: [xssPayload],
            highlight_ranges: [],
            truncated: false,
          },
        },
      ],
    }

    const client = new MockRedlineClient({ extraIssues: [hostileIssue] })
    const adminSession: SessionMe = {
      username: 'admin',
      role: 'admin',
      csrf_token: 'csrf_test_xss',
    }

    const { container } = renderWithRouter(
      '/projects/1/issues?rule=js/xss-sink',
      client,
      adminSession,
    )

    await waitFor(() => {
      expect(screen.getByTestId('detail-message')).toHaveTextContent(xssPayload)
    })

    // Zero injected <script> or <img> elements inside rendered container!
    expect(container.querySelectorAll('script').length).toBe(0)
    expect(container.querySelectorAll('img').length).toBe(0)
  })

  it('enforces read-only UI gating for member role on /settings and /rules (with split-PR warning banner)', async () => {
    const client = new MockRedlineClient()
    client.setSessionRole('member')
    const memberSession: SessionMe = {
      username: 'alice',
      role: 'member',
      csrf_token: 'csrf_member_456',
    }

    const { router } = renderWithRouter('/projects/1/settings', client, memberSession)

    await waitFor(() => {
      expect(screen.getByTestId('settings-readonly-notice')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('save-gate-btn')).toBeNull()
    expect(screen.queryByTestId('bind-repo-form')).toBeNull()
    expect(screen.queryByTestId('create-token-form')).toBeNull()

    await router.navigate({ to: '/projects/$projectId/rules', params: { projectId: '1' } })
    await waitFor(() => {
      expect(screen.getByTestId('split-pr-rules-warning')).toHaveTextContent('--pull-rules')
      expect(screen.getByTestId('rules-readonly-notice')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('admin-custom-toml-form')).toBeNull()
  })

  it('attaches X-Redline-CSRF header and same-origin credentials on every HttpRedlineClient mutation and surfaces HTTP 429 throttle guidance', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init: init ?? {} })

      if (url.endsWith('/api/v1/auth/login') && calls.length === 1) {
        return new Response(
          JSON.stringify({
            error: 'too_many_requests',
            message: 'too many failed sign-in attempts; retry after backoff',
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            username: 'admin',
            role: 'admin',
            csrf_token: 'live_csrf_secret_abc',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/issues/101')) {
        return new Response(
          JSON.stringify({
            issue_id: 101,
            status: 'confirmed',
            gate_state: 'failed',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(null, { status: 204 })
    }) as unknown as typeof fetch

    const httpClient = new HttpRedlineClient({ fetchImpl: fakeFetch })

    // 1. First login attempt hits HTTP 429 throttle
    await expect(httpClient.login('admin', 'bad')).rejects.toMatchObject({
      status: 429,
    } satisfies Partial<ApiHttpError>)

    // 2. Second login succeeds and caches CSRF token in memory (never localStorage)
    const me = await httpClient.login('admin', 'good')
    expect(me.csrf_token).toBe('live_csrf_secret_abc')

    // 3. Write mutations (`PATCH` triage, `PUT` gate, `DELETE` token) ALWAYS include `X-Redline-CSRF` + `same-origin`
    await httpClient.triageIssue('payments-api', 101, {
      status: 'confirmed',
      reason: 'investigating',
      assignee: 'admin',
      analysis_id: 15,
    })
    await httpClient.updateQualityGate('payments-api', [], true)
    await httpClient.revokeApiToken(3)

    const writeCalls = calls.slice(2)
    expect(writeCalls.length).toBe(3)
    for (const c of writeCalls) {
      expect(c.init.credentials).toBe('same-origin')
      const headers = c.init.headers as Record<string, string>
      expect(headers[CSRF_HEADER_NAME]).toBe('live_csrf_secret_abc')
    }
  })

  it('renders /login 429 backoff alert, /projects portfolio, /projects/1 partial gate, /pulls superseded state, and /dependencies unchecked badge', async () => {
    const client = new MockRedlineClient({ initialUser: null })
    const anonRouterHistory = createMemoryHistory({ initialEntries: ['/login'] })
    const router = createRedlineRouter(anonRouterHistory)
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(() => (
      <QueryClientProvider client={queryClient}>
        <RedlineProvider api={client} initialSession={null} skipAutoLoad>
          <RouterProvider router={router} />
        </RedlineProvider>
      </QueryClientProvider>
    ))

    await waitFor(() => {
      expect(screen.getByText('Sign in to Redline')).toBeInTheDocument()
    })
    fireEvent.input(screen.getByLabelText('Username'), { target: { value: 'throttled' } })
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'any' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => {
      expect(screen.getByTestId('login-error-banner')).toHaveTextContent('HTTP 429')
    })

    // Sign in as admin and traverse remaining routes
    fireEvent.input(screen.getByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => {
      expect(screen.getByText('Projects Portfolio')).toBeInTheDocument()
    })

    await router.navigate({ to: '/projects/$projectId', params: { projectId: '1' } })
    await waitFor(() => {
      expect(screen.getByTestId('partial-gate-banner')).toBeInTheDocument()
    })

    await router.navigate({ to: '/projects/$projectId/pulls', params: { projectId: '1' } })
    await waitFor(() => {
      expect(screen.getByTestId('pulls-table')).toHaveTextContent('superseded')
    })
    // A partial scan with a violation shows both facts and why a condition was skipped.
    const diagnostics = screen.getByTestId('pull-diagnostics-15')
    expect(diagnostics).toHaveTextContent('partial (2 incomplete files')
    expect(diagnostics).toHaveTextContent('new_vulnerabilities > 0: violated, observed 1')
    expect(diagnostics).toHaveTextContent('new_coverage < 80%: not evaluated, no usable coverage report')
    expect(diagnostics).toHaveTextContent('Coverage: missing (report paths match no scanned file)')
    // A head without a report is an error, never a zero-issue result.
    expect(screen.getByTestId('pulls-table')).toHaveTextContent('No result: the scan produced no report')
    expect(screen.queryByTestId('pull-diagnostics-13')).toBeNull()

    await router.navigate({
      to: '/projects/$projectId/dependencies',
      params: { projectId: '1' },
    })
    await waitFor(() => {
      expect(screen.getByTestId('dependencies-table')).toHaveTextContent('unchecked')
    })
  })
})
