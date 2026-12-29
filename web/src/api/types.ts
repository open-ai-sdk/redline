/**
 * Canonical TypeScript API types & runtime contract validators derived directly
 * from `redline/docs/api-contract.json` (Phase 4 <-> Phase 5 contract).
 */

export const CSRF_HEADER_NAME = 'X-Redline-CSRF' as const

export const LANG_VALUES = ['ts', 'js', 'go', 'rust', 'kotlin', 'dart', 'swift'] as const
export type Lang = (typeof LANG_VALUES)[number]

export const SEVERITY_VALUES = ['blocker', 'critical', 'major', 'minor', 'info'] as const
export type Severity = (typeof SEVERITY_VALUES)[number]

export const CATEGORY_VALUES = ['bug', 'vulnerability', 'code_smell'] as const
export type Category = (typeof CATEGORY_VALUES)[number]

/** Unified 5-state IssueStatus across core, server, and web UI. */
export const ISSUE_STATUS_VALUES = [
  'open',
  'confirmed',
  'accepted',
  'false_positive',
  'fixed',
] as const
export type IssueStatus = (typeof ISSUE_STATUS_VALUES)[number]

/** Manual triage actions available in UI (`fixed` is server-managed on rescan). */
export const MANUAL_TRIAGE_STATUS_VALUES = [
  'open',
  'confirmed',
  'accepted',
  'false_positive',
] as const
export type ManualTriageStatus = (typeof MANUAL_TRIAGE_STATUS_VALUES)[number]

/** `error` means the PR head has no usable scan result. It is not a verdict. */
export const GATE_STATE_VALUES = ['passed', 'failed', 'partial', 'error'] as const
export type GateState = (typeof GATE_STATE_VALUES)[number]

export const CONDITION_OUTCOME_VALUES = ['passed', 'violated', 'omitted'] as const
export type ConditionOutcome = (typeof CONDITION_OUTCOME_VALUES)[number]

export const OMITTED_REASON_VALUES = [
  'small_change',
  'coverage_missing',
  'no_new_coverable_lines',
  'metric_missing',
] as const
export type OmittedReason = (typeof OMITTED_REASON_VALUES)[number]

export const SCAN_ERROR_KIND_VALUES = [
  'scan_failed',
  'artifact_missing',
  'upload_failed',
  'checkout_mismatch',
] as const
export type ScanErrorKind = (typeof SCAN_ERROR_KIND_VALUES)[number]

export const IDENTITY_STATE_VALUES = ['matched', 'mismatched', 'unreported'] as const
export type IdentityState = (typeof IDENTITY_STATE_VALUES)[number]

export const COVERAGE_STATE_VALUES = [
  'unknown',
  'reported',
  'not_reported',
  'malformed',
  'unmatched',
] as const
export type CoverageState = (typeof COVERAGE_STATE_VALUES)[number]

export const ROLE_VALUES = ['admin', 'member'] as const
export type Role = (typeof ROLE_VALUES)[number]

export const DECORATION_STATE_VALUES = [
  'pending',
  'posted',
  'failed',
  'not_posted',
  'superseded',
] as const
export type DecorationState = (typeof DECORATION_STATE_VALUES)[number]

export const ADVISORY_STATUS_VALUES = ['clean', 'vulnerable', 'unchecked'] as const
export type AdvisoryStatus = (typeof ADVISORY_STATUS_VALUES)[number]

export const DEPENDENCY_REVIEW_STATUS_VALUES = [
  'open',
  'accepted',
  'false_positive',
] as const
export type DependencyReviewStatus = (typeof DEPENDENCY_REVIEW_STATUS_VALUES)[number]

export const TOKEN_TYPE_VALUES = [
  'project_analysis',
  'user',
  'global_analysis',
] as const
export type TokenType = (typeof TOKEN_TYPE_VALUES)[number]

export const DEEP_LINK_QUERY_PARAMS = [
  'pr',
  'newOnly',
  'type',
  'severity',
  'status',
  'lang',
  'rule',
  'search',
] as const

export interface SessionMe {
  username: string
  role: Role
  csrf_token: string
}

export interface ProjectSummary {
  id: number
  key: string
  name: string
  main_branch: string
  gate_state: GateState
  bugs: number
  vulnerabilities: number
  code_smells: number
  coverage_scaled_100: number | null
  duplicated_density_scaled_100: number
  incomplete_files: number
  last_commit: string | null
  repository_binding: string | null
}

