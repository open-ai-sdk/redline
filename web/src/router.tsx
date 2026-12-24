import {
  createRoute,
  createRouter,
  Navigate,
  type RouterHistory,
} from '@tanstack/solid-router'
import { rootRoute } from './routes/__root'
import { loginRoute } from './routes/login'
import { projectDependenciesRoute } from './routes/projects/$projectId/dependencies'
import { projectOverviewRoute } from './routes/projects/$projectId/index'
import { projectIssuesRoute } from './routes/projects/$projectId/issues'
import { projectPullsRoute } from './routes/projects/$projectId/pulls'
import { projectRulesRoute } from './routes/projects/$projectId/rules'
import { projectSettingsRoute } from './routes/projects/$projectId/settings'
import { projectsIndexRoute } from './routes/projects/index'

const homeRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => <Navigate to="/projects" />,
})

export const routeTree = rootRoute.addChildren([
  homeRedirectRoute,
  loginRoute,
  projectsIndexRoute,
  projectOverviewRoute,
  projectIssuesRoute,
  projectPullsRoute,
  projectRulesRoute,
  projectDependenciesRoute,
  projectSettingsRoute,
])

export function createRedlineRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    defaultPreload: 'intent',
  })
}

declare module '@tanstack/solid-router' {
  interface Register {
    router: ReturnType<typeof createRedlineRouter>
  }
}
