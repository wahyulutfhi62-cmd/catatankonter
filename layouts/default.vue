<script setup lang="ts">
const sidebarOpen = ref(false)
const route = useRoute()

const pageTitle = computed(() => (route.meta.title as string | undefined) || 'Dashboard')
</script>

<template>
  <div class="min-h-screen bg-canvas">
    <AppSidebar :open="sidebarOpen" @close="sidebarOpen = false" />
    <div class="flex min-h-screen min-w-0 flex-col lg:pl-[272px]">
      <AppTopbar :title="pageTitle" @toggle="sidebarOpen = !sidebarOpen" />
      <main class="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <slot />
      </main>
    </div>
  </div>
</template>