export interface MetricValue {
  metric: string
  value_scaled_100: number
}

export interface RecentAnalysis {
  id: number
  branch: string
  commit_sha: string
  gate_state: GateState
  incomplete_files: number
  files_scanned: number
  pull_request: number | null
  head_sha: string | null
  decoration_state: DecorationState | null
}

export interface ProjectOverview {
  project: ProjectSummary
  metrics: MetricValue[]
  recent_analyses: RecentAnalysis[]
}

export interface HighlightRange {
  line: number
  start_col: number
  end_col: number
}

export interface SourceSnippet {
  start_line: number
  lines: string[]
  highlight_ranges: HighlightRange[]
  truncated: boolean
}

export interface TaintStep {
  file_path: string
  line: number
  col: number
  end_line: number
  end_col: number
  kind: string
  message: string
  snippet: SourceSnippet
}

export interface IssueDetail {
  id: number
  fingerprint: string
  rule_id: string
  severity: Severity
  category: Category
  status: IssueStatus
  reason: string | null
  assignee: string | null
  message: string
  path: string
  line: number
  col: number
  end_line: number
  end_col: number
  effort_minutes: number
  is_new: boolean
  /** Latest human verdict. Unlike `status`, it survives the finding being fixed. */
  reviewed_as?: ManualTriageStatus | null
  snippet: SourceSnippet
  taint_steps: TaintStep[]
}

/** Canonical URL search param schema for `/projects/$projectId/issues`. */
export interface IssueFilterSearch {
  pr?: number
  newOnly?: boolean
  type?: Category
  severity?: Severity
  status?: IssueStatus
  lang?: Lang
  rule?: string
  search?: string
}

export interface TriageIssueRequest {
  status: ManualTriageStatus
  reason: string | null
  assignee: string | null
  analysis_id: number | null
}

export interface TriageIssueResponse {
  issue_id: number
  status: IssueStatus
  gate_state: GateState
}

export interface ConditionDiagnostic {
  metric: string
  op: 'gt' | 'lt'
  threshold_scaled_100: number
  observed_scaled_100: number | null
  outcome: ConditionOutcome
  reason: OmittedReason | null
}

export interface GateDiagnostics {
  state: GateState
  /** Independent of `state`: a scan can violate a condition and still be partial. */
  complete: boolean
  incomplete_files: number
  worker_crashes: number
  fail_on_incomplete: boolean
  conditions: ConditionDiagnostic[]
}

export interface PullRequestSummary {
  analysis_id: number
  pull_request: number
  base_branch: string
  head_sha: string | null
  gate_state: GateState
  incomplete_files: number
  new_issues: number
  decoration_state: DecorationState
  last_error: string | null
  is_current: boolean
  gate: GateDiagnostics | null
  error_kind: ScanErrorKind | null
  scanner_version: string | null
  profile_sha256: string | null
  checkout_sha: string | null
  merge_base_sha: string | null
  identity_state: IdentityState
  coverage_state: CoverageState
  coverage_scaled_100: number | null
  new_coverage_scaled_100: number | null
}

export interface DependencyItem {
  id: number
  ecosystem: string
  name: string
  version: string
  purl: string
  direct: boolean
  license: string
  lockfile_path: string
  advisory_status: AdvisoryStatus
  advisory_ids: string[]
  review_status: DependencyReviewStatus
  review_reason: string | null
}

export interface DependencyReviewRequest {
  purl: string
  status: DependencyReviewStatus
  reason: string | null
}

export interface BuiltinRuleMeta {
  id: string
  lang: string
  severity: string
  category: string
  title: string
  effort_minutes: number
  is_custom: boolean
}

export interface CustomRuleRecord {
  id: number
  rule_id: string
  lang: Lang
  severity: Severity
  category: Category
  title: string
  toml_source: string
  enabled: boolean
}

export interface ProjectRulesView {
  project: string
  split_pr_warning: string
  builtin_rules: BuiltinRuleMeta[]
  disabled_rules: string[]
  custom_rules: CustomRuleRecord[]
}

export interface Condition {
  metric: string
  op: 'Gt' | 'Lt'
  threshold_scaled_100: number
}

