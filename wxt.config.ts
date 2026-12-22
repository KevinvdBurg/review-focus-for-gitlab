import { defineConfig } from 'wxt'

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  manifest: {
    name: 'Review Focus for GitLab',
    description:
      'Find merge requests waiting on you, follow unresolved discussions and review files with the keyboard.',
    permissions: ['storage', 'scripting', 'activeTab'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    icons: { 16: '16.png', 32: '32.png', 48: '48.png', 128: '128.png' }
  }
})
