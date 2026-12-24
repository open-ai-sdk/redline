import { useMutation, useQuery, useQueryClient } from '@tanstack/solid-query'
import { createRoute } from '@tanstack/solid-router'
import { createSignal, For, Show } from 'solid-js'
import { useRedlineApp } from '../../../api/context'
import { rootRoute } from '../../__root'

const SAMPLE_CUSTOM_TOML = `[[rules]]
id = "org/no-console-secret"
lang = "ts"
severity = "major"
category = "vulnerability"
message = "Avoid logging secrets via console.log"
pattern = "console.log($SECRET)"
regex = "secret|token|password"
`

function ProjectRulesPage() {
  const app = useRedlineApp()
  const queryClient = useQueryClient()
  const params = projectRulesRoute.useParams()

  const rulesQuery = useQuery(() => ({
    queryKey: ['project-rules', params().projectId],
    queryFn: () => app.api.getProjectRulesConfig(params().projectId),
  }))

  const [tomlDraft, setTomlDraft] = createSignal(SAMPLE_CUSTOM_TOML)
  const [ruleError, setRuleError] = createSignal<string | null>(null)

  const toggleRuleMutation = useMutation(() => ({
    mutationFn: (nextDisabled: string[]) =>
      app.api.updateRuleProfile(params().projectId, nextDisabled),
    onSuccess: async () => {
      setRuleError(null)
      await queryClient.invalidateQueries({
        queryKey: ['project-rules', params().projectId],
      })
    },
    onError: (err) => {
      setRuleError(err instanceof Error ? err.message : 'Failed updating rule profile')
    },
  }))

  const saveCustomTomlMutation = useMutation(() => ({
    mutationFn: () => app.api.createCustomRules(params().projectId, tomlDraft()),
    onSuccess: async () => {
      setRuleError(null)
      await queryClient.invalidateQueries({
        queryKey: ['project-rules', params().projectId],
      })
    },
    onError: (err) => {
      setRuleError(err instanceof Error ? err.message : 'Custom TOML rule validation failed')
    },
  }))

  return (
    <div>
      <h1 style={{ margin: '0 0 6px 0', 'font-size': '21px' }}>
        Rule Profile & Custom TOML Rules
      </h1>

      {/* Mandatory split-PR warning banner required by Phase 4 & Phase 5 */}
      <div class="banner-warn" role="note" data-testid="split-pr-rules-warning">
        <strong>Split PR CI Notice: </strong>
        <span>
          {rulesQuery.data?.split_pr_warning ??
            "Server rule profiles and custom TOML rules apply only when CI runs 'redline scan --pull-rules'; secretless split PR scans (redline-scan-pr.yml) evaluate repository-committed rules only."}
        </span>
      </div>

      <Show when={!app.isAdmin()}>
        <div class="card" data-testid="rules-readonly-notice">
          <strong>Read-only view:</strong> Only administrators can modify rule profiles or add
          custom TOML rules.
        </div>
      </Show>

      <Show when={ruleError()}>
        {(msg) => <div class="banner-error">{msg()}</div>}
      </Show>

      <Show when={rulesQuery.data} fallback={<div>Loading rules catalog…</div>}>
        {(rv) => {
          const isDisabled = (id: string) => rv().disabled_rules.includes(id)
          const handleToggle = (ruleId: string) => {
            if (!app.isAdmin()) return
            const cur = new Set(rv().disabled_rules)
            if (cur.has(ruleId)) cur.delete(ruleId)
            else cur.add(ruleId)
            toggleRuleMutation.mutate([...cur])
          }

          return (
            <>
              <div class="card">
                <h2 style={{ margin: '0 0 10px 0', 'font-size': '16px' }}>
                  Custom Declarative Rules (TOML 1.0)
                </h2>

                <Show
                  when={rv().custom_rules.length > 0}
                  fallback={
                    <div style={{ color: 'var(--text-1)', 'margin-bottom': '10px' }}>
                      No custom TOML rules configured for this project.
                    </div>
                  }
                >
                  <table class="data-table" style={{ 'margin-bottom': '12px' }}>
                    <thead>
                      <tr>
                        <th>Rule ID</th>
                        <th>Language</th>
                        <th>Severity</th>
                        <th>Category</th>
                        <th>Title</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={rv().custom_rules}>
                        {(cr) => (
                          <tr>
                            <td class="mono">{cr.rule_id}</td>
                            <td class="mono">{cr.lang}</td>
                            <td>{cr.severity}</td>
                            <td>{cr.category}</td>
                            <td>{cr.title}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Show>

                <Show when={app.isAdmin()}>
                  <form
                    data-testid="admin-custom-toml-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      saveCustomTomlMutation.mutate()
                    }}
                  >
                    <label
                      for="custom-toml-editor"
                      style={{
                        display: 'block',
                        'margin-bottom': '6px',
                        color: 'var(--text-1)',
                      }}
                    >
                      Author / Validate Custom TOML 1.0 Rules (linear-time regex enforced)
                    </label>
                    <textarea
                      id="custom-toml-editor"
                      class="textarea"
                      value={tomlDraft()}
                      onInput={(e) => setTomlDraft(e.currentTarget.value)}
                    />
                    <div style={{ 'margin-top': '8px' }}>
                      <button
                        type="submit"
                        class="btn btn-primary"
                        disabled={saveCustomTomlMutation.isPending}
                      >
                        Validate & Save TOML Rules
                      </button>
                    </div>
                  </form>
                </Show>
              </div>

              <div class="card">
                <h2 style={{ margin: '0 0 10px 0', 'font-size': '16px' }}>
                  Built-in Blood Rule Catalog ({rv().builtin_rules.length})
                </h2>
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Enabled</th>
                      <th>Rule ID</th>
                      <th>Lang</th>
                      <th>Severity</th>
                      <th>Category</th>
                      <th>Title</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={rv().builtin_rules}>
                      {(rule) => (
                        <tr>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Toggle ${rule.id}`}
                              checked={!isDisabled(rule.id)}
                              disabled={!app.isAdmin() || toggleRuleMutation.isPending}
                              onChange={() => handleToggle(rule.id)}
                            />
                          </td>
                          <td class="mono">{rule.id}</td>
                          <td class="mono">{rule.lang}</td>
                          <td>{rule.severity}</td>
                          <td>{rule.category}</td>
                          <td>{rule.title}</td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </>
          )
        }}
      </Show>
    </div>
  )
}

export const projectRulesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/rules',
  component: ProjectRulesPage,
})