export interface ApiTokenView {
  id: number
  name: string
  token_type: TokenType
  project_key: string | null
  owner_username: string
  token_prefix: string
  expires_epoch: number | null
  revoked: boolean
}

export interface CreatedApiToken {
  id: number
  name: string
  token_type: TokenType
  project_key: string | null
  token_prefix: string
  plaintext_token: string
}

export interface ProjectSettingsView {
  project: string
  gate_conditions: Condition[]
  fail_on_incomplete: boolean
  repository_binding: string | null
  installation_id: number | null
  tokens: ApiTokenView[]
}

export interface CreateProjectRequest {
  key: string
  name: string
  main_branch: string | null
}

export interface CreateTokenRequest {
  name: string
  token_type: TokenType
  project_key: string | null
  expires_days: number | null
}

export class ApiHttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiHttpError'
    this.status = status
    this.code = code
  }
}

export interface RedlineApiClient {
  getCsrfToken(): string
  setCsrfToken(token: string): void
  login(username: string, password: string): Promise<SessionMe>
  logout(): Promise<void>
  me(): Promise<SessionMe | null>
  listProjects(): Promise<ProjectSummary[]>
  createProject(req: CreateProjectRequest): Promise<ProjectSummary>
  getProjectOverview(projectKey: string): Promise<ProjectOverview>
  listProjectPulls(projectKey: string): Promise<PullRequestSummary[]>
  listProjectIssues(projectKey: string, filters: IssueFilterSearch): Promise<IssueDetail[]>
  triageIssue(
    projectKey: string,
    issueId: number,
    req: TriageIssueRequest,
  ): Promise<TriageIssueResponse>
  listProjectDependencies(projectKey: string): Promise<DependencyItem[]>
  reviewDependency(projectKey: string, req: DependencyReviewRequest): Promise<void>
  getProjectRulesConfig(projectKey: string): Promise<ProjectRulesView>
  updateRuleProfile(projectKey: string, disabledRules: string[]): Promise<void>
  createCustomRules(projectKey: string, tomlSource: string): Promise<CustomRuleRecord[]>
  getProjectSettings(projectKey: string): Promise<ProjectSettingsView>
  updateQualityGate(
    projectKey: string,
    conditions: Condition[],
    failOnIncomplete: boolean,
  ): Promise<void>
  bindGithubRepository(
    projectKey: string,
    repository: string,
    installationId: number | null,
  ): Promise<{ repository: string; installation_id: number | null }>
  createApiToken(req: CreateTokenRequest): Promise<CreatedApiToken>
  revokeApiToken(tokenId: number): Promise<void>
}

// ---------------------------------------------------------------------------
// Runtime validators & URL search parser (shared by router & contract tests)
// ---------------------------------------------------------------------------

function isOneOf<T extends string>(arr: readonly T[], val: unknown): val is T {
  return typeof val === 'string' && (arr as readonly string[]).includes(val)
}

export function validateIssueSearch(raw: Record<string, unknown>): IssueFilterSearch {
  const out: IssueFilterSearch = {}
  if (raw.pr !== undefined && raw.pr !== '') {
    const n = typeof raw.pr === 'number' ? raw.pr : Number(raw.pr)
    if (Number.isInteger(n) && n >= 1) out.pr = n
  }
  if (raw.newOnly === true || raw.newOnly === 'true') {
    out.newOnly = true
  } else if (raw.newOnly === false || raw.newOnly === 'false') {
    out.newOnly = false
  }
  if (isOneOf(CATEGORY_VALUES, raw.type)) out.type = raw.type
  if (isOneOf(SEVERITY_VALUES, raw.severity)) out.severity = raw.severity
  if (isOneOf(ISSUE_STATUS_VALUES, raw.status)) out.status = raw.status
  if (isOneOf(LANG_VALUES, raw.lang)) out.lang = raw.lang
  if (typeof raw.rule === 'string' && raw.rule.trim().length > 0) out.rule = raw.rule.trim()
  if (typeof raw.search === 'string' && raw.search.trim().length > 0) {
    out.search = raw.search.trim()
  }
  return out
}

export function isValidSourceSnippet(v: unknown): v is SourceSnippet {
  if (!v || typeof v !== 'object') return false
  const s = v as Record<string, unknown>
  return (
    typeof s.start_line === 'number' &&
    Array.isArray(s.lines) &&
    s.lines.every((l) => typeof l === 'string') &&
    Array.isArray(s.highlight_ranges) &&
    typeof s.truncated === 'boolean'
  )
}

