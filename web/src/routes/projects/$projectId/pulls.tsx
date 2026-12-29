import { useQuery } from '@tanstack/solid-query'
import { createRoute, Link } from '@tanstack/solid-router'
import { For, Show } from 'solid-js'
import { gateBadgeClass, useRedlineApp } from '../../../api/context'
import {
  type ConditionDiagnostic,
  type CoverageState,
  type DecorationState,
  formatScaled100,
  type OmittedReason,
  type PullRequestSummary,
  type ScanErrorKind,
} from '../../../api/types'
import { rootRoute } from '../../__root'

function decorationBadgeClass(st: DecorationState): string {
  if (st === 'posted') return 'badge badge-ok'
  if (st === 'pending') return 'badge badge-info'
  if (st === 'failed') return 'badge badge-crit'
  return 'badge badge-neutral'
}

const SCAN_ERROR_TEXT: Record<ScanErrorKind, string> = {
  scan_failed: 'No result: the scan did not finish',
  artifact_missing: 'No result: the scan produced no report',
  upload_failed: 'No result: the report could not be uploaded',
  checkout_mismatch: 'No result: the scan checked out a different commit',
}

const OMITTED_TEXT: Record<OmittedReason, string> = {
  small_change: 'fewer than 20 new lines',
  coverage_missing: 'no usable coverage report',
  no_new_coverable_lines: 'no new coverable lines',
  metric_missing: 'metric not reported',
}

const COVERAGE_TEXT: Record<CoverageState, string> = {
  unknown: 'missing',
  reported: 'missing',
  not_reported: 'missing (no report supplied)',
  malformed: 'missing (report could not be read)',
  unmatched: 'missing (report paths match no scanned file)',
}

function conditionText(c: ConditionDiagnostic): string {
  const suffix = c.metric.endsWith('coverage') || c.metric.endsWith('_density') ? '%' : ''
  const rule = `${c.metric} ${c.op === 'gt' ? '>' : '<'} ${formatScaled100(c.threshold_scaled_100, suffix)}`
  if (c.reason) return `${rule}: not evaluated, ${OMITTED_TEXT[c.reason]}`
  return `${rule}: ${c.outcome}, observed ${formatScaled100(c.observed_scaled_100, suffix)}`
}

function PullDiagnostics(props: { pr: PullRequestSummary }) {
  return (
    <details data-testid={`pull-diagnostics-${props.pr.analysis_id}`}>
      <summary>Why</summary>
      <ul style={{ margin: '6px 0 0 0', 'padding-left': '16px', 'font-size': '12px' }}>
        <Show when={props.pr.gate}>
          {(gate) => (
            <>
              <li>
                Completeness:{' '}
                {gate().complete
                  ? 'complete'
                  : `partial (${gate().incomplete_files} incomplete files, ${gate().worker_crashes} worker crashes)`}
              </li>
              <For each={gate().conditions}>{(c) => <li>{conditionText(c)}</li>}</For>
            </>
          )}
        </Show>
        <li>
          Coverage:{' '}
          {props.pr.coverage_scaled_100 === null
            ? COVERAGE_TEXT[props.pr.coverage_state]
            : formatScaled100(props.pr.coverage_scaled_100, '%')}
        </li>
        <li class="mono">
          Scanner {props.pr.scanner_version ?? 'unknown'} · profile{' '}
          {props.pr.profile_sha256?.slice(0, 10) ?? 'unknown'} · checkout{' '}
          {props.pr.checkout_sha?.slice(0, 10) ?? 'unknown'} · merge base{' '}
          {props.pr.merge_base_sha?.slice(0, 10) ?? 'unknown'}
        </li>
      </ul>
    </details>
  )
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
                      <Show when={!pr.is_current}>
                        <div style={{ 'font-size': '11px', color: 'var(--text-1)' }}>older push</div>
                      </Show>
                    </td>
                    <td>
                      <span class={gateBadgeClass(pr.gate_state)}>{pr.gate_state}</span>
                      <Show
                        when={pr.error_kind}
                        fallback={
                          <>
                            <Show when={pr.incomplete_files > 0}>
                              <div style={{ 'font-size': '11px', color: 'var(--warn)' }}>
                                {pr.incomplete_files} incomplete
                              </div>
                            </Show>
                            <PullDiagnostics pr={pr} />
                          </>
                        }
                      >
                        {(kind) => (
                          <div style={{ 'font-size': '11px', color: 'var(--warn)' }}>
                            {SCAN_ERROR_TEXT[kind()]}
                          </div>
                        )}
                      </Show>
                    </td>
                    <td>{pr.error_kind ? '—' : pr.new_issues}</td>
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
                      {/* The issue list reflects the PR's current result, not older or failed heads. */}
                      <Show when={pr.is_current && !pr.error_kind} fallback="—">
                        <Link
                          to="/projects/$projectId/issues"
                          params={{ projectId: params().projectId }}
                          search={{ pr: pr.pull_request, newOnly: true }}
                          class="btn"
                        >
                          Inspect PR issues
                        </Link>
                      </Show>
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
