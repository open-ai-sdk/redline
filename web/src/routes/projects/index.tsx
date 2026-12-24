import { useMutation, useQuery, useQueryClient } from '@tanstack/solid-query'
import { createRoute, Link } from '@tanstack/solid-router'
import { createSignal, For, Show } from 'solid-js'
import { gateBadgeClass, useRedlineApp } from '../../api/context'
import { formatScaled100 } from '../../api/types'
import { rootRoute } from '../__root'

function ProjectsPortfolioPage() {
  const app = useRedlineApp()
  const queryClient = useQueryClient()

  const projectsQuery = useQuery(() => ({
    queryKey: ['projects'],
    queryFn: () => app.api.listProjects(),
  }))

  const [newKey, setNewKey] = createSignal('')
  const [newName, setNewName] = createSignal('')
  const [mainBranch, setMainBranch] = createSignal('main')
  const [createErr, setCreateErr] = createSignal<string | null>(null)

  const createProjectMutation = useMutation(() => ({
    mutationFn: () =>
      app.api.createProject({
        key: newKey().trim(),
        name: newName().trim() || newKey().trim(),
        main_branch: mainBranch().trim() || 'main',
      }),
    onSuccess: async () => {
      setNewKey('')
      setNewName('')
      setCreateErr(null)
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
    onError: (err) => {
      setCreateErr(err instanceof Error ? err.message : 'Failed creating project')
    },
  }))

  const totalVulns = () =>
    (projectsQuery.data ?? []).reduce((sum, p) => sum + p.vulnerabilities, 0)
  const totalBugs = () => (projectsQuery.data ?? []).reduce((sum, p) => sum + p.bugs, 0)
  const failedGates = () =>
    (projectsQuery.data ?? []).filter((p) => p.gate_state === 'failed').length

  return (
    <div>
      <div class="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
        <div>
          <div class="kicker">Attack Surface Inventory</div>
          <h1 class="display-title">Projects Portfolio</h1>
          <p class="mt-1.5 mb-0 text-xs text-ink-2">
            Branch health, Quality Gate verdicts, coverage, duplication, and incomplete-scan badges.
          </p>
        </div>

        <Show when={(projectsQuery.data ?? []).length > 0}>
          <div class="flex flex-wrap gap-6 text-right">
            <div>
              <div class="text-[10px] uppercase tracking-[0.14em] text-ink-3">Targets</div>
              <div class="kpi-num text-[28px]">{(projectsQuery.data ?? []).length}</div>
            </div>
            <div>
              <div class="text-[10px] uppercase tracking-[0.14em] text-ink-3">Failed Gates</div>
              <div class={`kpi-num text-[28px] ${failedGates() > 0 ? 'kpi-num-crit' : ''}`}>
                {failedGates()}
              </div>
            </div>
            <div>
              <div class="text-[10px] uppercase tracking-[0.14em] text-ink-3">Vulns</div>
              <div class={`kpi-num text-[28px] ${totalVulns() > 0 ? 'kpi-num-crit' : ''}`}>
                {totalVulns()}
              </div>
            </div>
            <div>
              <div class="text-[10px] uppercase tracking-[0.14em] text-ink-3">Bugs</div>
              <div class="kpi-num text-[28px]">{totalBugs()}</div>
            </div>
          </div>
        </Show>
      </div>

      <Show when={projectsQuery.isError}>
        <div class="banner-error" role="alert">
          {projectsQuery.error instanceof Error
            ? projectsQuery.error.message
            : 'Unable to load projects.'}
        </div>
      </Show>

      <div class="card p-0 overflow-x-auto">
        <Show
          when={(projectsQuery.data ?? []).length > 0}
          fallback={
            <div class="p-6 text-ink-2">
              {projectsQuery.isLoading
                ? 'Loading projects…'
                : 'No projects scanned yet. Upload your first analysis via redline scan --upload or create a project below.'}
            </div>
          }
        >
          <table class="data-table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Quality Gate</th>
                <th class="text-right">Bugs</th>
                <th class="text-right">Vulnerabilities</th>
                <th class="text-right">Code Smells</th>
                <th class="text-right">Coverage</th>
                <th class="text-right">Duplication</th>
                <th class="text-right">Last Scan</th>
              </tr>
            </thead>
            <tbody>
              <For each={projectsQuery.data ?? []}>
                {(proj) => (
                  <tr>
                    <td>
                      <Link
                        to="/projects/$projectId"
                        params={{ projectId: proj.key }}
                        class="font-semibold text-bone hover:text-crimson-bright transition-colors"
                      >
                        {proj.name}
                      </Link>
                      <div class="mono mt-0.5 text-[11px] text-ink-3">
                        {proj.key} ({proj.main_branch})
                        <Show when={proj.repository_binding}>
                          {(repo) => <span> · {repo()}</span>}
                        </Show>
                      </div>
                    </td>
                    <td>
                      <span class={gateBadgeClass(proj.gate_state)}>{proj.gate_state}</span>
                      <Show when={proj.incomplete_files > 0}>
                        <div class="mt-1 text-[11px] text-signal-warn">
                          {proj.incomplete_files} incomplete file(s)
                        </div>
                      </Show>
                    </td>
                    <td class="text-right tabular-nums">{proj.bugs}</td>
                    <td
                      class={`text-right tabular-nums font-semibold ${proj.vulnerabilities > 0 ? 'text-crimson-bright' : 'text-bone'}`}
                    >
                      {proj.vulnerabilities}
                    </td>
                    <td class="text-right tabular-nums text-ink-2">{proj.code_smells}</td>
                    <td class="text-right tabular-nums">
                      {formatScaled100(proj.coverage_scaled_100, '%')}
                    </td>
                    <td class="text-right tabular-nums text-ink-2">
                      {formatScaled100(proj.duplicated_density_scaled_100, '%')}
                    </td>
                    <td class="mono text-right text-[11px] text-ink-2">
                      {proj.last_commit ? proj.last_commit.slice(0, 10) : '—'}
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>

      <Show when={app.isAdmin()}>
        <div class="card card-accent" data-testid="admin-create-project-card">
          <div class="kicker">Admin Provisioning</div>
          <h2 class="m-0 mb-3 text-sm font-semibold uppercase tracking-[0.08em] text-bone">
            Create Project
          </h2>
          <Show when={createErr()}>
            {(msg) => <div class="banner-error">{msg()}</div>}
          </Show>
          <form
            class="filters-bar mb-0"
            onSubmit={(e) => {
              e.preventDefault()
              createProjectMutation.mutate()
            }}
          >
            <input
              class="input min-w-[200px]"
              placeholder="Project key (e.g. billing-svc)"
              required
              value={newKey()}
              onInput={(e) => setNewKey(e.currentTarget.value)}
            />
            <input
              class="input min-w-[200px]"
              placeholder="Display name"
              required
              value={newName()}
              onInput={(e) => setNewName(e.currentTarget.value)}
            />
            <input
              class="input w-[140px]"
              placeholder="main"
              value={mainBranch()}
              onInput={(e) => setMainBranch(e.currentTarget.value)}
            />
            <button
              type="submit"
              class="btn btn-primary"
              disabled={createProjectMutation.isPending}
            >
              Create project
            </button>
          </form>
        </div>
      </Show>
    </div>
  )
}

export const projectsIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects',
  component: ProjectsPortfolioPage,
})
