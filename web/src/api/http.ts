import {
  ApiHttpError,
  CSRF_HEADER_NAME,
  type Condition,
  type CreatedApiToken,
  type CreateProjectRequest,
  type CreateTokenRequest,
  type CustomRuleRecord,
  type DependencyItem,
  type DependencyReviewRequest,
  type IssueDetail,
  type IssueFilterSearch,
  type ProjectOverview,
  type ProjectRulesView,
  type ProjectSettingsView,
  type ProjectSummary,
  type PullRequestSummary,
  type RedlineApiClient,
  type SessionMe,
  type TriageIssueRequest,
  type TriageIssueResponse,
} from './types'

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export interface HttpClientOptions {
  baseUrl?: string
  fetchImpl?: typeof fetch
  onUnauthorized?: () => void
}

/**
 * Production HTTP client talking to `redline-server` over same-origin `HttpOnly; SameSite=Strict`
 * session cookies. Never stores tokens or CSRF secrets in `localStorage`.
 * Always attaches `X-Redline-CSRF` on every state-changing request (`POST`/`PUT`/`PATCH`/`DELETE`).
 */
export class HttpRedlineClient implements RedlineApiClient {
  private csrfToken = ''
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly onUnauthorized?: () => void

  constructor(opts: HttpClientOptions = {}) {
    this.baseUrl = opts.baseUrl ?? ''
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
    this.onUnauthorized = opts.onUnauthorized
  }

  getCsrfToken(): string {
    return this.csrfToken
  }

