import {
  ApiHttpError,
  type Condition,
  type CreatedApiToken,
  type CreateProjectRequest,
  type CreateTokenRequest,
  type CustomRuleRecord,
  type DependencyItem,
  type DependencyReviewRequest,
  type GateState,
  type IssueDetail,
  type IssueFilterSearch,
  type ProjectOverview,
  type ProjectRulesView,
  type ProjectSettingsView,
  type ProjectSummary,
  type PullRequestSummary,
  type RedlineApiClient,
  type Role,
  type SessionMe,
  type TriageIssueRequest,
  type TriageIssueResponse,
} from './types'

export interface MockClientSeed {
  initialUser?: SessionMe | null
  extraIssues?: IssueDetail[]
}

/**
 * Deterministic in-memory mock implementation of `RedlineApiClient` covering:
 * - Bounded `SourceSnippet`s and multi-file cross-file `TaintStep[]` flows
 * - `partial` / `failed` / `passed` Quality Gate states
 * - PR analyses with `posted` and `superseded` GitHub decoration states
 * - SBOM dependencies with `vulnerable`, `clean`, and `unchecked` advisory states
 * - `admin` vs `member` RBAC enforcement & login throttle simulation
 */
export class MockRedlineClient implements RedlineApiClient {
  private session: SessionMe | null
  private projects: ProjectSummary[]
  private issuesByProject: Map<string, Array<IssueDetail & { pr?: number; lang: string }>>
  private pullsByProject: Map<string, PullRequestSummary[]>
  private depsByProject: Map<string, DependencyItem[]>
  private rulesByProject: Map<string, ProjectRulesView>
  private settingsByProject: Map<string, ProjectSettingsView>
  private failedLogins = 0

