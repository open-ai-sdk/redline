import { For, Show } from 'solid-js'
import type { TaintStep } from '../api/types'
import { CodeSnippet } from './CodeSnippet'

export interface TaintPathViewerProps {
  steps: TaintStep[]
}

function stepBadgeClass(kind: string): string {
  if (kind === 'source') return 'badge badge-warn'
  if (kind === 'sink') return 'badge badge-crit'
  return 'badge badge-info'
}

function stepBorderClass(kind: string): string {
  if (kind === 'source') return 'border-l-signal-warn'
  if (kind === 'sink') return 'border-l-crimson'
  return 'border-l-rule-strong'
}

/**
 * Cross-file taint flow viewer displaying every hop's `file_path:line:col`, kind (`source`,
 * `propagation`, `sink`), escaped message, cross-file boundary badge, and bounded `CodeSnippet`.
 * Uses strictly escaped JSX text bindings (zero `innerHTML`).
 */
export function TaintPathViewer(props: TaintPathViewerProps) {
  return (
    <Show when={props.steps.length > 0}>
      <div class="mt-4 border-t border-rule pt-4" data-testid="taint-path-viewer">
        <div class="mb-3 flex items-center justify-between gap-2">
          <h4 class="m-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-crimson-bright">
            Data-Flow / Taint Trace ({props.steps.length} hops)
          </h4>
          <span class="text-[10px] uppercase tracking-[0.1em] text-ink-3">
            source → propagation → sink
          </span>
        </div>

        <div class="space-y-2.5">
          <For each={props.steps}>
            {(step, idx) => {
              const crossedFile = () => {
                const i = idx()
                if (i === 0) return false
                const prev = props.steps[i - 1]
                return prev !== undefined && prev.file_path !== step.file_path
              }
              return (
                <div
                  class={`rounded-[2px] border border-rule border-l-2 bg-[#080808] p-3 ${stepBorderClass(step.kind)}`}
                  data-testid={`taint-hop-${idx()}`}
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <span class={stepBadgeClass(step.kind)}>
                      #{idx() + 1} {step.kind}
                    </span>
                    <span class="mono text-xs font-medium text-bone">
                      {step.file_path}:{step.line}:{step.col}
                    </span>
                    <Show when={crossedFile()}>
                      <span class="badge badge-crit">cross-file hop</span>
                    </Show>
                  </div>
                  <div class="mt-2 text-xs text-ink-2">{step.message}</div>
                  <CodeSnippet snippet={step.snippet} />
                </div>
              )
            }}
          </For>
        </div>
      </div>
    </Show>
  )
}
