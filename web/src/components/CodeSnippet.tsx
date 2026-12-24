import { For, Show } from 'solid-js'
import type { HighlightRange, SourceSnippet } from '../api/types'

export interface CodeSnippetProps {
  snippet: SourceSnippet
  filePath?: string
}

interface LineSegments {
  before: string
  highlighted: string
  after: string
  isHighlightedLine: boolean
}

function splitHighlightedLine(
  lineText: string,
  lineNo: number,
  ranges: HighlightRange[],
): LineSegments {
  const match = ranges.find((r) => r.line === lineNo)
  if (!match) {
    return {
      before: lineText,
      highlighted: '',
      after: '',
      isHighlightedLine: false,
    }
  }
  const startIdx = Math.max(0, Math.min(lineText.length, match.start_col - 1))
  const endIdx = Math.max(startIdx, Math.min(lineText.length, match.end_col - 1))
  if (endIdx <= startIdx) {
    return {
      before: lineText,
      highlighted: '',
      after: '',
      isHighlightedLine: true,
    }
  }
  return {
    before: lineText.slice(0, startIdx),
    highlighted: lineText.slice(startIdx, endIdx),
    after: lineText.slice(endIdx),
    isHighlightedLine: true,
  }
}

/**
 * Renders a bounded `SourceSnippet` strictly as escaped SolidJS JSX text nodes (zero `innerHTML`).
 */
export function CodeSnippet(props: CodeSnippetProps) {
  return (
    <div class="snippet-box" data-testid="code-snippet">
      <Show when={props.filePath}>
        <div class="snippet-header">
          <span class="mono text-bone">{props.filePath}</span>
          <span class="text-[10px] uppercase tracking-[0.12em] text-ink-3">excerpt</span>
        </div>
      </Show>
      <div class="py-1">
        <For each={props.snippet.lines}>
          {(lineText, idx) => {
            const lineNo = () => props.snippet.start_line + idx()
            const segs = () =>
              splitHighlightedLine(lineText, lineNo(), props.snippet.highlight_ranges)
            return (
              <div
                class={`snippet-line ${segs().isHighlightedLine ? 'snippet-line-highlighted' : ''}`}
              >
                <span class="snippet-lineno">{lineNo()}</span>
                <span class="text-bone">
                  {segs().before}
                  <Show when={segs().highlighted.length > 0}>
                    <mark class="snippet-span-mark">{segs().highlighted}</mark>
                  </Show>
                  {segs().after}
                </span>
              </div>
            )
          }}
        </For>
      </div>
      <Show when={props.snippet.truncated}>
        <div class="border-t border-rule bg-carbon px-2.5 py-1 text-[11px] text-ink-3">
          … snippet truncated to bounded window
        </div>
      </Show>
    </div>
  )
}