  constructor(seed: MockClientSeed = {}) {
    this.session =
      seed.initialUser !== undefined
        ? seed.initialUser
        : {
            username: 'admin',
            role: 'admin',
            csrf_token: 'mock_csrf_token_0123456789abcdef',
          }

    this.projects = [
      {
        id: 1,
        key: 'payments-api',
        name: 'Payments Service',
        main_branch: 'main',
        gate_state: 'partial',
        bugs: 1,
        vulnerabilities: 2,
        code_smells: 3,
        coverage_scaled_100: 8450,
        duplicated_density_scaled_100: 120,
        incomplete_files: 1,
        last_commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4',
        repository_binding: 'acme/payments-api',
      },
      {
        id: 2,
        key: 'checkout-web',
        name: 'Checkout Frontend',
        main_branch: 'main',
        gate_state: 'passed',
        bugs: 0,
        vulnerabilities: 0,
        code_smells: 2,
        coverage_scaled_100: 9120,
        duplicated_density_scaled_100: 40,
        incomplete_files: 0,
        last_commit: '99887766554433221100ffeeddccbbaa99887766',
        repository_binding: 'acme/checkout-web',
      },
    ]

    const defaultIssues: Array<IssueDetail & { pr?: number; lang: string }> = [
      {
        id: 101,
        pr: 42,
        lang: 'ts',
        fingerprint: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        rule_id: 'js/sql-injection',
        severity: 'blocker',
        category: 'vulnerability',
        status: 'open',
        reason: null,
        assignee: null,
        message:
          "Untrusted input (`req.query.id`) flows across files into SQL query sink 'db.query()'.",
        path: 'src/routes/orders.ts',
        line: 18,
        col: 10,
        end_line: 18,
        end_col: 21,
        effort_minutes: 30,
        is_new: true,
        snippet: {
          start_line: 16,
          lines: [
            'export async function getOrder(req: Request, db: Db) {',
            '  const q = buildOrderQuery(req.query.id);',
            '  return db.query(q);',
            '}',
          ],
          highlight_ranges: [{ line: 18, start_col: 10, end_col: 21 }],
          truncated: false,
        },
        taint_steps: [
          {
            file_path: 'src/routes/orders.ts',
            line: 17,
            col: 29,
            end_line: 17,
            end_col: 41,
            kind: 'source',
            message: 'HTTP request input `req.query.id`',
            snippet: {
              start_line: 17,
              lines: ['  const q = buildOrderQuery(req.query.id);'],
              highlight_ranges: [{ line: 17, start_col: 29, end_col: 41 }],
              truncated: false,
            },
          },
          {
            file_path: 'src/db/queries.ts',
            line: 4,
            col: 10,
            end_line: 4,
            end_col: 50,
            kind: 'propagation',
            message: 'Concatenated into SQL query string in `buildOrderQuery()`',
            snippet: {
              start_line: 3,
              lines: [
                'export function buildOrderQuery(id: string) {',
                '  return "SELECT * FROM orders WHERE id = " + id;',
                '}',
              ],
              highlight_ranges: [{ line: 4, start_col: 10, end_col: 50 }],
              truncated: false,
            },
          },
          {
            file_path: 'src/routes/orders.ts',
            line: 18,
            col: 10,
            end_line: 18,
            end_col: 21,
            kind: 'sink',
            message: 'Executes raw SQL in `db.query(q)`',
            snippet: {
              start_line: 18,
              lines: ['  return db.query(q);'],
              highlight_ranges: [{ line: 18, start_col: 10, end_col: 21 }],
              truncated: false,
            },
          },
        ],
      },
      {
        id: 102,
        pr: 42,
        lang: 'ts',
        fingerprint: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
        rule_id: 'js/no-debugger',
        severity: 'minor',
        category: 'code_smell',
        status: 'open',
        reason: null,
        assignee: null,
        message: 'Remove leftover debugger statement before merging.',
        path: 'src/routes/debug.ts',
        line: 9,
        col: 3,
        end_line: 9,
        end_col: 12,
        effort_minutes: 5,
        is_new: false,
        snippet: {
          start_line: 8,
          lines: ['export function inspectState() {', '  debugger;', '}'],
          highlight_ranges: [{ line: 9, start_col: 3, end_col: 12 }],
          truncated: false,
        },
        taint_steps: [],
      },
    ]

    if (seed.extraIssues) {
      for (const extra of seed.extraIssues) {
        defaultIssues.push({ ...extra, pr: 42, lang: 'ts' })
      }
    }

    this.issuesByProject = new Map([
      ['payments-api', defaultIssues],
      ['1', defaultIssues],
      ['checkout-web', []],
    ])

    const pulls: PullRequestSummary[] = [
      {
        analysis_id: 15,
        pull_request: 42,
        base_branch: 'main',
        head_sha: 'f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3',
        gate_state: 'failed',
        incomplete_files: 2,
        new_issues: 1,
        decoration_state: 'posted',
        last_error: null,
        is_current: true,
        gate: {
          state: 'failed',
          complete: false,
          incomplete_files: 2,
          worker_crashes: 0,
          fail_on_incomplete: false,
          conditions: [
            {
              metric: 'new_vulnerabilities',
              op: 'gt',
              threshold_scaled_100: 0,
              observed_scaled_100: 100,
              outcome: 'violated',
              reason: null,
            },
            {
              metric: 'new_coverage',
              op: 'lt',
              threshold_scaled_100: 8000,
              observed_scaled_100: null,
              outcome: 'omitted',
              reason: 'coverage_missing',
            },
          ],
        },
        error_kind: null,
        scanner_version: '0.1.0',
        profile_sha256: 'ab'.repeat(32),
        checkout_sha: 'c'.repeat(40),
        merge_base_sha: 'd'.repeat(40),
        identity_state: 'matched',
        coverage_state: 'unmatched',
        coverage_scaled_100: null,
        new_coverage_scaled_100: null,
      },
      {
        analysis_id: 14,
        pull_request: 41,
        base_branch: 'main',
        head_sha: '11223344556677889900aabbccddeeff11223344',
        gate_state: 'partial',
        incomplete_files: 1,
        new_issues: 0,
        decoration_state: 'superseded',
        last_error: null,
        is_current: false,
        gate: null,
        error_kind: null,
        scanner_version: null,
        profile_sha256: null,
        checkout_sha: null,
        merge_base_sha: null,
        identity_state: 'unreported',
        coverage_state: 'unknown',
        coverage_scaled_100: null,
        new_coverage_scaled_100: null,
      },
      {
        analysis_id: 13,
        pull_request: 40,
        base_branch: 'main',
        head_sha: '99887766554433221100aabbccddeeff99887766',
        gate_state: 'error',
        incomplete_files: 0,
        new_issues: 0,
        decoration_state: 'posted',
        last_error: null,
        is_current: true,
        gate: null,
        error_kind: 'artifact_missing',
        scanner_version: null,
        profile_sha256: null,
        checkout_sha: null,
        merge_base_sha: null,
        identity_state: 'unreported',
        coverage_state: 'unknown',
        coverage_scaled_100: null,
        new_coverage_scaled_100: null,
      },
    ]
    this.pullsByProject = new Map([
      ['payments-api', pulls],
      ['1', pulls],
    ])

    const deps: DependencyItem[] = [
      {
        id: 1,
        ecosystem: 'npm',
        name: 'lodash',
        version: '4.17.15',
        purl: 'pkg:npm/lodash@4.17.15',
        direct: true,
        license: 'MIT',
        lockfile_path: 'package-lock.json',
        advisory_status: 'vulnerable',
        advisory_ids: ['GHSA-35jh-r3h4-6jhm'],
        review_status: 'open',
        review_reason: null,
      },
      {
        id: 2,
        ecosystem: 'npm',
        name: 'internal-git-fork',
        version: 'git+https://git.acme.internal/pkg#9fa12',
        purl: 'pkg:npm/internal-git-fork@0.0.0',
        direct: true,
        license: 'Apache-2.0',
        lockfile_path: 'package-lock.json',
        advisory_status: 'unchecked',
        advisory_ids: [],
        review_status: 'open',
        review_reason: null,
      },
      {
        id: 3,
        ecosystem: 'npm',
        name: 'solid-js',
        version: '1.9.21',
        purl: 'pkg:npm/solid-js@1.9.21',
        direct: true,
        license: 'MIT',
        lockfile_path: 'web/package-lock.json',
        advisory_status: 'clean',
        advisory_ids: [],
        review_status: 'open',
        review_reason: null,
      },
    ]
    this.depsByProject = new Map([
      ['payments-api', deps],
      ['1', deps],
    ])

    const rulesView: ProjectRulesView = {
      project: 'payments-api',
      split_pr_warning:
        "Server rule profiles and custom TOML rules apply only when CI runs 'redline scan --pull-rules'; secretless split PR scans (redline-scan-pr.yml) evaluate repository-committed rules only.",
      builtin_rules: [
        {
          id: 'js/sql-injection',
          lang: 'JS',
          severity: 'Blocker',
          category: 'Vulnerability',
          title: 'SQL query built from untrusted user input',
          effort_minutes: 30,
          is_custom: false,
        },
        {
          id: 'js/no-eval',
          lang: 'JS',
          severity: 'Blocker',
          category: 'Vulnerability',
          title: 'Dynamic code execution via eval() or Function()',
          effort_minutes: 25,
          is_custom: false,
        },
      ],
      disabled_rules: [],
      custom_rules: [
        {
          id: 1,
          rule_id: 'acme/ban-legacy-cipher',
          lang: 'ts',
          severity: 'critical',
          category: 'vulnerability',
          title: 'Ban DES/RC4 ciphers',
          toml_source:
            '[[rules]]\nid = "acme/ban-legacy-cipher"\nlang = "ts"\nseverity = "critical"\ncategory = "vulnerability"\nmessage = "Legacy cipher banned"\npattern = "createCipheriv($ALG)"\nregex = "des|rc4"\n',
          enabled: true,
        },
      ],
    }
    this.rulesByProject = new Map([
      ['payments-api', rulesView],
      ['1', rulesView],
    ])

    const settingsView: ProjectSettingsView = {
      project: 'payments-api',
      gate_conditions: [
        { metric: 'NewBugs', op: 'Gt', threshold_scaled_100: 0 },
        { metric: 'NewVulnerabilities', op: 'Gt', threshold_scaled_100: 0 },
      ],
      fail_on_incomplete: false,
      repository_binding: 'acme/payments-api',
      installation_id: 991234,
      tokens: [
        {
          id: 3,
          name: 'github-actions-payments',
          token_type: 'project_analysis',
          project_key: 'payments-api',
          owner_username: 'admin',
          token_prefix: 'rlp_9a8b7c6d',
          expires_epoch: null,
          revoked: false,
        },
      ],
    }
    this.settingsByProject = new Map([
      ['payments-api', settingsView],
      ['1', settingsView],
    ])
  }

