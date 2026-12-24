import { useQuery } from '@tanstack/solid-query'
import { createRoute, Link } from '@tanstack/solid-router'
import { For, Show } from 'solid-js'
import { gateBadgeClass, useRedlineApp } from '../../../api/context'
import type { DecorationState } from '../../../api/types'
import { rootRoute } from '../../__root'

function decorationBadgeClass(st: DecorationState): string {
  if (st === 'posted') return 'badge badge-ok'
  if (st === 'pending') return 'badge badge-info'
  if (st === 'failed') return 'badge badge-crit'
  return 'badge badge-neutral'
}

function ProjectPullsPage() {
  const app = useRedlineApp()
  const params = projectPullsRoute.useParams()

  const pullsQuery = useQuery(() => ({
    queryKey: ['project-pulls', params().projectId],
    queryFn: () => app.api.listProjectPulls(params().projectId),
  }))

  return (
    <div>
      <h1 style={{ margin: '0 0 4px 0', 'font-size': '21px' }}>Pull Request Analyses</h1>
      <p style={{ margin: '0 0 16px 0', color: 'var(--text-1)', 'font-size': '13px' }}>
        Separated from long-lived branch tracking · Outbound GitHub App Check Run & comment status
      </p>

      <Show when={pullsQuery.isError}>
        <div class="banner-error">
          {pullsQuery.error instanceof Error
            ? pullsQuery.error.message
            : 'Unable to load pull request analyses.'}
        </div>
      </Show>

      <div class="card">
        <Show
          when={(pullsQuery.data ?? []).length > 0}
          fallback={
            <div style={{ color: 'var(--text-1)', padding: '14px 4px' }}>
              {pullsQuery.isLoading
                ? 'Loading pull requests…'
                : 'No pull request analyses uploaded yet.'}
            </div>
          }
        >
          <table class="data-table" data-testid="pulls-table">
            <thead>
              <tr>
                <th>PR</th>
                <th>Base</th>
                <th>Head SHA</th>
                <th>PR Gate</th>
                <th>New Issues</th>
                <th>GitHub Decoration</th>
                <th>Deep-Link</th>
              </tr>
            </thead>
            <tbody>
              <For each={pullsQuery.data ?? []}>
                {(pr) => (
                  <tr>
                    <td class="mono" style={{ 'font-weight': '600' }}>
                      #{pr.pull_request}
                    </td>
                    <td class="mono">{pr.base_branch}</td>
                    <td class="mono">
                      {pr.head_sha ? pr.head_sha.slice(0, 10) : '—'}
                    </td>
                    <td>
                      <span class={gateBadgeClass(pr.gate_state)}>{pr.gate_state}</span>
                      <Show when={pr.incomplete_files > 0}>
                        <div style={{ 'font-size': '11px', color: 'var(--warn)' }}>
                          {pr.incomplete_files} incomplete
                        </div>
                      </Show>
                    </td>
                    <td>{pr.new_issues}</td>
                    <td>
                      <span class={decorationBadgeClass(pr.decoration_state)}>
                        {pr.decoration_state}
                      </span>
                      <Show when={pr.last_error}>
                        {(err) => (
                          <div style={{ 'font-size': '11px', color: 'var(--crit)', 'margin-top': '3px' }}>
                            {err()}
                          </div>
                        )}
                      </Show>
                    </td>
                    <td>
                      <Link
                        to="/projects/$projectId/issues"
                        params={{ projectId: params().projectId }}
                        search={{ pr: pr.pull_request, newOnly: true }}
                        class="btn"
                      >
                        Inspect PR issues
                      </Link>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>
    </div>
  )
}

export const projectPullsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/pulls',
  component: ProjectPullsPage,
})
