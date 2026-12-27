<script setup>
import {computed, ref} from 'vue'
import {storeToRefs} from 'pinia'
import {useTeamStore} from '@/store/team'
const store = useTeamStore()
const {teams, active_team_id, default_team_id, preferenceError, preferencesReady} = storeToRefs(store)
const saving = ref(false)
const isDefault = computed(() => !!active_team_id.value && String(active_team_id.value) === String(default_team_id.value))
const teamId = t => t.id_team ?? t.id
async function saveDefault() {
  if (saving.value) return
  saving.value = true
  try { await store.setDefaultTeam() } finally { saving.value = false }
}
async function select(event) {
  const selected = teams.value.find(t => String(teamId(t)) === event.target.value)
  if (!selected || saving.value) return
  store.setTeam(selected)
  await saveDefault()
}
async function retry() {
  if (!preferencesReady.value) await store.initializePreferences()
  else await saveDefault()
}
</script>
<template>
  <div class="team-command">
    <label for="nav-default-team">Team Command Center</label>
    <select id="nav-default-team" :value="active_team_id || ''" @change="select" :disabled="!preferencesReady || saving || !teams.length" aria-describedby="nav-team-status">
      <option v-if="!teams.length" value="">{{ preferencesReady ? 'No teams available' : 'Loading teams…' }}</option>
      <option v-for="item in teams" :key="teamId(item)" :value="teamId(item)">{{ item.name }}{{ String(teamId(item)) === String(default_team_id) ? ' ★' : '' }}</option>
    </select>
    <div id="nav-team-status" class="team-status" aria-live="polite">
      <span v-if="saving">Saving default…</span>
      <span v-else-if="preferenceError" role="alert">{{ preferenceError }} <button type="button" @click="retry">Retry</button></span>
      <span v-else-if="isDefault">★ Default team</span>
      <button v-else-if="active_team_id && preferencesReady" type="button" @click="saveDefault">Make this my default</button>
      <span v-else>Choose your default team</span>
    </div>
  </div>
</template>
<style scoped>
.team-command{flex:0 0 210px;min-width:180px;max-width:240px;padding:4px 10px;border-left:1px solid #31415b;color:#ecf3fd}
.team-command label{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.6px;font-weight:600;color:#a7b8d0;margin-bottom:4px}
.team-command select{display:block;width:100%;min-height:44px;background:#091524;color:white;border:1px solid #526985;border-radius:7px;padding:8px;font-size:13px;text-overflow:ellipsis}
.team-command select:disabled{opacity:.65}
.team-status{font-size:10px;line-height:1.4;color:#a7b8d0;margin-top:4px;white-space:normal}
.team-status button{text-decoration:underline;color:#d1e5ff;min-height:24px}
.team-status [role=alert]{color:#ffb5b5}
.team-command :is(button,select):focus-visible{outline:2px solid #9bcdff;outline-offset:2px}
</style>