  setSessionRole(role: Role): void {
    this.session = {
      username: role === 'admin' ? 'admin' : 'alice',
      role,
      csrf_token: 'mock_csrf_token_0123456789abcdef',
    }
  }

  getCsrfToken(): string {
    return this.session?.csrf_token ?? ''
  }

  setCsrfToken(token: string): void {
    if (this.session) {
      this.session = { ...this.session, csrf_token: token }
    }
  }

  private requireSession(): SessionMe {
    if (!this.session) {
      throw new ApiHttpError(401, 'unauthorized', 'Authentication required')
    }
    return this.session
  }

  private requireAdmin(): SessionMe {
    const s = this.requireSession()
    if (s.role !== 'admin') {
      throw new ApiHttpError(403, 'forbidden', 'Administrator privileges required')
    }
    return s
  }

  async login(username: string, password: string): Promise<SessionMe> {
    if (username === 'throttled' || this.failedLogins >= 5) {
      throw new ApiHttpError(
        429,
        'too_many_requests',
        'Too many failed sign-in attempts; wait for exponential backoff before retrying.',
      )
    }
    if (password === 'wrong') {
      this.failedLogins += 1
      throw new ApiHttpError(401, 'unauthorized', 'Invalid username or password')
    }
    this.failedLogins = 0
    const role: Role = username.trim().toLowerCase() === 'admin' ? 'admin' : 'member'
    this.session = {
      username: username.trim().toLowerCase(),
      role,
      csrf_token: 'mock_csrf_token_0123456789abcdef',
    }
    return this.session
  }

