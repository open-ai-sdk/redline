import { useQuery } from '@tanstack/solid-query'
import { createRoute, Link } from '@tanstack/solid-router'
import { For, Show } from 'solid-js'
import { gateBadgeClass, useRedlineApp } from '../../../api/context'
import { formatScaled100 } from '../../../api/types'
import { rootRoute } from '../../__root'

function ProjectOverviewPage() {
  const app = useRedlineApp()
  const params = projectOverviewRoute.useParams()

  const overviewQuery = useQuery(() => ({
    queryKey: ['project-overview', params().projectId],
    queryFn: () => app.api.getProjectOverview(params().projectId),
  }))

  return (
    <div>
      <Show when={overviewQuery.isError}>
        <div class="banner-error" role="alert">
          {overviewQuery.error instanceof Error
            ? overviewQuery.error.message
            : 'Failed loading project overview.'}
        </div>
      </Show>

      <Show
        when={overviewQuery.data}
        fallback={<div class="text-ink-2 py-8">Loading project overview…</div>}
      >
        {(ov) => (
          <>
            <div class="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
              <div>
                <div class="kicker">Target Dossier</div>
                <h1 class="display-title">{ov().project.name}</h1>
                <div class="mono mt-1.5 text-xs text-ink-2">
                  Key: <span class="text-bone">{ov().project.key}</span> · Branch:{' '}
                  <span class="text-bone">{ov().project.main_branch}</span>
                  <Show when={ov().project.repository_binding}>
                    {(repo) => (
                      <span>
                        {' '}
                        · GitHub repo: <span class="text-bone">{repo()}</span>
                      </span>
                    )}
                  </Show>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-2.5">
                <span class={gateBadgeClass(ov().project.gate_state)}>
                  Quality Gate: {ov().project.gate_state}
                </span>
                <Link
                  to="/projects/$projectId/issues"
                  params={{ projectId: params().projectId }}
                  search={{ newOnly: true }}
                  class="btn btn-primary"
                >
                  View new issues
                </Link>
              </div>
            </div>

            <Show when={ov().project.incomplete_files > 0 || ov().project.gate_state === 'partial'}>
              <div class="banner-warn" data-testid="partial-gate-banner">
                <strong>Partial analysis verdict:</strong> {ov().project.incomplete_files} file(s)
                exceeded size/timeout/parse limits. GitHub Check Runs report{' '}
                <span class="mono text-bone">neutral</span> unless{' '}
                <span class="mono text-bone">fail_on_incomplete</span> is enabled.
              </div>
            </Show>

            <div class="grid-cards">
              <div class="card card-interactive">
                <div class="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                  Bugs
                </div>
                <div class="kpi-num">{ov().project.bugs}</div>
              </div>
              <div class="card card-accent card-interactive">
                <div class="text-[11px] font-semibold uppercase tracking-[0.12em] text-crimson-bright">
                  Vulnerabilities
                </div>
                <div class={`kpi-num ${ov().project.vulnerabilities > 0 ? 'kpi-num-crit' : ''}`}>
                  {ov().project.vulnerabilities}
                </div>
              </div>
              <div class="card card-interactive">
                <div class="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                  Code Smells
                </div>
                <div class="kpi-num">{ov().project.code_smells}</div>
              </div>
              <div class="card card-interactive">
                <div class="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                  Coverage / Duplication
                </div>
                <div class="kpi-num text-[28px]">
                  {formatScaled100(ov().project.coverage_scaled_100, '%')}
                  <span class="mx-2 text-ink-3">/</span>
                  <span class="text-ink-2">
                    {formatScaled100(ov().project.duplicated_density_scaled_100, '%')}
                  </span>
                </div>
              </div>
            </div>

            <div class="card">
              <h2 class="m-0 mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-ink-2">
                New-Code &amp; Overall Measures
              </h2>
              <div class="filters-bar mb-0">
                <For each={ov().metrics}>
                  {(m) => (
                    <span class="badge badge-neutral">
                      {m.metric}: <strong class="text-bone">{formatScaled100(m.value_scaled_100)}</strong>
                    </span>
                  )}
                </For>
              </div>
            </div>

            <div class="card p-0 overflow-x-auto">
              <div class="border-b border-rule px-5 py-3.5">
                <h2 class="m-0 text-xs font-semibold uppercase tracking-[0.12em] text-ink-2">
                  Recent Analyses
                </h2>
              </div>
              <table class="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Target</th>
                    <th>Commit</th>
                    <th>Gate</th>
                    <th class="text-right">Files Scanned</th>
                    <th class="text-right">Incomplete</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={ov().recent_analyses}>
                    {(a) => (
                      <tr>
                        <td class="mono text-crimson-bright">#{a.id}</td>
                        <td class="mono text-bone">
                          {a.pull_request ? `PR #${a.pull_request}` : a.branch}
                        </td>
                        <td class="mono text-ink-2">{a.commit_sha.slice(0, 10)}</td>
                        <td>
                          <span class={gateBadgeClass(a.gate_state)}>{a.gate_state}</span>
                        </td>
                        <td class="text-right tabular-nums">{a.files_scanned}</td>
                        <td
                          class={`text-right tabular-nums ${a.incomplete_files > 0 ? 'text-signal-warn font-semibold' : 'text-ink-2'}`}
                        >
                          {a.incomplete_files}
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </>
        )}
      </Show>
    </div>
  )
}

export const projectOverviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId',
  component: ProjectOverviewPage,
})
