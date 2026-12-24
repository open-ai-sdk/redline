import { useMutation, useQuery, useQueryClient } from '@tanstack/solid-query'
import { createRoute } from '@tanstack/solid-router'
import { createEffect, createSignal, For, Show } from 'solid-js'
import { useRedlineApp } from '../../../api/context'
import {
  type Condition,
  type CreatedApiToken,
  TOKEN_TYPE_VALUES,
  type TokenType,
} from '../../../api/types'
import { rootRoute } from '../../__root'

function ProjectSettingsPage() {
  const app = useRedlineApp()
  const queryClient = useQueryClient()
  const params = projectSettingsRoute.useParams()

  const settingsQuery = useQuery(() => ({
    queryKey: ['project-settings', params().projectId],
    queryFn: () => app.api.getProjectSettings(params().projectId),
  }))

  const [repoInput, setRepoInput] = createSignal('')
  const [installIdInput, setInstallIdInput] = createSignal('')
  const [failOnIncomplete, setFailOnIncomplete] = createSignal(false)
  const [conditions, setConditions] = createSignal<Condition[]>([])
  const [tokenName, setTokenName] = createSignal('')
  const [tokenType, setTokenType] = createSignal<TokenType>('project_analysis')
  const [createdPlaintext, setCreatedPlaintext] = createSignal<CreatedApiToken | null>(null)
  const [settingsError, setSettingsError] = createSignal<string | null>(null)

  createEffect(() => {
    const data = settingsQuery.data
    if (data) {
      setRepoInput(data.repository_binding ?? '')
      setInstallIdInput(data.installation_id !== null ? String(data.installation_id) : '')
      setFailOnIncomplete(data.fail_on_incomplete)
      setConditions(data.gate_conditions)
    }
  })

  const saveGateMutation = useMutation(() => ({
    mutationFn: () =>
      app.api.updateQualityGate(params().projectId, conditions(), failOnIncomplete()),
    onSuccess: async () => {
      setSettingsError(null)
      await queryClient.invalidateQueries({
        queryKey: ['project-settings', params().projectId],
      })
    },
    onError: (err) => {
      setSettingsError(err instanceof Error ? err.message : 'Failed saving Quality Gate')
    },
  }))

  const bindRepoMutation = useMutation(() => ({
    mutationFn: () =>
      app.api.bindGithubRepository(
        params().projectId,
        repoInput(),
        installIdInput().trim() ? Number(installIdInput()) : null,
      ),
    onSuccess: async () => {
      setSettingsError(null)
      await queryClient.invalidateQueries({
        queryKey: ['project-settings', params().projectId],
      })
    },
    onError: (err) => {
      setSettingsError(err instanceof Error ? err.message : 'Failed binding GitHub repository')
    },
  }))

  const createTokenMutation = useMutation(() => ({
    mutationFn: () =>
      app.api.createApiToken({
        name: tokenName().trim(),
        token_type: tokenType(),
        project_key: tokenType() === 'project_analysis' ? params().projectId : null,
        expires_days: 90,
      }),
    onSuccess: async (tok) => {
      setSettingsError(null)
      setTokenName('')
      setCreatedPlaintext(tok)
      await queryClient.invalidateQueries({
        queryKey: ['project-settings', params().projectId],
      })
    },
    onError: (err) => {
      setSettingsError(err instanceof Error ? err.message : 'Failed creating API token')
    },
  }))

  const revokeTokenMutation = useMutation(() => ({
    mutationFn: (id: number) => app.api.revokeApiToken(id),
    onSuccess: async () => {
      setSettingsError(null)
      await queryClient.invalidateQueries({
        queryKey: ['project-settings', params().projectId],
      })
    },
    onError: (err) => {
      setSettingsError(err instanceof Error ? err.message : 'Failed revoking token')
    },
  }))

  return (
    <div>
      <h1 style={{ margin: '0 0 6px 0', 'font-size': '21px' }}>Project Settings</h1>
      <p style={{ margin: '0 0 16px 0', color: 'var(--text-1)', 'font-size': '13px' }}>
        Quality Gate conditions, GitHub App repository binding (<span class="mono">owner/name</span>
        ), and project-scoped API tokens
      </p>

      <Show when={!app.isAdmin()}>
        <div class="card" data-testid="settings-readonly-notice">
          <strong>Read-only view:</strong> You are signed in as a <span class="mono">member</span>.
          Quality Gate, GitHub binding, and API token mutations require{' '}
          <span class="mono">admin</span> role.
        </div>
      </Show>

      <Show when={settingsError()}>
        {(msg) => <div class="banner-error">{msg()}</div>}
      </Show>

      <Show when={settingsQuery.data} fallback={<div>Loading settings…</div>}>
        {(st) => (
          <>
            {/* 1. Quality Gate */}
            <div class="card">
              <h2 style={{ margin: '0 0 10px 0', 'font-size': '16px' }}>Quality Gate</h2>
              <table class="data-table" style={{ 'margin-bottom': '12px' }}>
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Operator</th>
                    <th>Threshold (scaled ×100)</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={conditions()}>
                    {(cond, idx) => (
                      <tr>
                        <td class="mono">{cond.metric}</td>
                        <td class="mono">{cond.op}</td>
                        <td>
                          <Show
                            when={app.isAdmin()}
                            fallback={<span class="mono">{cond.threshold_scaled_100}</span>}
                          >
                            <input
                              class="input"
                              type="number"
                              value={String(cond.threshold_scaled_100)}
                              onInput={(e) => {
                                const v = Number(e.currentTarget.value) || 0
                                setConditions((prev) =>
                                  prev.map((c, i) =>
                                    i === idx() ? { ...c, threshold_scaled_100: v } : c,
                                  ),
                                )
                              }}
                            />
                          </Show>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>

              <label
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '8px',
                  'margin-bottom': '12px',
                }}
              >
                <input
                  type="checkbox"
                  checked={failOnIncomplete()}
                  disabled={!app.isAdmin()}
                  onChange={(e) => setFailOnIncomplete(e.currentTarget.checked)}
                />
                <span>
                  Fail Quality Gate on incomplete files / worker crashes (instead of{' '}
                  <span class="mono">partial</span> / GitHub Check Run{' '}
                  <span class="mono">neutral</span>)
                </span>
              </label>

              <Show when={app.isAdmin()}>
                <div>
                  <button
                    type="button"
                    class="btn btn-primary"
                    data-testid="save-gate-btn"
                    disabled={saveGateMutation.isPending}
                    onClick={() => saveGateMutation.mutate()}
                  >
                    Save Quality Gate
                  </button>
                </div>
              </Show>
            </div>

            {/* 2. GitHub Repository Binding */}
            <div class="card">
              <h2 style={{ margin: '0 0 10px 0', 'font-size': '16px' }}>
                GitHub App Repository Binding
              </h2>
              <p style={{ margin: '0 0 10px 0', color: 'var(--text-1)', 'font-size': '12px' }}>
                Uploads with a mismatched <span class="mono">repository</span> slug are rejected
                before storage (HTTP 422).
              </p>

              <Show
                when={app.isAdmin()}
                fallback={
                  <div class="mono">
                    Bound repository: {st().repository_binding ?? 'unbound'} · Installation ID:{' '}
                    {st().installation_id ?? 'auto'}
                  </div>
                }
              >
                <form
                  class="filters-bar"
                  data-testid="bind-repo-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    bindRepoMutation.mutate()
                  }}
                >
                  <input
                    class="input"
                    placeholder="owner/name (e.g. acme/payments-api)"
                    required
                    value={repoInput()}
                    onInput={(e) => setRepoInput(e.currentTarget.value)}
                  />
                  <input
                    class="input"
                    type="number"
                    placeholder="Installation ID (optional)"
                    value={installIdInput()}
                    onInput={(e) => setInstallIdInput(e.currentTarget.value)}
                  />
                  <button
                    type="submit"
                    class="btn btn-primary"
                    disabled={bindRepoMutation.isPending}
                  >
                    Save Binding
                  </button>
                </form>
              </Show>
            </div>

            {/* 3. Project API Tokens */}
            <div class="card">
              <h2 style={{ margin: '0 0 10px 0', 'font-size': '16px' }}>API Tokens</h2>

              <Show when={createdPlaintext()}>
                {(tok) => (
                  <div class="banner-warn" data-testid="created-token-banner">
                    <strong>Copy this API token now (shown only once): </strong>
                    <code class="mono">{tok().plaintext_token}</code>
                  </div>
                )}
              </Show>

              <Show when={app.isAdmin()}>
                <form
                  class="filters-bar"
                  data-testid="create-token-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    createTokenMutation.mutate()
                  }}
                >
                  <input
                    class="input"
                    placeholder="Token name (e.g. github-actions-ci)"
                    required
                    value={tokenName()}
                    onInput={(e) => setTokenName(e.currentTarget.value)}
                  />
                  <select
                    class="select"
                    value={tokenType()}
                    onChange={(e) => setTokenType(e.currentTarget.value as TokenType)}
                  >
                    <For each={[...TOKEN_TYPE_VALUES]}>
                      {(tt) => <option value={tt}>{tt}</option>}
                    </For>
                  </select>
                  <button
                    type="submit"
                    class="btn btn-primary"
                    disabled={createTokenMutation.isPending}
                  >
                    Generate Token
                  </button>
                </form>
              </Show>

              <table class="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Prefix</th>
                    <th>Owner</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={st().tokens}>
                    {(tok) => (
                      <tr>
                        <td>{tok.name}</td>
                        <td class="mono">{tok.token_type}</td>
                        <td class="mono">{tok.token_prefix}…</td>
                        <td class="mono">{tok.owner_username}</td>
                        <td>
                          <span class={tok.revoked ? 'badge badge-crit' : 'badge badge-ok'}>
                            {tok.revoked ? 'revoked' : 'active'}
                          </span>
                        </td>
                        <td>
                          <Show when={app.isAdmin() && !tok.revoked}>
                            <button
                              type="button"
                              class="btn"
                              disabled={revokeTokenMutation.isPending}
                              onClick={() => revokeTokenMutation.mutate(tok.id)}
                            >
                              Revoke
                            </button>
                          </Show>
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

export const projectSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/settings',
  component: ProjectSettingsPage,
})