  async logout(): Promise<void> {
    this.session = null
  }

  async me(): Promise<SessionMe | null> {
    return this.session
  }

  async listProjects(): Promise<ProjectSummary[]> {
    this.requireSession()
    return [...this.projects]
  }

  async createProject(req: CreateProjectRequest): Promise<ProjectSummary> {
    this.requireAdmin()
    const created: ProjectSummary = {
      id: this.projects.length + 1,
      key: req.key,
      name: req.name,
      main_branch: req.main_branch ?? 'main',
      gate_state: 'passed',
      bugs: 0,
      vulnerabilities: 0,
      code_smells: 0,
      coverage_scaled_100: null,
      duplicated_density_scaled_100: 0,
      incomplete_files: 0,
      last_commit: null,
      repository_binding: null,
    }
    this.projects.push(created)
    return created
  }

  async getProjectOverview(projectKey: string): Promise<ProjectOverview> {
    this.requireSession()
    const proj =
      this.projects.find((p) => p.key === projectKey || String(p.id) === projectKey) ??
      this.projects[0]!
    return {
      project: proj,
      metrics: [
        { metric: 'Files', value_scaled_100: 2400 },
        { metric: 'Ncloc', value_scaled_100: 318000 },
        { metric: 'NewBugs', value_scaled_100: 0 },
        { metric: 'NewVulnerabilities', value_scaled_100: proj.vulnerabilities * 100 },
        { metric: 'Coverage', value_scaled_100: proj.coverage_scaled_100 ?? 0 },
      ],
      recent_analyses: [
        {
          id: 12,
          branch: proj.main_branch,
          commit_sha: proj.last_commit ?? 'a1b2c3d4',
          gate_state: proj.gate_state,
          incomplete_files: proj.incomplete_files,
          files_scanned: 24,
          pull_request: null,
          head_sha: null,
          decoration_state: null,
        },
      ],
    }
  }

