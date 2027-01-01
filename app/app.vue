<script setup lang="ts">
import { en, fr } from '@nuxt/ui/locale'

const { locale, t } = useI18n()
useHead({ htmlAttrs: { lang: locale, class: 'dark' }, title: () => t('title'), meta: [{ name: 'description', content: () => `${t('about.stars')} ${t('about.future')}` }] })
</script>

<template>
  <UApp :locale="locale === 'fr' ? fr : en">
    <NuxtPage />
  </UApp>
</template>
