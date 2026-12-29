import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ADVISORY_STATUS_VALUES,
  CATEGORY_VALUES,
  CONDITION_OUTCOME_VALUES,
  COVERAGE_STATE_VALUES,
  CSRF_HEADER_NAME,
  DECORATION_STATE_VALUES,
  DEEP_LINK_QUERY_PARAMS,
  DEPENDENCY_REVIEW_STATUS_VALUES,
  GATE_STATE_VALUES,
  IDENTITY_STATE_VALUES,
  ISSUE_STATUS_VALUES,
  isValidDependencyItem,
  isValidIssueDetail,
  isValidProjectSummary,
  isValidPullRequestSummary,
  LANG_VALUES,
  MANUAL_TRIAGE_STATUS_VALUES,
  OMITTED_REASON_VALUES,
  ROLE_VALUES,
  SCAN_ERROR_KIND_VALUES,
  SEVERITY_VALUES,
  TOKEN_TYPE_VALUES,
} from '../types'

describe('Phase 4 <-> Phase 5 docs/api-contract.json snapshot alignment', () => {
  const contractPath = path.resolve(
    import.meta.dirname,
    '../../../../docs/api-contract.json',
  )
  const raw = fs.readFileSync(contractPath, 'utf-8')
  const contract = JSON.parse(raw) as {
    contractVersion: string
    csrf: {
      headerName: string
      sameSite: string
      httpOnly: boolean
      requiredOnMethods: string[]
    }
    enums: Record<string, string[]>
    deepLinkQuerySchema: { route: string; params: string[] }
    fixtures: Record<string, unknown>
  }

  it('aligns CSRF header, SameSite=Strict policy, and canonical deep-link query schema', () => {
    expect(contract.csrf.headerName).toBe(CSRF_HEADER_NAME)
    expect(contract.csrf.sameSite).toBe('Strict')
    expect(contract.csrf.httpOnly).toBe(true)
    expect(contract.csrf.requiredOnMethods).toEqual(['POST', 'PUT', 'PATCH', 'DELETE'])
    expect(contract.deepLinkQuerySchema.params).toEqual([...DEEP_LINK_QUERY_PARAMS])
  })

  it('aligns every enum definition (5-state IssueStatus, partial GateState, superseded DecorationState, unchecked AdvisoryStatus)', () => {
    expect(contract.enums.Lang).toEqual([...LANG_VALUES])
    expect(contract.enums.Severity).toEqual([...SEVERITY_VALUES])
    expect(contract.enums.Category).toEqual([...CATEGORY_VALUES])
    expect(contract.enums.IssueStatus).toEqual([...ISSUE_STATUS_VALUES])
    expect(contract.enums.ManualTriageStatus).toEqual([...MANUAL_TRIAGE_STATUS_VALUES])
    expect(contract.enums.GateState).toEqual([...GATE_STATE_VALUES])
    expect(contract.enums.Role).toEqual([...ROLE_VALUES])
    expect(contract.enums.DecorationState).toEqual([...DECORATION_STATE_VALUES])
    expect(contract.enums.AdvisoryStatus).toEqual([...ADVISORY_STATUS_VALUES])
    expect(contract.enums.DependencyReviewStatus).toEqual([...DEPENDENCY_REVIEW_STATUS_VALUES])
    expect(contract.enums.TokenType).toEqual([...TOKEN_TYPE_VALUES])
    expect(contract.enums.ConditionOutcome).toEqual([...CONDITION_OUTCOME_VALUES])
    expect(contract.enums.OmittedReason).toEqual([...OMITTED_REASON_VALUES])
    expect(contract.enums.ScanErrorKind).toEqual([...SCAN_ERROR_KIND_VALUES])
    expect(contract.enums.IdentityState).toEqual([...IDENTITY_STATE_VALUES])
    expect(contract.enums.CoverageState).toEqual([...COVERAGE_STATE_VALUES])
  })

  it('validates all sample server payload fixtures against types.ts decoders', () => {
    expect(isValidProjectSummary(contract.fixtures.projectSummary)).toBe(true)
    expect(isValidIssueDetail(contract.fixtures.issueDetail)).toBe(true)
    expect(isValidPullRequestSummary(contract.fixtures.pullRequestSummary)).toBe(true)
    expect(isValidPullRequestSummary(contract.fixtures.pullRequestScanError)).toBe(true)
    expect(isValidDependencyItem(contract.fixtures.dependencyItem)).toBe(true)

    const rulesView = contract.fixtures.rulesView as { split_pr_warning: string }
    expect(rulesView.split_pr_warning).toContain('--pull-rules')
  })
})
