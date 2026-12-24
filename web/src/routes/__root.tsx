import {
  createRootRoute,
  Link,
  Outlet,
  useLocation,
  useNavigate,
} from '@tanstack/solid-router'
import {
  Activity,
  Bug,
  FolderGit2,
  GitPullRequest,
  LogOut,
  Menu,
  Package,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { useRedlineApp } from '../api/context'
import { ProjectSwitcher } from '../components/ProjectSwitcher'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
} from '../components/ui/sidebar'

function extractProjectIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean)
  if (parts[0] === 'projects' && parts[1]) {
    return decodeURIComponent(parts[1])
  }
  return null
}

function RootLayout() {
  const app = useRedlineApp()
  const location = useLocation()
  const navigate = useNavigate()
  const [mobileMenuOpen, setMobileMenuOpen] = createSignal(false)

  const activeProjectId = () => extractProjectIdFromPath(location().pathname)
  const closeMobile = () => setMobileMenuOpen(false)

  const handleLogout = async () => {
    try {
      await app.api.logout()
    } finally {
      app.setSession(null)
      closeMobile()
      void navigate({ to: '/login' })
    }
  }

  const sidebarLinkClass =
    'relative flex w-full items-center gap-2.5 rounded-[2px] px-2.5 py-2 text-xs font-medium tracking-[0.04em] text-ink-2 transition-colors hover:bg-charcoal hover:text-bone'
  const sidebarActiveClass =
    'relative flex w-full items-center gap-2.5 rounded-[2px] px-2.5 py-2 text-xs font-semibold tracking-[0.04em] text-bone bg-crimson-wash shadow-[inset_2px_0_0_#dc1f3a]'

  const renderSidebarBody = () => (
    <Sidebar class="w-[240px]">
      <div class="h-[2px] w-full shrink-0 bg-gradient-to-r from-crimson via-crimson-bright to-crimson/20" />
      <SidebarHeader>
        <div class="flex items-center justify-between">
          <Link to="/projects" class="brand" aria-label="Redline home" onClick={closeMobile}>
            <span class="brand-mark" aria-hidden="true" />
            <span>REDLINE</span>
            <span class="brand-tag">RED</span>
          </Link>
          <button
            type="button"
            class="inline-flex h-8 w-8 items-center justify-center rounded-[2px] border border-rule text-ink-2 hover:text-bone md:hidden"
            aria-label="Close navigation menu"
            onClick={closeMobile}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <ProjectSwitcher activeProjectId={activeProjectId()} onNavigate={closeMobile} />
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <Link
                to="/projects"
                class={sidebarLinkClass}
                activeProps={{ class: sidebarActiveClass }}
                activeOptions={{ exact: true }}
                onClick={closeMobile}
              >
                <FolderGit2 size={15} strokeWidth={1.75} />
                <span>Projects</span>
              </Link>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>

        <Show when={activeProjectId()}>
          {(pid) => (
            <SidebarGroup>
              <SidebarGroupLabel>Target</SidebarGroupLabel>
              <SidebarMenu>
                <SidebarMenuItem>
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: pid() }}
                    class={sidebarLinkClass}
                    activeProps={{ class: sidebarActiveClass }}
                    activeOptions={{ exact: true }}
                    onClick={closeMobile}
                  >
                    <Activity size={15} strokeWidth={1.75} />
                    <span>Overview</span>
                  </Link>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <Link
                    to="/projects/$projectId/issues"
                    params={{ projectId: pid() }}
                    class={sidebarLinkClass}
                    activeProps={{ class: sidebarActiveClass }}
                    onClick={closeMobile}
                  >
                    <Bug size={15} strokeWidth={1.75} />
                    <span>Issues</span>
                  </Link>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <Link
                    to="/projects/$projectId/pulls"
                    params={{ projectId: pid() }}
                    class={sidebarLinkClass}
                    activeProps={{ class: sidebarActiveClass }}
                    onClick={closeMobile}
                  >
                    <GitPullRequest size={15} strokeWidth={1.75} />
                    <span>Pull Requests</span>
                  </Link>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <Link
                    to="/projects/$projectId/rules"
                    params={{ projectId: pid() }}
                    class={sidebarLinkClass}
                    activeProps={{ class: sidebarActiveClass }}
                    onClick={closeMobile}
                  >
                    <ShieldAlert size={15} strokeWidth={1.75} />
                    <span>Rules</span>
                  </Link>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <Link
                    to="/projects/$projectId/dependencies"
                    params={{ projectId: pid() }}
                    class={sidebarLinkClass}
                    activeProps={{ class: sidebarActiveClass }}
                    onClick={closeMobile}
                  >
                    <Package size={15} strokeWidth={1.75} />
                    <span>Dependencies</span>
                  </Link>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <Link
                    to="/projects/$projectId/settings"
                    params={{ projectId: pid() }}
                    class={sidebarLinkClass}
                    activeProps={{ class: sidebarActiveClass }}
                    onClick={closeMobile}
                  >
                    <Settings size={15} strokeWidth={1.75} />
                    <span>Settings</span>
                  </Link>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
          )}
        </Show>
      </SidebarContent>

      <SidebarFooter>
        <Show when={app.session()}>
          {(sess) => (
            <div class="flex flex-col gap-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="badge badge-neutral" data-testid="session-role-badge">
                  <span
                    class="inline-block h-1.5 w-1.5 rounded-full bg-crimson"
                    aria-hidden="true"
                  />
                  {sess().username} ({sess().role})
                </span>
              </div>
              <button
                type="button"
                class="btn w-full justify-start gap-2"
                onClick={() => void handleLogout()}
              >
                <LogOut size={14} strokeWidth={1.75} />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </Show>
      </SidebarFooter>
    </Sidebar>
  )

  return (
    <Show
      when={app.session()}
      fallback={
        <div class="app-shell">
          <div class="h-[2px] w-full bg-gradient-to-r from-crimson via-crimson-bright to-crimson/20" />
          <main class="main-container flex items-center justify-center">
            <Outlet />
          </main>
          <footer class="footer-bar">
            <div class="flex items-center gap-3">
              <span class="text-crimson-bright font-semibold">REDLINE</span>
              <span>PURE-BLOOD STATIC ENGINE · v0.1.0</span>
            </div>
            <span>TS/JS · GO · RUST · KOTLIN · DART · SWIFT</span>
          </footer>
        </div>
      }
    >
      <div class="app-shell md:grid md:grid-cols-[240px_minmax(0,1fr)]">
        {/* Desktop fixed-width left sidebar */}
        <div class="hidden md:sticky md:top-0 md:block md:h-dvh">{renderSidebarBody()}</div>

        {/* Main workspace column */}
        <div class="flex min-w-0 flex-1 flex-col">
          {/* Compact mobile-only top bar to open sidebar drawer */}
          <header class="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-rule bg-obsidian/95 px-4 backdrop-blur md:hidden">
            <div class="flex items-center gap-2.5">
              <button
                type="button"
                class="inline-flex h-10 w-10 items-center justify-center rounded-[2px] border border-rule-strong bg-carbon text-bone"
                aria-label="Open navigation menu"
                onClick={() => setMobileMenuOpen(true)}
              >
                <Menu size={18} strokeWidth={1.75} />
              </button>
              <Link to="/projects" class="brand text-[18px]">
                <span class="brand-mark" aria-hidden="true" />
                <span>REDLINE</span>
              </Link>
            </div>
            <Show when={activeProjectId()}>
              {(pid) => (
                <span class="badge badge-neutral truncate max-w-[140px]">{pid()}</span>
              )}
            </Show>
          </header>

          <main class="main-container">
            <Outlet />
          </main>

          <footer class="footer-bar">
            <div class="flex items-center gap-3">
              <span class="text-crimson-bright font-semibold">REDLINE</span>
              <span>PURE-BLOOD STATIC ENGINE · v0.1.0</span>
            </div>
            <span>TS/JS · GO · RUST · KOTLIN · DART · SWIFT</span>
          </footer>
        </div>

        {/* Mobile sidebar drawer (outside grid flow via fixed positioning) */}
        <Show when={mobileMenuOpen()}>
          <div class="fixed inset-0 z-50 flex md:hidden">
            <div
              class="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
              aria-hidden="true"
              onClick={closeMobile}
            />
            <div class="relative z-10 h-dvh shadow-[0_0_40px_rgba(0,0,0,0.85)]">
              {renderSidebarBody()}
            </div>
          </div>
        </Show>
      </div>
    </Show>
  )
}

export const rootRoute = createRootRoute({
  component: RootLayout,
})