export function isValidIssueDetail(v: unknown): v is IssueDetail {
  if (!v || typeof v !== 'object') return false
  const i = v as Record<string, unknown>
  return (
    typeof i.id === 'number' &&
    typeof i.fingerprint === 'string' &&
    i.fingerprint.length === 64 &&
    typeof i.rule_id === 'string' &&
    isOneOf(SEVERITY_VALUES, i.severity) &&
    isOneOf(CATEGORY_VALUES, i.category) &&
    isOneOf(ISSUE_STATUS_VALUES, i.status) &&
    typeof i.message === 'string' &&
    typeof i.path === 'string' &&
    typeof i.line === 'number' &&
    typeof i.is_new === 'boolean' &&
    isValidSourceSnippet(i.snippet) &&
    Array.isArray(i.taint_steps) &&
    i.taint_steps.every(
      (t) =>
        t &&
        typeof t === 'object' &&
        typeof (t as Record<string, unknown>).file_path === 'string' &&
        typeof (t as Record<string, unknown>).line === 'number' &&
        typeof (t as Record<string, unknown>).kind === 'string' &&
        isValidSourceSnippet((t as Record<string, unknown>).snippet),
    )
  )
}

export function isValidProjectSummary(v: unknown): v is ProjectSummary {
  if (!v || typeof v !== 'object') return false
  const p = v as Record<string, unknown>
  return (
    typeof p.id === 'number' &&
    typeof p.key === 'string' &&
    typeof p.name === 'string' &&
    typeof p.main_branch === 'string' &&
    isOneOf(GATE_STATE_VALUES, p.gate_state) &&
    typeof p.bugs === 'number' &&
    typeof p.vulnerabilities === 'number' &&
    typeof p.code_smells === 'number' &&
    typeof p.incomplete_files === 'number'
  )
}

function isValidGateDiagnostics(v: unknown): v is GateDiagnostics {
  if (!v || typeof v !== 'object') return false
  const g = v as Record<string, unknown>
  return (
    isOneOf(GATE_STATE_VALUES, g.state) &&
    typeof g.complete === 'boolean' &&
    Array.isArray(g.conditions) &&
    g.conditions.every(
      (c: Record<string, unknown>) =>
        typeof c.metric === 'string' &&
        isOneOf(CONDITION_OUTCOME_VALUES, c.outcome) &&
        (c.outcome === 'omitted') === isOneOf(OMITTED_REASON_VALUES, c.reason),
    )
  )
}

export function isValidPullRequestSummary(v: unknown): v is PullRequestSummary {
  if (!v || typeof v !== 'object') return false
  const pr = v as Record<string, unknown>
  return (
    typeof pr.analysis_id === 'number' &&
    typeof pr.pull_request === 'number' &&
    typeof pr.base_branch === 'string' &&
    isOneOf(GATE_STATE_VALUES, pr.gate_state) &&
    isOneOf(DECORATION_STATE_VALUES, pr.decoration_state) &&
    typeof pr.is_current === 'boolean' &&
    isOneOf(IDENTITY_STATE_VALUES, pr.identity_state) &&
    isOneOf(COVERAGE_STATE_VALUES, pr.coverage_state) &&
    (pr.error_kind === null || isOneOf(SCAN_ERROR_KIND_VALUES, pr.error_kind)) &&
    (pr.gate === null || isValidGateDiagnostics(pr.gate))
  )
}

export function isValidDependencyItem(v: unknown): v is DependencyItem {
  if (!v || typeof v !== 'object') return false
  const d = v as Record<string, unknown>
  return (
    typeof d.id === 'number' &&
    typeof d.purl === 'string' &&
    isOneOf(ADVISORY_STATUS_VALUES, d.advisory_status) &&
    isOneOf(DEPENDENCY_REVIEW_STATUS_VALUES, d.review_status) &&
    Array.isArray(d.advisory_ids)
  )
}

export function formatScaled100(valScaled100: number | null | undefined, suffix = ''): string {
  if (valScaled100 === null || valScaled100 === undefined) return '—'
  const whole = valScaled100 / 100
  const formatted = Number.isInteger(whole) ? String(whole) : whole.toFixed(1)
  return `${formatted}${suffix}`
}
