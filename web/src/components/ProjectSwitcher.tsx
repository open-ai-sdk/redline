import { useQuery } from '@tanstack/solid-query'
import { useLocation, useNavigate } from '@tanstack/solid-router'
import { Check, ChevronsUpDown, FolderGit2, LayoutGrid } from 'lucide-solid'
import { For, Show } from 'solid-js'
import { useRedlineApp } from '../api/context'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

function gateDotClass(state?: string): string {
  if (state === 'passed') return 'bg-signal-ok'
  if (state === 'failed') return 'bg-crimson'
  if (state === 'partial') return 'bg-signal-warn'
  return 'bg-ink-3'
}

export interface ProjectSwitcherProps {
  activeProjectId: string | null
  onNavigate?: () => void
}

export function ProjectSwitcher(props: ProjectSwitcherProps) {
  const app = useRedlineApp()
  const navigate = useNavigate()
  const location = useLocation()

  const projectsQuery = useQuery(() => ({
    queryKey: ['projects'],
    queryFn: () => app.api.listProjects(),
  }))

  const activeProject = () => {
    const id = props.activeProjectId
    if (!id) return null
    return (
      (projectsQuery.data ?? []).find((p) => p.key === id || String(p.id) === id) ?? null
    )
  }

  const switchToProject = (projectKey: string) => {
    // Preserve current sub-route (issues/pulls/rules/dependencies/settings) when switching projects
    const parts = location().pathname.split('/').filter(Boolean)
    const sub = parts[0] === 'projects' && parts[2] ? parts[2] : ''
    props.onNavigate?.()
    if (sub === 'issues') {
      void navigate({ to: '/projects/$projectId/issues', params: { projectId: projectKey } })
    } else if (sub === 'pulls') {
      void navigate({ to: '/projects/$projectId/pulls', params: { projectId: projectKey } })
    } else if (sub === 'rules') {
      void navigate({ to: '/projects/$projectId/rules', params: { projectId: projectKey } })
    } else if (sub === 'dependencies') {
      void navigate({
        to: '/projects/$projectId/dependencies',
        params: { projectId: projectKey },
      })
    } else if (sub === 'settings') {
      void navigate({ to: '/projects/$projectId/settings', params: { projectId: projectKey } })
    } else {
      void navigate({ to: '/projects/$projectId', params: { projectId: projectKey } })
    }
  }

  return (
    <DropdownMenu gutter={6} placement="bottom-start">
      <DropdownMenuTrigger
        data-testid="project-switcher-trigger"
        class="group flex w-full items-center justify-between gap-2 rounded-[2px] border border-rule-strong bg-[#090909] px-2.5 py-2 text-left transition-colors hover:border-crimson/70 hover:bg-charcoal focus-visible:outline-2 focus-visible:outline-crimson"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-rule-strong bg-carbon text-crimson-bright">
            <Show when={activeProject()} fallback={<LayoutGrid size={14} strokeWidth={1.75} />}>
              <FolderGit2 size={14} strokeWidth={1.75} />
            </Show>
          </div>
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-semibold text-bone leading-tight">
              {activeProject()?.name ??
                (props.activeProjectId ? props.activeProjectId : 'All Projects')}
            </div>
            <div class="mt-0.5 flex items-center gap-1.5 truncate text-[10px] uppercase tracking-[0.08em] text-ink-3">
              <Show when={activeProject()}>
                {(p) => (
                  <>
                    <span
                      class={`inline-block h-1.5 w-1.5 rounded-full ${gateDotClass(p().gate_state)}`}
                      aria-hidden="true"
                    />
                    <span class="truncate">{p().key}</span>
                  </>
                )}
              </Show>
              <Show when={!activeProject()}>
                <span>{(projectsQuery.data ?? []).length} targets</span>
              </Show>
            </div>
          </div>
        </div>
        <ChevronsUpDown
          size={14}
          strokeWidth={1.75}
          class="shrink-0 text-ink-3 transition-colors group-hover:text-bone"
        />
      </DropdownMenuTrigger>

      <DropdownMenuContent class="w-[228px]" data-testid="project-switcher-menu">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Switch Target</DropdownMenuLabel>
          <For
            each={projectsQuery.data ?? []}
            fallback={
              <div class="px-2.5 py-2 text-xs text-ink-3">
                {projectsQuery.isLoading ? 'Loading projects…' : 'No projects found'}
              </div>
            }
          >
            {(proj) => {
              const isSelected = () =>
                props.activeProjectId === proj.key ||
                props.activeProjectId === String(proj.id)
              return (
                <DropdownMenuItem
                  data-testid={`switch-project-${proj.key}`}
                  onSelect={() => switchToProject(proj.key)}
                >
                  <span
                    class={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${gateDotClass(proj.gate_state)}`}
                    aria-hidden="true"
                  />
                  <div class="min-w-0 flex-1">
                    <div class="truncate font-medium text-bone">{proj.name}</div>
                    <div class="truncate text-[10px] text-ink-3">{proj.key}</div>
                  </div>
                  <Show when={isSelected()}>
                    <Check size={14} strokeWidth={2} class="shrink-0 text-crimson-bright" />
                  </Show>
                </DropdownMenuItem>
              )
            }}
          </For>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            props.onNavigate?.()
            void navigate({ to: '/projects' })
          }}
        >
          <LayoutGrid size={14} strokeWidth={1.75} class="text-ink-2" />
          <span>View all projects</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
