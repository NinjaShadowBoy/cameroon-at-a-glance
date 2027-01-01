export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@vueuse/nuxt', '@nuxtjs/i18n'],
  future: { compatibilityVersion: 5 },
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  telemetry: false,
  css: ['~/assets/css/main.css'],
  ui: { colorMode: false },
  fonts: { families: [{ name: 'Archivo', provider: 'google', weights: [400, 500, 600, 700, 800] }] },
  i18n: {
    defaultLocale: 'en',
    strategy: 'prefix_except_default',
    detectBrowserLanguage: false,
    locales: [{ code: 'en', language: 'en', name: 'English', file: 'en.json' }, { code: 'fr', language: 'fr', name: 'Français', file: 'fr.json' }]
  },
  // a prototype must not be indexed if it ever lands on a public address
  app: { head: { meta: [{ name: 'robots', content: 'noindex' }, { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }] } },
  // optional tunnel address for the dev server, set in .env
  vite: { server: { allowedHosts: process.env.TUNNEL_HOST ? [process.env.TUNNEL_HOST] : [] } },
  nitro: { prerender: { routes: ['/', '/fr'] } }
})