  setCsrfToken(token: string): void {
    this.csrfToken = token
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    skipCsrf = false,
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    if (STATE_CHANGING_METHODS.has(method) && !skipCsrf) {
      headers[CSRF_HEADER_NAME] = this.csrfToken
    }

    let resp: Response
    try {
      resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
    } catch (err) {
      throw new ApiHttpError(
        0,
        'network_unreachable',
        err instanceof Error ? err.message : 'Unable to reach Redline server',
      )
    }

    if (resp.status === 204) {
      return undefined as T
    }

    const text = await resp.text()
    let parsed: unknown = null
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = null
      }
    }

    if (!resp.ok) {
      const errObj =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
      const code = typeof errObj.error === 'string' ? errObj.error : `http_${resp.status}`
      let msg =
        typeof errObj.message === 'string'
          ? errObj.message
          : resp.status === 429
            ? 'Too many failed sign-in attempts. Please wait for the backoff window before retrying.'
            : resp.status === 403
              ? 'Permission denied (admin role or valid CSRF token required).'
              : resp.status === 401
                ? 'Session expired or authentication required.'
                : `Request failed with HTTP ${resp.status}`

      if (resp.status === 429 && !msg.toLowerCase().includes('retry')) {
        msg = `${msg} Please wait before retrying.`
      }
      if (resp.status === 401 && path !== '/api/v1/auth/login' && path !== '/api/v1/auth/me') {
        this.csrfToken = ''
        this.onUnauthorized?.()
      }
      throw new ApiHttpError(resp.status, code, msg)
    }

    return parsed as T
  }

  async login(username: string, password: string): Promise<SessionMe> {
    const session = await this.request<SessionMe>(
      'POST',
      '/api/v1/auth/login',
      { username, password },
      true,
    )
    this.csrfToken = session.csrf_token
    return session
  }

  async logout(): Promise<void> {
    await this.request<void>('POST', '/api/v1/auth/logout')
    this.csrfToken = ''
  }

  async me(): Promise<SessionMe | null> {
    try {
      const session = await this.request<SessionMe>('GET', '/api/v1/auth/me')
      this.csrfToken = session.csrf_token
      return session
    } catch (err) {
      if (err instanceof ApiHttpError && err.status === 401) {
        this.csrfToken = ''
        return null
      }
      throw err
    }
  }

  async listProjects(): Promise<ProjectSummary[]> {
    return this.request<ProjectSummary[]>('GET', '/api/v1/projects')
  }

  async createProject(req: CreateProjectRequest): Promise<ProjectSummary> {
    return this.request<ProjectSummary>('POST', '/api/v1/projects', req)
  }

  async getProjectOverview(projectKey: string): Promise<ProjectOverview> {
    return this.request<ProjectOverview>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectKey)}`,
    )
  }

  async listProjectPulls(projectKey: string): Promise<PullRequestSummary[]> {
    return this.request<PullRequestSummary[]>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/pulls`,
    )
  }

  async listProjectIssues(
    projectKey: string,
    filters: IssueFilterSearch,
  ): Promise<IssueDetail[]> {
    const params = new URLSearchParams()
    if (filters.pr !== undefined) params.set('pr', String(filters.pr))
    if (filters.newOnly !== undefined) params.set('newOnly', String(filters.newOnly))
    if (filters.type) params.set('type', filters.type)
    if (filters.severity) params.set('severity', filters.severity)
    if (filters.status) params.set('status', filters.status)
    if (filters.lang) params.set('lang', filters.lang)
    if (filters.rule) params.set('rule', filters.rule)
    if (filters.search) params.set('search', filters.search)
    const qs = params.toString()
    const suffix = qs ? `?${qs}` : ''
    return this.request<IssueDetail[]>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/issues${suffix}`,
    )
  }

  async triageIssue(
    projectKey: string,
    issueId: number,
    req: TriageIssueRequest,
  ): Promise<TriageIssueResponse> {
    return this.request<TriageIssueResponse>(
      'PATCH',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/issues/${issueId}`,
      req,
    )
  }

  async listProjectDependencies(projectKey: string): Promise<DependencyItem[]> {
    return this.request<DependencyItem[]>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/dependencies`,
    )
  }

  async reviewDependency(
    projectKey: string,
    req: DependencyReviewRequest,
  ): Promise<void> {
    await this.request<unknown>(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/dependencies/review`,
      req,
    )
  }

  async getProjectRulesConfig(projectKey: string): Promise<ProjectRulesView> {
    return this.request<ProjectRulesView>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/rules-config`,
    )
  }

  async updateRuleProfile(projectKey: string, disabledRules: string[]): Promise<void> {
    await this.request<unknown>(
      'PUT',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/rule-profile`,
      { disabled_rules: disabledRules },
    )
  }

  async createCustomRules(
    projectKey: string,
    tomlSource: string,
  ): Promise<CustomRuleRecord[]> {
    return this.request<CustomRuleRecord[]>(
      'POST',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/custom-rules`,
      { toml_source: tomlSource },
    )
  }

  async getProjectSettings(projectKey: string): Promise<ProjectSettingsView> {
    return this.request<ProjectSettingsView>(
      'GET',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/settings`,
    )
  }

  async updateQualityGate(
    projectKey: string,
    conditions: Condition[],
    failOnIncomplete: boolean,
  ): Promise<void> {
    await this.request<unknown>(
      'PUT',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/quality-gate`,
      {
        conditions,
        fail_on_incomplete: failOnIncomplete,
      },
    )
  }

  async bindGithubRepository(
    projectKey: string,
    repository: string,
    installationId: number | null,
  ): Promise<{ repository: string; installation_id: number | null }> {
    return this.request<{ repository: string; installation_id: number | null }>(
      'PUT',
      `/api/v1/projects/${encodeURIComponent(projectKey)}/github-binding`,
      {
        repository,
        installation_id: installationId,
      },
    )
  }

  async createApiToken(req: CreateTokenRequest): Promise<CreatedApiToken> {
    return this.request<CreatedApiToken>('POST', '/api/v1/tokens', req)
  }

  async revokeApiToken(tokenId: number): Promise<void> {
    await this.request<void>('DELETE', `/api/v1/tokens/${tokenId}`)
  }
}
