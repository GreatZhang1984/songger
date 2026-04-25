import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import SettingsView from '@/views/SettingsView.vue'
import OnboardingView from '@/views/OnboardingView.vue'
import SingingView from '@/views/SingingView.vue'

const routes = [
  { path: '/', name: 'Home', component: HomeView },
  { path: '/settings', name: 'Settings', component: SettingsView },
  { path: '/onboarding', name: 'Onboarding', component: OnboardingView },
  { path: '/sing', name: 'Singing', component: SingingView }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

export default router
