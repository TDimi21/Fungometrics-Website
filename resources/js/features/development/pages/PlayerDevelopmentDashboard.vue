<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import Layout from '@/layout/Layout.vue'
import { useAxiosAuth } from '@/composables/axios-auth.js'
import { useAccessStore } from '@/store/access.js'
import { useTeamStore } from '@/store/team'
import { useUserStore } from '@/store/user'
import { canManageSubscriptions } from '@/utils/administration.js'
import { resolvePlayerId, resolveTeamId } from '@/utils/identity.js'
import { buildPlayerDevelopmentDashboard } from '../lib/playerDevelopmentDashboardAdapter.js'
import PlayerDevelopmentVideo from '../components/PlayerDevelopmentVideo.vue'
import PlayerIdentityCard from '../components/PlayerIdentityCard.vue'
import PlayerCurrentBaselineCard from '../components/PlayerCurrentBaselineCard.vue'
import PlayerGoalGapCard from '../components/PlayerGoalGapCard.vue'
import PlayerPriorityList from '../components/PlayerPriorityList.vue'
import DevelopmentScoreStack from '../components/DevelopmentScoreStack.vue'
import CoachActionPlanCard from '../components/CoachActionPlanCard.vue'
import PercentileRankingsPanel from '../components/PercentileRankingsPanel.vue'
import CorrelationInsightsCard from '../components/CorrelationInsightsCard.vue'
import RecoverySleepCard from '../components/RecoverySleepCard.vue'
import StrengthMetricsCard from '../components/StrengthMetricsCard.vue'
import MobilityAssessmentCard from '../components/MobilityAssessmentCard.vue'
import PlayerMetricHistoryChart from '../components/PlayerMetricHistoryChart.vue'

const route = useRoute()
const router = useRouter()
const { axiosGet } = useAxiosAuth()
const { team } = storeToRefs(useTeamStore())
const userStore = useUserStore()
const access = useAccessStore()

