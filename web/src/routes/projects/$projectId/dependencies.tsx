import { useMutation, useQuery, useQueryClient } from '@tanstack/solid-query'
import { createRoute } from '@tanstack/solid-router'
import { createSignal, For, Show } from 'solid-js'
import { useRedlineApp } from '../../../api/context'
import {
  type AdvisoryStatus,
  DEPENDENCY_REVIEW_STATUS_VALUES,
  type DependencyReviewStatus,
} from '../../../api/types'
import { rootRoute } from '../../__root'

function advisoryBadgeClass(status: AdvisoryStatus): string {
  if (status === 'vulnerable') return 'badge badge-crit'
  if (status === 'unchecked') return 'badge badge-warn'
  return 'badge badge-ok'
}

function ProjectDependenciesPage() {
  const app = useRedlineApp()
  const queryClient = useQueryClient()
  const params = projectDependenciesRoute.useParams()
  const [reviewErr, setReviewErr] = createSignal<string | null>(null)

  const depsQuery = useQuery(() => ({
    queryKey: ['project-deps', params().projectId],
    queryFn: () => app.api.listProjectDependencies(params().projectId),
  }))

  const reviewMutation = useMutation(() => ({
    mutationFn: (args: { purl: string; status: DependencyReviewStatus }) =>
      app.api.reviewDependency(params().projectId, {
        purl: args.purl,
        status: args.status,
        reason: null,
      }),
    onSuccess: async () => {
      setReviewErr(null)
      await queryClient.invalidateQueries({
        queryKey: ['project-deps', params().projectId],
      })
    },
    onError: (err) => {
      setReviewErr(err instanceof Error ? err.message : 'Dependency review update failed')
    },
  }))

  return (
    <div>
      <h1 style={{ margin: '0 0 4px 0', 'font-size': '21px' }}>
        SBOM & Dependency Advisories
      </h1>
      <p style={{ margin: '0 0 16px 0', color: 'var(--text-1)', 'font-size': '13px' }}>
        Lockfile inventory, OSV advisory matching, unparseable version{' '}
        <span class="mono">unchecked</span> badges, and dependency triage reviews
      </p>

      <Show when={reviewErr()}>
        {(msg) => <div class="banner-error">{msg()}</div>}
      </Show>

      <div class="card">
        <Show
          when={(depsQuery.data ?? []).length > 0}
          fallback={
            <div style={{ color: 'var(--text-1)', padding: '14px 4px' }}>
              {depsQuery.isLoading
                ? 'Loading SBOM inventory…'
                : 'No lockfile dependencies recorded on the latest branch scan.'}
            </div>
          }
        >
          <table class="data-table" data-testid="dependencies-table">
            <thead>
              <tr>
                <th>Package</th>
                <th>Ecosystem</th>
                <th>Scope</th>
                <th>License</th>
                <th>Advisory Status</th>
                <th>Review Decision</th>
              </tr>
            </thead>
            <tbody>
              <For each={depsQuery.data ?? []}>
                {(dep) => (
                  <tr>
                    <td>
                      <div class="mono" style={{ 'font-weight': '600' }}>
                        {dep.name}@{dep.version}
                      </div>
                      <div class="mono" style={{ 'font-size': '11px', color: 'var(--text-2)' }}>
                        {dep.lockfile_path} · {dep.purl}
                      </div>
                    </td>
                    <td class="mono">{dep.ecosystem}</td>
                    <td>{dep.direct ? 'direct' : 'transitive'}</td>
                    <td class="mono">{dep.license || 'UNKNOWN'}</td>
                    <td>
                      <span class={advisoryBadgeClass(dep.advisory_status)}>
                        {dep.advisory_status}
                      </span>
                      <Show when={dep.advisory_ids.length > 0}>
                        <div class="mono" style={{ 'font-size': '11px', 'margin-top': '4px' }}>
                          {dep.advisory_ids.join(', ')}
                        </div>
                      </Show>
                    </td>
                    <td>
                      <select
                        aria-label={`Review ${dep.name}`}
                        class="select"
                        value={dep.review_status}
                        disabled={reviewMutation.isPending}
                        onChange={(e) =>
                          reviewMutation.mutate({
                            purl: dep.purl,
                            status: e.currentTarget.value as DependencyReviewStatus,
                          })
                        }
                      >
                        <For each={[...DEPENDENCY_REVIEW_STATUS_VALUES]}>
                          {(st) => <option value={st}>{st}</option>}
                        </For>
                      </select>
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

export const projectDependenciesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/dependencies',
  component: ProjectDependenciesPage,
})
