export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuth()
  if (!auth.initialized.value) {
    await auth.fetchSession()
  }

  const isLoginPage = to.path === '/login'

  if (!auth.user.value && !isLoginPage) {
    return navigateTo({
      path: '/login',
      query: to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : undefined,
    })
  }

  if (auth.user.value && isLoginPage) {
    return navigateTo('/')
  }
})