  async listProjectPulls(projectKey: string): Promise<PullRequestSummary[]> {
    this.requireSession()
    return [...(this.pullsByProject.get(projectKey) ?? [])]
  }

  async listProjectIssues(
    projectKey: string,
    filters: IssueFilterSearch,
  ): Promise<IssueDetail[]> {
    this.requireSession()
    const all = this.issuesByProject.get(projectKey) ?? []
    return all.filter((iss) => {
      if (filters.pr !== undefined && iss.pr !== filters.pr) return false
      if (filters.newOnly === true && !iss.is_new) return false
      if (filters.type && iss.category !== filters.type) return false
      if (filters.severity && iss.severity !== filters.severity) return false
      if (filters.status && iss.status !== filters.status) return false
      if (filters.lang && iss.lang !== filters.lang) return false
      if (filters.rule && iss.rule_id !== filters.rule) return false
      if (filters.search) {
        const needle = filters.search.toLowerCase()
        if (
          !iss.message.toLowerCase().includes(needle) &&
          !iss.path.toLowerCase().includes(needle) &&
          !iss.rule_id.toLowerCase().includes(needle)
        ) {
          return false
        }
      }
      return true
    })
  }

  async triageIssue(
    projectKey: string,
    issueId: number,
    req: TriageIssueRequest,
  ): Promise<TriageIssueResponse> {
    this.requireSession()
    const list = this.issuesByProject.get(projectKey) ?? []
    const found = list.find((i) => i.id === issueId)
    if (!found) {
      throw new ApiHttpError(404, 'not_found', `Issue ${issueId} not found`)
    }
    found.status = req.status
    found.reason = req.reason
    found.assignee = req.assignee

    const activeVulnsOrBugs = list.filter(
      (i) =>
        i.is_new &&
        (i.category === 'vulnerability' || i.category === 'bug') &&
        (i.status === 'open' || i.status === 'confirmed'),
    )
    const pull = (this.pullsByProject.get(projectKey) ?? [])[0]
    const nextGate: GateState =
      activeVulnsOrBugs.length > 0 ? 'failed' : (pull?.incomplete_files ?? 0) > 0 ? 'partial' : 'passed'
    if (pull) {
      pull.gate_state = nextGate
      if (pull.gate) {
        const newVulns = activeVulnsOrBugs.filter((i) => i.category === 'vulnerability').length
        pull.gate = {
          ...pull.gate,
          state: nextGate,
          conditions: pull.gate.conditions.map((c) =>
            c.metric === 'new_vulnerabilities'
              ? { ...c, observed_scaled_100: newVulns * 100, outcome: newVulns > 0 ? 'violated' : 'passed' }
              : c,
          ),
        }
      }
    }
    return {
      issue_id: issueId,
      status: found.status,
      gate_state: nextGate,
    }
  }

  async listProjectDependencies(projectKey: string): Promise<DependencyItem[]> {
    this.requireSession()
    return [...(this.depsByProject.get(projectKey) ?? [])]
  }

  async reviewDependency(
    projectKey: string,
    req: DependencyReviewRequest,
  ): Promise<void> {
    this.requireSession()
    const list = this.depsByProject.get(projectKey) ?? []
    const dep = list.find((d) => d.purl === req.purl)
    if (dep) {
      dep.review_status = req.status
      dep.review_reason = req.reason
    }
  }

