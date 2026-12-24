export default defineNuxtRouteMiddleware((to) => {
  const required = to.meta.permissions as string[] | undefined
  if (!required || required.length === 0) return

  const auth = useAuth()
  if (!auth.canAll(required)) {
    return navigateTo('/403')
  }
})