const live = ref(null)
const intelligence = ref(null)
const playerOptions = ref([])
const loading = ref(false)
const playersLoading = ref(false)
const state = ref('idle')
const errorMessage = ref('')
const dataWindow = ref(365)
const activeView = ref(route.query?.view === 'chart' ? 'chart' : 'overview')
const setActiveView = (view) => {
  activeView.value = view
  router.replace({ query: { ...route.query, view } })
}
const fitnessHistory = ref([])
const compareSelection = ref(new Set())
const toggleCompareSelection = (id) => {
  const next = new Set(compareSelection.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  compareSelection.value = next
}
const openComparison = () => {
  const ids = [...compareSelection.value]
  const names = ids.map((id) => playerOptions.value.find((option) => option.id === id)?.name || '')
  router.push({ name: 'development.compare', query: { playerIds: ids.join(','), teamId: teamId.value || '', names: names.join('|') } })
}

const isPlayerUser = computed(() => String(userStore.userData?.type || '').toLowerCase() === 'player')
const canViewAdmin = computed(() => canManageSubscriptions(userStore.userData))
const canAddToPlanner = computed(() => !isPlayerUser.value && access.canAccess('planner_create'))
const routePlayerId = computed(() => route.params?.playerId || String(route.query?.playerId || '').trim() || null)
const selfPlayerId = computed(() => resolvePlayerId(userStore.userData))
const teamId = computed(() => route.query?.scope === 'personal' ? null : String(route.query?.teamId || '') || (isPlayerUser.value ? null : team.value?.id_team || team.value?.id || resolveTeamId(userStore.userData)) || null)
const playerId = computed(() => isPlayerUser.value ? (selfPlayerId.value || routePlayerId.value) : routePlayerId.value)
const selectedPlayerName = computed(() => String(route.query?.playerName || route.query?.name || '').trim())
const isEmptySelection = computed(() => !loading.value && !live.value && !playerId.value && !isPlayerUser.value)

const dashboard = computed(() => buildPlayerDevelopmentDashboard(live.value || {}, intelligence.value || {}, {
  canAddToPlanner: canAddToPlanner.value,
  readOnly: isPlayerUser.value,
}))

const assessmentRoute = computed(() => ({
  name: 'assessment.reports',
  query: playerId.value ? { scope: 'player', playerId: playerId.value } : { scope: 'player' },
}))

const playerRoute = (option) => ({
  name: 'development.player',
  params: { playerId: option.id },
  query: { ...(teamId.value ? { teamId: teamId.value } : {}), playerName: option.name, ...(route.query?.view ? { view: route.query.view } : {}) },
})

const normalizePlayer = (row) => {
  const id = row?.id || row?.user_id || row?.player_id || row?.user?.id
  if (!id) return null
  const profile = row?.profile || row?.user?.profile || {}
  const name = row?.name || row?.full_name || profile?.full_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || `Player #${id}`
  return { id, name, jersey: row?.jersey || row?.number_in_shirt || row?.user?.player?.number_in_shirt || null, picture: row?.picture || profile?.picture || null }
}

const loadPlayers = async () => {
  if (!teamId.value || isPlayerUser.value) return
  playersLoading.value = true
  playerOptions.value = []
  try {
    const { data } = await axiosGet(`coach/teams/${teamId.value}/player-development-board`)
    const rows = Array.isArray(data?.data) ? data.data : []
    playerOptions.value = rows.map(normalizePlayer).filter(Boolean)
  } catch {
    playerOptions.value = []
  } finally {
    playersLoading.value = false
  }
}

const loadIntelligence = async () => {
  intelligence.value = null
  if (isPlayerUser.value) {
    // The player intelligence endpoint is combined history, not a team snapshot.
    if (teamId.value) return
    try {
      const { data } = await axiosGet('player/intelligence', { days: dataWindow.value })
      intelligence.value = data?.data || data || null
    } catch {
      // The live dashboard remains useful when the optional intelligence layer is partial or unavailable.
      intelligence.value = null
    }
    return
  }
  if (!teamId.value || !playerId.value) return
  try {
    const { data } = await axiosGet(`coach/teams/${teamId.value}/players/${playerId.value}/intelligence`, { days: dataWindow.value })
    intelligence.value = data?.data || data || null
  } catch {
    // The live dashboard remains useful when the optional intelligence layer is partial or unavailable.
    intelligence.value = null
  }
}

const loadFitnessHistory = async () => {
  fitnessHistory.value = []
  if (!playerId.value) return
  try {
    const { data } = await axiosGet(`player/fitness/${playerId.value}`)
    fitnessHistory.value = Array.isArray(data?.data) ? data.data : []
  } catch {
    // The chart tab simply shows its own empty state when history is unavailable.
    fitnessHistory.value = []
  }
}

const loadDashboard = async () => {
  live.value = null
  intelligence.value = null
  errorMessage.value = ''
  state.value = 'idle'

  if (!playerId.value) {
    if (!isPlayerUser.value && teamId.value) await loadPlayers()
    state.value = 'empty'
    return
  }
  if (!teamId.value && !isPlayerUser.value) {
    state.value = 'error'
    errorMessage.value = 'Select a team to view this player development dashboard.'
    return
  }

  loading.value = true
  state.value = 'loading'
  try {
    const endpoint = isPlayerUser.value
      ? `player/development/players/${playerId.value}`
      : `coach/development/teams/${teamId.value}/players/${playerId.value}`
    const { data } = await axiosGet(endpoint, { days: dataWindow.value, ...(isPlayerUser.value && teamId.value ? {team_id: teamId.value} : {}) })
    const payload = data?.data
    if (!payload?.player || !payload?.current) {
      state.value = 'empty'
      return
    }
    live.value = payload
    await Promise.all([loadIntelligence(), loadFitnessHistory()])
    state.value = dashboard.value.dataQuality.partial ? 'partial' : 'ready'
  } catch (error) {
    const statusCode = error?.response?.status
    state.value = statusCode === 401 || statusCode === 403 ? 'unauthorized' : 'error'
    errorMessage.value = state.value === 'unauthorized'
      ? 'You are not authorized to view this player development dashboard.'
      : statusCode === 404
        ? 'No player development data is available yet.'
        : 'The player development dashboard could not be loaded. Please try again.'
  } finally {
    loading.value = false
  }
}

const printDashboard = () => window.print()

watch(
  () => [route.params?.playerId, route.query?.teamId, route.query?.scope, team.value?.id, userStore.userData?.id, dataWindow.value],
  loadDashboard,
  { immediate: true },
)
</script>

<template>
  <Layout>
    <main class="development-page print-dashboard" data-testid="player-development-dashboard">
      <header class="report-toolbar no-print">
        <div class="brand"><b>FM<span>TRX</span></b><small>Player Development Dashboard</small></div>
        <nav aria-label="Development navigation">
          <RouterLink :to="playerId ? { name: 'development.player', params: { playerId }, query: teamId ? { teamId } : {} } : { name: 'development.index' }">Player</RouterLink>
          <RouterLink v-if="!isPlayerUser" :to="{ name: 'development.team' }">Team</RouterLink>
          <RouterLink v-if="!isPlayerUser" :to="{ name: 'development.coach' }">Coach</RouterLink>
          <RouterLink v-if="canViewAdmin" :to="{ name: 'development.admin.benchmarks' }">Admin</RouterLink>
        </nav>
        <div class="tools">
          <label>Data Window<select v-model.number="dataWindow" aria-label="Data window"><option :value="30">Last 30 Days</option><option :value="60">Last 60 Days</option><option :value="90">Last 90 Days</option><option :value="365">Last 365 Days</option></select></label>
          <button type="button" @click="printDashboard">Print / PDF</button>
        </div>
      </header>

      <header v-if="live" class="print-only print-heading"><b>FMTRX Player Development Dashboard</b><span>{{ dashboard.player.name }} · Last {{ dataWindow }} Days</span></header>

      <section v-if="state === 'loading'" class="dashboard-skeleton" aria-label="Loading player development dashboard" data-testid="loading-state">
        <div v-for="index in 9" :key="index" class="skeleton-card"><i/><i/><i/></div>
      </section>

      <section v-else-if="state === 'unauthorized'" class="state-card unauthorized" data-testid="unauthorized-state"><h1>Player Dashboard Unavailable</h1><p>{{ errorMessage }}</p></section>
      <section v-else-if="state === 'error'" class="state-card error" data-testid="error-state"><h1>Could Not Load Dashboard</h1><p>{{ errorMessage }}</p><button type="button" @click="loadDashboard">Try Again</button></section>

      <section v-else-if="isEmptySelection" class="state-card" data-testid="empty-player-state">
        <h1>Select a Player</h1><p>Open one player's dashboard, or check multiple to compare them on a metric.</p>
        <p v-if="playersLoading">Loading players…</p>
        <template v-else-if="playerOptions.length">
          <div class="player-picker" data-testid="player-picker">
            <div v-for="option in playerOptions" :key="option.id" class="player-picker-row">
              <input type="checkbox" :checked="compareSelection.has(option.id)" :aria-label="`Select ${option.name} to compare`" @change="toggleCompareSelection(option.id)">
              <RouterLink :to="playerRoute(option)"><span>{{ option.name }}</span><small>{{ option.jersey ? `#${option.jersey}` : 'Player' }}</small></RouterLink>
            </div>
          </div>
          <button v-if="compareSelection.size >= 2" type="button" class="compare-button" data-testid="compare-players-button" @click="openComparison">Compare {{ compareSelection.size }} Players →</button>
        </template>
        <p v-else>No players are available for this team.</p>
      </section>

      <section v-else-if="state === 'empty' && !live" class="state-card" data-testid="empty-data-state"><h1>Needs Data</h1><p>{{ selectedPlayerName || 'This player' }} needs a completed session or assessment before the development dashboard can be shown.</p></section>

      <template v-else-if="live">
        <details class="data-notifications no-print">
          <summary><span aria-hidden="true">ⓘ</span> Data notices <span class="notice-count">{{ 1 + (live.source?.exit_velocity_scope ? 1 : 0) + (state === 'partial' ? 1 : 0) }}</span></summary>
          <div class="data-notification-content">
        <p class="partial-notice" role="note"><b>{{ live.source?.team_id ? 'Team data: ' + (live.player?.team_name || live.source.team_id) : 'All my data' }}</b><span>Session history: last {{ dataWindow }} days. Profile measurements remain personal. {{ live.source?.team_id ? 'Combined-history intelligence rankings are not included in this team view.' : 'Includes your personal and connected team session history.' }}</span></p>
        <p class="partial-notice" role="note" v-if="live.source?.exit_velocity_scope">
          Development exit velocity: batting practice over {{ live.source.exit_velocity_scope.batting_days }} days, plus Exit Velocity sessions and assessments over {{ live.source.exit_velocity_scope.exit_velocity_days }} days.
          Cage and Live AB are excluded. BP and Cage dashboard totals use their own session histories, so their maximums may differ.
        </p>
        <div v-if="state === 'partial'" class="partial-notice no-print" data-testid="partial-data-state"><b>Partial data</b><span>Available panels are shown. Missing measurements remain marked Needs Data.</span></div>
          </div>
        </details>

        <nav class="view-tabs no-print" aria-label="Player development view" data-testid="development-view-tabs">
          <button type="button" :class="{ active: activeView === 'overview' }" @click="setActiveView('overview')">Overview</button>
          <button type="button" :class="{ active: activeView === 'chart' }" @click="setActiveView('chart')" data-testid="chart-tab">Chart</button>
        </nav>

        <div v-if="activeView === 'overview'" class="dashboard-grid">
          <PlayerIdentityCard class="player-overview-card" :player="dashboard.player" :metrics="dashboard.quickMetrics" />
          <section class="player-video-row no-print" aria-label="Player videos">
            <PlayerDevelopmentVideo :key="`${playerId}-pitching`" :player-id="playerId" category="pitching" />
            <PlayerDevelopmentVideo :key="`${playerId}-hitting`" :player-id="playerId" category="hitting" />
          </section>
          <aside class="left-column">
            <PlayerCurrentBaselineCard :rows="dashboard.baseline" :assessment-route="assessmentRoute" />
            <PlayerGoalGapCard :goals="dashboard.goals" />
            <PlayerPriorityList :priorities="dashboard.priorities" />
          </aside>
          <section class="center-column">
            <DevelopmentScoreStack :scores="dashboard.scores" />
            <CoachActionPlanCard :actions="dashboard.actions" :can-add-to-planner="dashboard.permissions.canAddToPlanner" :read-only="dashboard.permissions.readOnly" />
          </section>
          <section class="right-column">
            <PercentileRankingsPanel :groups="dashboard.percentileGroups" :comparison="dashboard.comparison" />
            <CorrelationInsightsCard :correlation="dashboard.correlation" />
            <div class="support-grid">
              <RecoverySleepCard :recovery="dashboard.recovery" />
              <StrengthMetricsCard :metrics="dashboard.strength" />
              <MobilityAssessmentCard :metrics="dashboard.mobility" />
            </div>
          </section>
        </div>

        <PlayerMetricHistoryChart v-else :history="fitnessHistory" :intelligence="intelligence || {}" />
      </template>
    </main>
  </Layout>
</template>

<style scoped>
.development-page {
  min-height: 100vh;
  padding: 12px;
  background:
    radial-gradient(circle at 88% 8%, #0c2a3b 0, transparent 25%),
    linear-gradient(145deg, #020a12, #031321 58%, #061b29);
  color: #edf5fa;
  font-family: Inter, system-ui, sans-serif;
  overflow-x: hidden;
}

.report-toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  max-width: 1780px;
  margin: 0 auto 12px;
  padding: 8px 12px;
  border: 1px solid #233f51;
  border-radius: 9px;
  background: #06131f;
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.brand b {
  font-size: 17px;
  font-style: italic;
}

.brand b span {
  color: #1ac2c0;
}

.brand small {
  text-transform: uppercase;
  color: #91a5b3;
  font-size: 9px;
  letter-spacing: .12em;
}

.report-toolbar nav {
  display: flex;
  gap: 5px;
}

.report-toolbar nav a {
  padding: 5px 10px;
  border: 1px solid #2d4555;
  border-radius: 4px;
  color: #b9c7cf;
  font-size: 9px;
}

.report-toolbar nav a.router-link-active {
  border-color: #ef3340;
  background: #661824;
  color: #fff;
}

.tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 7px;
}

.tools label {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #7790a0;
  font-size: 8px;
  text-transform: uppercase;
}

.tools select,
.tools button {
  border: 1px solid #2b485a;
  border-radius: 5px;
  background: #091b29;
  padding: 6px 8px;
  color: #d9e5ec;
  font-size: 9px;
}

.view-tabs {
  display: flex;
  gap: 8px;
  max-width: 1780px;
  margin: 0 auto 12px;
}

.view-tabs button {
  padding: 9px 20px;
  border: 1px solid #233f51;
  border-radius: 8px;
  background: #06131f;
  color: #91a5b3;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: .05em;
  cursor: pointer;
  transition: all .15s;
}

.view-tabs button:hover {
  color: #edf5fa;
  border-color: #ff2b4a;
}

.view-tabs button.active {
  background: #ff2b4a;
  border-color: #ff2b4a;
  color: #ffffff;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: minmax(250px, .9fr) minmax(320px, 1.15fr) minmax(620px, 2.2fr);
  gap: 12px;
  max-width: 1780px;
  margin: auto;
  align-items: start;
}

.player-overview-card { min-width: 0; }
.player-video-row {
  grid-column: 2 / -1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  min-width: 0;
  align-items: start;
}

.left-column,
.center-column,
.right-column {
  display: grid;
  gap: 9px;
  min-width: 0;
}

.support-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.data-notifications {
  max-width: 1780px;
  margin: 0 auto 9px;
  font-size: 12px;
}
.data-notifications summary {
  display: flex;
  align-items: center;
  gap: 7px;
  width: fit-content;
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid #345365;
  border-radius: 8px;
  background: #0b202d;
  color: #c4d7e1;
  cursor: pointer;
  list-style: none;
}
.data-notifications summary::-webkit-details-marker { display: none; }
.data-notifications summary::after { content: '▾'; }
.data-notifications[open] summary::after { content: '▴'; }
.data-notifications summary:hover { background: #173344; }
.data-notifications summary:focus-visible { outline: 2px solid #58bde7; outline-offset: 3px; }
.notice-count {
  border-radius: 20px;
  padding: 2px 6px;
  background: #314452;
  color: #fff;
  font-size: 10px;
}
.data-notification-content { margin-top: 8px; }

.partial-notice {
  display: flex;
  gap: 8px;
  max-width: 1780px;
  margin: 0 auto 9px;
  padding: 8px 11px;
  border: 1px solid #8e6d27;
  border-radius: 7px;
  background: #5e471b55;
  color: #d9c38d;
  font-size: 10px;
}

.dashboard-skeleton {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  max-width: 1500px;
  margin: auto;
}

.skeleton-card {
  height: 180px;
  border: 1px solid #243d4e;
  border-radius: 10px;
  padding: 18px;
  background: #071725;
}

.skeleton-card i {
  display: block;
  height: 12px;
  margin-bottom: 14px;
  border-radius: 8px;
  background: linear-gradient(90deg, #172b3a, #294253, #172b3a);
  background-size: 200%;
  animation: pulse 1.4s infinite;
}

.skeleton-card i:nth-child(2) {
  width: 70%;
}

.skeleton-card i:nth-child(3) {
  width: 45%;
}

.state-card {
  max-width: 760px;
  margin: 50px auto;
  padding: 30px;
  border: 1px solid #29485b;
  border-radius: 12px;
  background: #071725;
  text-align: center;
}

.state-card h1 {
  font-size: 22px;
  font-weight: 900;
  text-transform: uppercase;
}

.state-card p {
  margin-top: 6px;
  color: #91a6b5;
  font-size: 12px;
}

.state-card button {
  margin-top: 14px;
  border: 1px solid #ef3340;
  border-radius: 5px;
  padding: 7px 12px;
}

.unauthorized {
  border-color: #7b3140;
}

.error {
  border-color: #8d6727;
}

.player-picker {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 16px;
  text-align: left;
}

.player-picker-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.player-picker-row input[type="checkbox"] {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  accent-color: #ff2b4a;
}

.player-picker-row a {
  flex: 1;
  min-width: 0;
  padding: 10px;
  border: 1px solid #29495d;
  border-radius: 7px;
}

.player-picker span,
.player-picker small {
  display: block;
}

.compare-button {
  margin-top: 14px;
  padding: 10px 18px;
  border: 1px solid #ff2b4a;
  border-radius: 8px;
  background: #ff2b4a;
  color: #ffffff;
  font-size: 12px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  cursor: pointer;
}

.compare-button:hover {
  background: #e0203b;
}

.player-picker small {
  color: #70889a;
  font-size: 9px;
}

.print-only {
  display: none;
}

@keyframes pulse {
  to {
    background-position: -200%;
  }
}

@media (max-width: 1260px) {
  .dashboard-grid {
    grid-template-columns: minmax(250px, .8fr) minmax(330px, 1fr);
  }

  .left-column {
    grid-column: 1 / -1;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }


  .right-column {
    grid-column: 1 / -1;
  }

  .support-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 820px) {
  .report-toolbar {
    flex-wrap: wrap;
  }

  .tools {
    width: 100%;
    margin-left: 0;
    justify-content: space-between;
  }

  .dashboard-grid {
    grid-template-columns: 1fr;
  }

  .left-column,
  .center-column,
  .right-column {
    grid-column: 1;
    grid-template-columns: 1fr;
  }

  .player-video-row {
    grid-column: 1;
    grid-template-columns: 1fr;
  }

  .support-grid {
    grid-template-columns: 1fr;
  }

  .dashboard-skeleton {
    grid-template-columns: 1fr;
  }

  .player-picker {
    grid-template-columns: 1fr;
  }

  .brand small {
    display: none;
  }
}

@media print {
  .development-page {
    background: #fff !important;
    color: #111;
    padding: 0;
    overflow: visible;
  }

  .no-print {
    display: none !important;
  }

  .print-only {
    display: flex;
  }

  .print-heading {
    justify-content: space-between;
    border-bottom: 2px solid #222;
    padding: 0 0 10px;
    margin-bottom: 10px;
    color: #111;
  }

  .dashboard-grid {
    grid-template-columns: 28% 30% 42%;
    gap: 6px;
    max-width: none;
  }

  .dashboard-grid :deep(section),
  .dashboard-grid :deep(article),
  .dashboard-grid :deep(.pd-card),
  .dashboard-grid :deep(.score-card) {
    break-inside: avoid;
    box-shadow: none;
    background: #fff !important;
    color: #111 !important;
    border-color: #9aa4aa !important;
  }

  .dashboard-grid :deep(*) {
    text-shadow: none !important;
  }

  .support-grid {
    grid-template-columns: 1fr;
  }

  .print-dashboard {
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
}
</style>