  async getProjectRulesConfig(projectKey: string): Promise<ProjectRulesView> {
    this.requireSession()
    return (
      this.rulesByProject.get(projectKey) ?? {
        project: projectKey,
        split_pr_warning:
          "Server rule profiles and custom TOML rules apply only when CI runs 'redline scan --pull-rules'; secretless split PR scans (redline-scan-pr.yml) evaluate repository-committed rules only.",
        builtin_rules: [],
        disabled_rules: [],
        custom_rules: [],
      }
    )
  }

  async updateRuleProfile(projectKey: string, disabledRules: string[]): Promise<void> {
    this.requireAdmin()
    const cur = await this.getProjectRulesConfig(projectKey)
    cur.disabled_rules = [...disabledRules]
  }

  async createCustomRules(
    projectKey: string,
    tomlSource: string,
  ): Promise<CustomRuleRecord[]> {
    this.requireAdmin()
    if (!tomlSource.includes('[[rules]]')) {
      throw new ApiHttpError(400, 'invalid_toml', 'Custom rules must be valid TOML 1.0 [[rules]]')
    }
    const cur = await this.getProjectRulesConfig(projectKey)
    const rec: CustomRuleRecord = {
      id: cur.custom_rules.length + 1,
      rule_id: `acme/custom-${cur.custom_rules.length + 1}`,
      lang: 'ts',
      severity: 'major',
      category: 'code_smell',
      title: 'Custom TOML rule',
      toml_source: tomlSource,
      enabled: true,
    }
    cur.custom_rules.push(rec)
    return [...cur.custom_rules]
  }

  async getProjectSettings(projectKey: string): Promise<ProjectSettingsView> {
    this.requireSession()
    return (
      this.settingsByProject.get(projectKey) ?? {
        project: projectKey,
        gate_conditions: [],
        fail_on_incomplete: false,
        repository_binding: null,
        installation_id: null,
        tokens: [],
      }
    )
  }

  async updateQualityGate(
    projectKey: string,
    conditions: Condition[],
    failOnIncomplete: boolean,
  ): Promise<void> {
    this.requireAdmin()
    const cur = await this.getProjectSettings(projectKey)
    cur.gate_conditions = [...conditions]
    cur.fail_on_incomplete = failOnIncomplete
  }

  async bindGithubRepository(
    projectKey: string,
    repository: string,
    installationId: number | null,
  ): Promise<{ repository: string; installation_id: number | null }> {
    this.requireAdmin()
    const norm = repository.trim().toLowerCase()
    const cur = await this.getProjectSettings(projectKey)
    cur.repository_binding = norm
    cur.installation_id = installationId
    return { repository: norm, installation_id: installationId }
  }

  async createApiToken(req: CreateTokenRequest): Promise<CreatedApiToken> {
    const s = this.requireAdmin()
    const id = Date.now()
    const created: CreatedApiToken = {
      id,
      name: req.name,
      token_type: req.token_type,
      project_key: req.project_key,
      token_prefix: 'rlp_mock1234',
      plaintext_token: 'rlp_mock1234567890abcdef1234567890abcdef',
    }
    const key = req.project_key ?? 'payments-api'
    const cur = await this.getProjectSettings(key)
    cur.tokens.unshift({
      id,
      name: req.name,
      token_type: req.token_type,
      project_key: req.project_key,
      owner_username: s.username,
      token_prefix: created.token_prefix,
      expires_epoch: null,
      revoked: false,
    })
    return created
  }

  async revokeApiToken(tokenId: number): Promise<void> {
    this.requireAdmin()
    for (const st of this.settingsByProject.values()) {
      const tok = st.tokens.find((t) => t.id === tokenId)
      if (tok) tok.revoked = true
    }
  }
}
