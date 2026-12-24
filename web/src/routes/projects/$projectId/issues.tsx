import { useMutation, useQuery, useQueryClient } from '@tanstack/solid-query'
import { createRoute, useNavigate } from '@tanstack/solid-router'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { gateBadgeClass, useRedlineApp } from '../../../api/context'
import {
  CATEGORY_VALUES,
  type GateState,
  ISSUE_STATUS_VALUES,
  type IssueDetail,
  type IssueFilterSearch,
  LANG_VALUES,
  MANUAL_TRIAGE_STATUS_VALUES,
  type ManualTriageStatus,
  SEVERITY_VALUES,
  validateIssueSearch,
} from '../../../api/types'
import { CodeSnippet } from '../../../components/CodeSnippet'
import { TaintPathViewer } from '../../../components/TaintPathViewer'
import { rootRoute } from '../../__root'

function severityBadgeClass(sev: string): string {
  if (sev === 'blocker' || sev === 'critical') return 'badge badge-crit'
  if (sev === 'major') return 'badge badge-warn'
  return 'badge badge-info'
}

function ProjectIssuesPage() {
  const app = useRedlineApp()
  const queryClient = useQueryClient()
  const params = projectIssuesRoute.useParams()
  const search = projectIssuesRoute.useSearch()
  const navigate = useNavigate()

  const [selectedId, setSelectedId] = createSignal<number | null>(null)
  const [triageReason, setTriageReason] = createSignal('')
  const [lastUpdatedGate, setLastUpdatedGate] = createSignal<GateState | null>(null)
  const [triageError, setTriageError] = createSignal<string | null>(null)

  const issuesQuery = useQuery(() => ({
    queryKey: ['project-issues', params().projectId, search()],
    queryFn: () => app.api.listProjectIssues(params().projectId, search()),
  }))

  const selectedIssue = createMemo<IssueDetail | null>(() => {
    const list = issuesQuery.data ?? []
    if (list.length === 0) return null
    const id = selectedId()
    if (id !== null) {
      const match = list.find((i) => i.id === id)
      if (match) return match
    }
    return list[0] ?? null
  })

  const updateSearch = (patch: Partial<IssueFilterSearch>) => {
    const nextRaw: Record<string, unknown> = { ...search(), ...patch }
    for (const [k, v] of Object.entries(nextRaw)) {
      if (v === undefined || v === '') {
        delete nextRaw[k]
      }
    }
    const clean = validateIssueSearch(nextRaw)
    void navigate({
      to: '/projects/$projectId/issues',
      params: { projectId: params().projectId },
      search: clean,
    })
  }

  const triageMutation = useMutation(() => ({
    mutationFn: (args: { issueId: number; status: ManualTriageStatus }) =>
      app.api.triageIssue(params().projectId, args.issueId, {
        status: args.status,
        reason: triageReason().trim() || null,
        assignee: null,
        analysis_id: null,
      }),
    onSuccess: async (resp) => {
      setTriageError(null)
      setLastUpdatedGate(resp.gate_state)
      await queryClient.invalidateQueries({
        queryKey: ['project-issues', params().projectId],
      })
      await queryClient.invalidateQueries({
        queryKey: ['project-pulls', params().projectId],
      })
    },
    onError: (err) => {
      setTriageError(err instanceof Error ? err.message : 'Triage update failed')
    },
  }))

  return (
    <div>
      <div
        style={{
          display: 'flex',
          'justify-content': 'space-between',
          'align-items': 'center',
          'margin-bottom': '12px',
          'flex-wrap': 'wrap',
          gap: '8px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, 'font-size': '21px' }}>
            Issues
            <Show when={search().pr !== undefined}>
              {(prNum) => (
                <span class="badge badge-info" style={{ 'margin-left': '10px' }}>
                  PR #{prNum()}
                </span>
              )}
            </Show>
          </h1>
          <div style={{ color: 'var(--text-1)', 'font-size': '12px' }}>
            URL-synced deep-link filter state · Escaped source snippets & cross-file taint flows
          </div>
        </div>

        <Show when={lastUpdatedGate()}>
          {(gate) => (
            <div data-testid="updated-gate-status">
              <span class={gateBadgeClass(gate())}>Updated Gate: {gate()}</span>
            </div>
          )}
        </Show>
      </div>

      {/* URL-backed filter controls */}
      <div class="card">
        <div class="filters-bar" data-testid="issue-filters-bar">
          <label style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}>
            <input
              type="checkbox"
              checked={Boolean(search().newOnly)}
              onChange={(e) =>
                updateSearch({ newOnly: e.currentTarget.checked ? true : undefined })
              }
            />
            <span>New code only</span>
          </label>

          <select
            aria-label="Filter by severity"
            class="select"
            value={search().severity ?? ''}
            onChange={(e) =>
              updateSearch({
                severity: (e.currentTarget.value || undefined) as IssueFilterSearch['severity'],
              })
            }
          >
            <option value="">All severities</option>
            <For each={[...SEVERITY_VALUES]}>
              {(sev) => <option value={sev}>{sev}</option>}
            </For>
          </select>

          <select
            aria-label="Filter by category"
            class="select"
            value={search().type ?? ''}
            onChange={(e) =>
              updateSearch({
                type: (e.currentTarget.value || undefined) as IssueFilterSearch['type'],
              })
            }
          >
            <option value="">All categories</option>
            <For each={[...CATEGORY_VALUES]}>
              {(cat) => <option value={cat}>{cat}</option>}
            </For>
          </select>

          <select
            aria-label="Filter by status"
            class="select"
            value={search().status ?? ''}
            onChange={(e) =>
              updateSearch({
                status: (e.currentTarget.value || undefined) as IssueFilterSearch['status'],
              })
            }
          >
            <option value="">All statuses</option>
            <For each={[...ISSUE_STATUS_VALUES]}>
              {(st) => <option value={st}>{st}</option>}
            </For>
          </select>

          <select
            aria-label="Filter by language"
            class="select"
            value={search().lang ?? ''}
            onChange={(e) =>
              updateSearch({
                lang: (e.currentTarget.value || undefined) as IssueFilterSearch['lang'],
              })
            }
          >
            <option value="">All languages</option>
            <For each={[...LANG_VALUES]}>
              {(l) => <option value={l}>{l}</option>}
            </For>
          </select>

          <input
            aria-label="Filter by PR number"
            class="input"
            style={{ width: '105px' }}
            type="number"
            min="1"
            placeholder="PR #"
            value={search().pr !== undefined ? String(search().pr) : ''}
            onInput={(e) => {
              const v = e.currentTarget.value
              updateSearch({ pr: v ? Number(v) : undefined })
            }}
          />

          <input
            aria-label="Search issues"
            class="input"
            placeholder="Search rule, path, message…"
            value={search().search ?? ''}
            onInput={(e) => updateSearch({ search: e.currentTarget.value || undefined })}
          />
        </div>
      </div>

      <Show when={triageError()}>
        {(msg) => <div class="banner-error">{msg()}</div>}
      </Show>

      <div class="split-pane">
        {/* Left pane: filtered issue list */}
        <div class="card">
          <Show
            when={(issuesQuery.data ?? []).length > 0}
            fallback={
              <div style={{ color: 'var(--text-1)', padding: '14px 4px' }}>
                {issuesQuery.isLoading
                  ? 'Loading issues…'
                  : 'No issues match the active URL filter criteria.'}
              </div>
            }
          >
            <table class="data-table" data-testid="issues-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Rule & Message</th>
                  <th>Location</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <For each={issuesQuery.data ?? []}>
                  {(iss) => (
                    <tr
                      style={{
                        cursor: 'pointer',
                        background:
                          selectedIssue()?.id === iss.id ? 'var(--bg-2)' : 'transparent',
                      }}
                      onClick={() => setSelectedId(iss.id)}
                      data-testid={`issue-row-${iss.id}`}
                    >
                      <td>
                        <span class={severityBadgeClass(iss.severity)}>{iss.severity}</span>
                        <Show when={iss.is_new}>
                          <div style={{ 'font-size': '11px', color: 'var(--info)', 'margin-top': '3px' }}>
                            new code
                          </div>
                        </Show>
                      </td>
                      <td>
                        <div class="mono" style={{ 'font-size': '12px', color: 'var(--text-1)' }}>
                          {iss.rule_id} · {iss.category}
                        </div>
                        <div style={{ 'margin-top': '2px' }}>{iss.message}</div>
                      </td>
                      <td class="mono" style={{ 'font-size': '12px' }}>
                        {iss.path}:{iss.line}
                      </td>
                      <td>
                        <span class="badge badge-neutral">{iss.status}</span>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Show>
        </div>

        {/* Right pane: issue detail drawer with manual 4-state triage, snippet, & cross-file taint */}
        <Show when={selectedIssue()}>
          {(iss) => (
            <aside class="card" data-testid="issue-detail-drawer">
              <div
                style={{
                  display: 'flex',
                  'justify-content': 'space-between',
                  'align-items': 'center',
                  gap: '8px',
                  'flex-wrap': 'wrap',
                }}
              >
                <span class="mono" style={{ 'font-weight': '700' }}>
                  {iss().rule_id}
                </span>
                <span class="badge badge-neutral" data-testid="detail-issue-status">
                  Status: {iss().status}
                </span>
              </div>

              <p style={{ margin: '8px 0', color: 'var(--text-0)' }} data-testid="detail-message">
                {iss().message}
              </p>

              <div class="mono" style={{ 'font-size': '12px', color: 'var(--text-1)' }}>
                {iss().path}:{iss().line}:{iss().col} · Effort: {iss().effort_minutes}m
              </div>

              <CodeSnippet snippet={iss().snippet} filePath={iss().path} />

              <TaintPathViewer steps={iss().taint_steps} />

              <div
                style={{
                  'margin-top': '16px',
                  'padding-top': '12px',
                  'border-top': '1px solid var(--border)',
                }}
              >
                <div style={{ 'font-weight': '600', 'margin-bottom': '8px', 'font-size': '13px' }}>
                  Triage Transition (fixed is server-managed on rescan)
                </div>
                <input
                  class="input"
                  style={{ width: '100%', 'margin-bottom': '8px' }}
                  placeholder="Optional audit reason (e.g. validated upstream)"
                  value={triageReason()}
                  onInput={(e) => setTriageReason(e.currentTarget.value)}
                />
                <div class="filters-bar" data-testid="manual-triage-actions">
                  <For each={[...MANUAL_TRIAGE_STATUS_VALUES]}>
                    {(actionStatus) => (
                      <button
                        type="button"
                        class={`btn ${iss().status === actionStatus ? 'btn-primary' : ''}`}
                        disabled={triageMutation.isPending}
                        data-testid={`triage-btn-${actionStatus}`}
                        onClick={() =>
                          triageMutation.mutate({
                            issueId: iss().id,
                            status: actionStatus,
                          })
                        }
                      >
                        {actionStatus}
                      </button>
                    )}
                  </For>
                </div>
              </div>
            </aside>
          )}
        </Show>
      </div>
    </div>
  )
}

export const projectIssuesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/issues',
  validateSearch: (raw: Record<string, unknown>): IssueFilterSearch => validateIssueSearch(raw),
  component: ProjectIssuesPage,
})
