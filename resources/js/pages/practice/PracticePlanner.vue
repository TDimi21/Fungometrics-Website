<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import {Dialog, DialogPanel, DialogTitle} from '@headlessui/vue'
import TrainingWorkoutBuilder from '@/components/training/TrainingWorkoutBuilder.vue'
import PlayerWorkoutPreview from '@/components/workouts/PlayerWorkoutPreview.vue'
import {loadTrainingDrills} from '@/features/training/loadTrainingDrills'
import Layout from '@/layout/Layout.vue'
import { useAxiosAuth } from '@/composables/axios-auth.js'
import { useTeamStore } from '@/store/team'
import { storeToRefs } from 'pinia'
import { DRILL_CATEGORIES, FOCUS_OPTIONS, GROUP_OPTIONS } from '@/features/practice/drillLibrary.js'
import {
  buildTimeline, scheduledMinutesOf, allBlocksOf, minutesToTimestamp,
  buildShareText,
} from '@/features/practice/practicePlanner.js'
import { EQUIPMENT_LIBRARY, EQUIPMENT_ALL, drillRunnable } from '@/features/practice/equipmentLibrary.js'
import { LOCATION_GROUPS } from '@/features/practice/practiceLocations.js'

import {framework, clone, practiceBuckets} from '@/features/training/trainingFramework'
import {localDateKey} from '@/features/planner/lib/calendar'
const props=defineProps({embedded:Boolean,initialDate:String})
const emit=defineEmits(['assign'])
const savingPlan=ref(false), routines=ref([]), routineId=ref(''), routineSlot=ref(''), selectedFramework=ref('Team Warm-Up')
const practiceSections=framework('team_practice')
const routineEditing=ref(null), playerPreview=ref(false)
function editImported(block){routineEditing.value={block,template:{name:block.name,sport:'Baseball',category:block.focus || 'workout',sections:[{name:block.section || block.name,section_type:block.section_type || 'movement_prep',instructions:block.drillNotes || '',exercises:clone(block.exercises)}]}}}
function saveImported(value){const block=routineEditing.value.block;block.name=value.name;block.exercises=clone(value.sections.flatMap(s=>s.exercises));block.drillNotes=value.sections.map(s=>s.instructions).filter(Boolean).join('\n');routineEditing.value=null}
const previewSections=computed(()=>practiceBuckets(currentPlan()))
const { axiosGet, axiosPost, axiosDelete } = useAxiosAuth()
const teamStore = useTeamStore()
const { team } = storeToRefs(teamStore)
const activeTeamId = computed(() => team.value?.id_team ?? team.value?.id ?? null)

const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`

// ── Practice info ────────────────────────────────────────────────────────────
const title = ref('')
const date = ref(props.initialDate || localDateKey())
const startTime = ref('')
const focus = ref('Mixed')
const totalDuration = ref('90')
const notes = ref('')
const editingId = ref(null)

// Clock-time helpers for the printout (relative offsets → real times if a start time is set).
const startMinutes = computed(() => {
  if (!startTime.value) return null
  const [h, m] = startTime.value.split(':').map(Number)
  return Number.isFinite(h) ? h * 60 + (m || 0) : null
})
const fmtClock = (mins) => {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  const ap = h >= 12 ? 'pm' : 'am'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')}${ap}`
}
const formatSheetDate = (d) => {
  if (!d) return ''
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(d))
  const dt = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(d)
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

// ── Timeline ─────────────────────────────────────────────────────────────────
// slot = { id, blocks: [] }; blocks within a slot run in parallel.
const slots = ref([])

const timeline = computed(() => buildTimeline(slots.value))
const scheduledMinutes = computed(() => scheduledMinutesOf(slots.value))
const drillCount = computed(() => allBlocksOf(slots.value).length)
const plannedMinutes = computed(() => Number(totalDuration.value) || 0)
const remaining = computed(() => plannedMinutes.value - scheduledMinutes.value)
const isOver = computed(() => remaining.value < 0)

// Timeline rows for the printout, with a clock-time label per slot when a start time is set.
const printSlots = computed(() => {
  let cursor = 0
  return timeline.value.map((slot) => {
    const startOffset = cursor
    cursor += slot.duration
    const label = startMinutes.value != null ? fmtClock(startMinutes.value + startOffset) : slot.startLabel
    return { ...slot, label }
  })
})

// ── Saved plans (server-synced, team-shared) ─
const savedPlans = ref([])
const syncing = ref(false)
const offline = ref(false)

const normalizePlan = (p) => ({
  id: p.id,
  team_id: p.team_id,
  title: p.title || '',
  date: p.date || '',
  focus: p.focus || 'Mixed',
  notes: p.notes || '',
  startTime: p.startTime ?? p.start_time ?? '',
  totalDuration: p.totalDuration ?? p.total_duration ?? '90',
  scheduledMinutes: p.scheduledMinutes ?? p.scheduled_minutes ?? 0,
  drillCount: p.drillCount ?? p.drill_count ?? 0,
  slots: Array.isArray(p.slots) ? p.slots : [],
  savedAt: p.savedAt || p.updated_at || '',
})

let savedGeneration=0
const refreshSaved = async () => {
  const generation=++savedGeneration, teamId=activeTeamId.value
  syncing.value = true
  try {
    const res = await axiosGet('coach/practice-plans')
    const rows = res?.data?.data
    if (!Array.isArray(rows)) throw new Error('bad response')
    if(generation!==savedGeneration)return
    savedPlans.value = rows.filter(p=>String(p.team_id)===String(teamId)).map(normalizePlan)
    offline.value = false
  } catch {
    // Preserve the last confirmed server list on a transient failure.
    if(generation===savedGeneration)offline.value = true
  } finally {
    if(generation===savedGeneration)syncing.value = false
  }
}

// ── Custom drill library ─────────────────────────────────────────────────────
const customLibrary = ref([])
const libraryError=ref('')
const loadCustom = async () => {
  libraryError.value=''
  try {
    const drills=await loadTrainingDrills(axiosGet)
    customLibrary.value=drills.map(d=>({...d,category:d.categoryGroup || d.category_group || d.bucket,suggestedMinutes:Math.max(1,Math.round(Number(d.defaultDurationSec || 300)/60)),objective:d.description || d.coachCue || '',equipmentTags:Array.isArray(d.equipmentTags)?d.equipmentTags:[]}))
  } catch {libraryError.value='Could not load the practice exercise database. Please retry.'}
}
const fullLibrary = computed(() => customLibrary.value)
async function loadRoutines(){try{routines.value=(await axiosGet('coach/workout-templates')).data.data || []}catch{libraryError.value='Could not load saved routines. Please retry.'}}
function importRoutine(){
  const routine=routines.value.find(t=>String(t.id)===routineId.value)
  if(!routine)return
  for(const section of routine.sections.filter(s=>s.exercises.length)) pushBlock({id:uid(),name:`${routine.name} · ${section.name}`,section:selectedFramework.value,section_type:section.section_type,minutes:Math.max(1,Math.round(Number(routine.estimated_duration_minutes || 10)/routine.sections.length)),group:'Full Team',focus:routine.category,drillNotes:section.instructions || '',players:[],equipment:[],location:'',exercises:clone(section.exercises),routine_source:{id:routine.id,version:routine.version}},routineSlot.value || null)
  routineId.value=''
}
onMounted(() => { refreshSaved(); loadCustom(); loadEquipment(); loadRoutines() })
watch(activeTeamId,()=>{newPlan();refreshSaved();loadCustom();loadRoutines()})

// ── Add drill (manual) modal ─────────────────────────────────────────────────
const showAddDrill = ref(false)
const parallelTargetSlotId = ref(null)
const drillForm = ref({ name: '', minutes: '', group: 'Full Team', focus: 'Hitting', notes: '' })

const openAddDrill = (slotId = null) => {
  parallelTargetSlotId.value = slotId
  drillForm.value = { name: '', minutes: '', group: 'Full Team', focus: 'Hitting', notes: '' }
  showAddDrill.value = true
}
const pushBlock = (block, slotId) => {
  if (slotId) {
    slots.value = slots.value.map((s) => (s.id === slotId ? { ...s, blocks: [...s.blocks, block] } : s))
  } else {
    slots.value = [...slots.value, { id: uid() + '_slot', blocks: [block] }]
  }
}
const addCustomDrill = () => {
  const min = parseInt(drillForm.value.minutes, 10)
  if (!drillForm.value.name.trim()) return
  if (!Number.isFinite(min) || min <= 0) return
  const block = {
    id: uid(),
    name: drillForm.value.name.trim(),
    minutes: min,
    group: drillForm.value.group,
    focus: drillForm.value.focus,
    drillNotes: drillForm.value.notes.trim(),
    players: [],
    equipment: [],
    location: '',
  }
  // Manual instructions belong to this plan; existing database drills are never duplicated.
  pushBlock(block, parallelTargetSlotId.value)
  showAddDrill.value = false
  parallelTargetSlotId.value = null
}

// ── Library modal ────────────────────────────────────────────────────────────
const showLibrary = ref(false)
const libraryFilter = ref('All')
const librarySearch = ref('')
const onlyRunnable = ref(false)
const openLibrary = (slotId = null) => { parallelTargetSlotId.value = slotId; libraryFilter.value = 'All'; librarySearch.value = ''; showLibrary.value = true }
const filteredLibrary = computed(() => {
  const q = librarySearch.value.trim().toLowerCase()
  const avail = new Set(availableEquipment.value)
  return fullLibrary.value.filter((d) =>
    (libraryFilter.value === 'All' || d.category === libraryFilter.value) &&
    (!q || d.name.toLowerCase().includes(q) || (d.objective || '').toLowerCase().includes(q)) &&
    (!onlyRunnable.value || drillRunnable(d, avail)))
})

// ── Available equipment (what the program has) ───────────────────────────────
const EQUIP_KEY = 'fmtrx_available_equipment'
const availableEquipment = ref([...EQUIPMENT_ALL])
const showEquipment = ref(false)
const loadEquipment = () => {
  try {
    const raw = localStorage.getItem(EQUIP_KEY)
    availableEquipment.value = raw ? JSON.parse(raw) : [...EQUIPMENT_ALL]
  } catch { availableEquipment.value = [...EQUIPMENT_ALL] }
}
const saveEquipment = () => { try { localStorage.setItem(EQUIP_KEY, JSON.stringify(availableEquipment.value)) } catch (_) { /* noop */ } }
const hasEquipment = (item) => availableEquipment.value.includes(item)
const toggleEquipment = (item) => {
  const i = availableEquipment.value.indexOf(item)
  if (i >= 0) availableEquipment.value.splice(i, 1)
  else availableEquipment.value.push(item)
  saveEquipment()
}
const setAllEquipment = (on) => { availableEquipment.value = on ? [...EQUIPMENT_ALL] : []; saveEquipment() }
const addFromLibrary = (drill) => {
  pushBlock({
    id: uid(),
    name: drill.name,
    exercise_id: drill.id,
    section: selectedFramework.value,
    section_type: practiceSections.find(s=>s.name===selectedFramework.value)?.section_type || drill.bucket,
    videoUrl: drill.videoUrl || drill.video_url || null,
    minutes: drill.suggestedMinutes,
    group: 'Full Team',
    focus: drill.category,
    drillNotes: drill.objective || '',
    players: [],
    equipment: drill.equipmentTags ? [...drill.equipmentTags] : [],
    location: '',
  }, parallelTargetSlotId.value)
  showLibrary.value = false
  parallelTargetSlotId.value = null
}

// ── Block operations ─────────────────────────────────────────────────────────
const removeBlock = (slotId, blockId) => {
  slots.value = slots.value
    .map((s) => (s.id === slotId ? { ...s, blocks: s.blocks.filter((b) => b.id !== blockId) } : s))
    .filter((s) => s.blocks.length > 0)
}
const moveSlot = (idx, dir) => {
  const next = [...slots.value]
  const t = idx + dir
  if (t < 0 || t >= next.length) return
  ;[next[idx], next[t]] = [next[t], next[idx]]
  slots.value = next
}
const setBlockMinutes = (blockId, val) => {
  const min = parseInt(val, 10)
  if (!Number.isFinite(min) || min <= 0) return
  slots.value = slots.value.map((s) => ({ ...s, blocks: s.blocks.map((b) => (b.id === blockId ? { ...b, minutes: min } : b)) }))
}
const setBlockField = (blockId, field, val) => {
  slots.value = slots.value.map((s) => ({ ...s, blocks: s.blocks.map((b) => (b.id === blockId ? { ...b, [field]: val } : b)) }))
}

// ── Per-block equipment + location pickers ───────────────────────────────────
const showBlockEquip = ref(false)
const showBlockLoc = ref(false)
const blockTargetId = ref(null)
const locSearch = ref('')
const targetBlock = computed(() => allBlocksOf(slots.value).find((b) => b.id === blockTargetId.value))
const openBlockEquip = (id) => { blockTargetId.value = id; showBlockEquip.value = true }
const openBlockLoc = (id) => { blockTargetId.value = id; locSearch.value = ''; showBlockLoc.value = true }
const blockHasEquip = (item) => (targetBlock.value?.equipment || []).includes(item)
const toggleBlockEquip = (item) => {
  const b = targetBlock.value
  if (!b) return
  const cur = b.equipment || []
  setBlockField(b.id, 'equipment', cur.includes(item) ? cur.filter((e) => e !== item) : [...cur, item])
}
const setBlockLocation = (loc) => {
  if (blockTargetId.value) setBlockField(blockTargetId.value, 'location', loc)
  showBlockLoc.value = false
}
const filteredLocations = computed(() => {
  const q = locSearch.value.trim().toLowerCase()
  if (!q) return LOCATION_GROUPS
  const out = {}
  for (const [cat, items] of Object.entries(LOCATION_GROUPS)) {
    const m = items.filter((l) => l.toLowerCase().includes(q))
    if (m.length) out[cat] = m
  }
  return out
})

// ── Player picker ────────────────────────────────────────────────────────────
const showPlayers = ref(false)
const playerBlockId = ref(null)
const teamPlayers = ref([])
const playersLoading = ref(false)
const playerSearch = ref('')
const loadTeamPlayers = async () => {
  if (!activeTeamId.value || teamPlayers.value.length) return
  playersLoading.value = true
  try {
    const res = await axiosGet(`coach/teams/${activeTeamId.value}`)
    const raw = Array.isArray(res?.data?.data) ? res.data.data : []
    teamPlayers.value = raw.map((p) => ({
      id: p?.id ?? p?.user_id,
      name: p?.name?.full || `${p?.name?.first || ''} ${p?.name?.last || ''}`.trim() || `Player #${p?.id}`,
    })).filter((p) => p.id)
  } catch { teamPlayers.value = [] } finally { playersLoading.value = false }
}
const openPlayers = (blockId) => { playerBlockId.value = blockId; playerSearch.value = ''; showPlayers.value = true; loadTeamPlayers() }
const blockById = (id) => allBlocksOf(slots.value).find((b) => b.id === id)
const togglePlayer = (player) => {
  slots.value = slots.value.map((s) => ({
    ...s,
    blocks: s.blocks.map((b) => {
      if (b.id !== playerBlockId.value) return b
      const has = (b.players || []).some((p) => String(p.id) === String(player.id))
      return { ...b, players: has ? b.players.filter((p) => String(p.id) !== String(player.id)) : [...(b.players || []), player] }
    }),
  }))
}
const filteredPlayers = computed(() => {
  const q = playerSearch.value.trim().toLowerCase()
  return q ? teamPlayers.value.filter((p) => p.name.toLowerCase().includes(q)) : teamPlayers.value
})

// ── Plan CRUD ────────────────────────────────────────────────────────────────
const message = ref({ type: '', text: '' })
const flash = (type, text) => { message.value = { type, text }; setTimeout(() => { message.value = { type: '', text: '' } }, 2500) }

const newPlan = () => {
  editingId.value = null
  title.value = ''
  date.value = props.initialDate || localDateKey()
  startTime.value = ''
  focus.value = 'Mixed'
  totalDuration.value = '90'
  notes.value = ''
  slots.value = []
}
const currentPlan = () => ({
  id: editingId.value || uid(),
  title: title.value.trim(),
  date: date.value,
  startTime: startTime.value,
  focus: focus.value,
  notes: notes.value.trim(),
  totalDuration: totalDuration.value,
  scheduledMinutes: scheduledMinutes.value,
  slots: slots.value,
  drillCount: drillCount.value,
  savedAt: new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }),
})
const savePlan = async () => {
  if(savingPlan.value)return
  if(!activeTeamId.value){flash('error','Select a team before saving.');return}
  if (!title.value.trim()) { flash('error', 'Give your practice a name first.'); return }
  if (!drillCount.value) { flash('error', 'Add at least one drill to save.'); return }
  const rec = currentPlan()
  editingId.value = rec.id
  savingPlan.value=true
  try {
    const res = await axiosPost('coach/practice-plans', {
      id: rec.id,
      team_id: activeTeamId.value || null,
      title: rec.title,
      date: rec.date,
      start_time: rec.startTime || null,
      focus: rec.focus,
      notes: rec.notes,
      total_duration: Number(rec.totalDuration) || null,
      scheduled_minutes: rec.scheduledMinutes,
      drill_count: rec.drillCount,
      slots: rec.slots,
    })
    const saved = res?.data?.data
    if (!saved?.id) throw new Error('Save was not confirmed.')
    editingId.value = saved.id
    await refreshSaved()
    flash('success', 'Practice plan saved & synced to your team.')
    return {...rec,...saved}
  } catch {
    flash('error', 'Could not save the practice. Keep this page open and retry; your draft is still here.')
    return null
  } finally {savingPlan.value=false}
}
const saveAndAssign=async()=>{const saved=await savePlan();if(saved)emit('assign',saved)}
const loadPlan = (p) => {
  editingId.value = p.id
  title.value = p.title || ''
  date.value = p.date || props.initialDate || localDateKey()
  startTime.value = p.startTime || p.start_time || ''
  focus.value = p.focus || 'Mixed'
  totalDuration.value = String(p.totalDuration || p.scheduledMinutes || 90)
  notes.value = p.notes || ''
  slots.value = Array.isArray(p.slots) ? JSON.parse(JSON.stringify(p.slots)) : []
}
const duplicatePlan = (p) => {
  loadPlan(p)
  editingId.value = null
  title.value = `${p.title || 'Practice'} (Copy)`
}
const removePlan = async (id) => {
  try { await axiosDelete('coach/practice-plans/', id) } catch (_) { flash('error','Could not delete the saved plan.'); return }
  await refreshSaved()
  if (editingId.value === id) newPlan()
}

// ── Export ───────────────────────────────────────────────────────────────────
const copyPlan = async () => {
  try { await navigator.clipboard.writeText(buildShareText(currentPlan())); flash('success', 'Plan copied to clipboard.') }
  catch { flash('error', 'Could not copy. Try Print instead.') }
}
const printPlan = () => {
  const el = document.getElementById('practice-sheet')
  if (!el) { window.print(); return }
  // Usable A4 portrait height in px @96dpi (297mm − ~16mm margins). Scale the
  // sheet down to fit so the export is ALWAYS one page, never more.
  const USABLE_H = 1040
  const height = el.offsetHeight || 1
  const scale = Math.min(1, USABLE_H / height)

  const portal = document.createElement('div')
  portal.id = 'practice-print-portal'
  const clone = el.cloneNode(true)
  clone.style.position = 'static'
  clone.style.left = '0'
  clone.style.top = '0'
  clone.style.transform = `scale(${scale})`
  clone.style.transformOrigin = 'top left'
  portal.appendChild(clone)
  document.body.appendChild(portal)
  document.body.classList.add('practice-printing')
  const cleanup = () => { portal.remove(); document.body.classList.remove('practice-printing'); window.removeEventListener('afterprint', cleanup) }
  window.addEventListener('afterprint', cleanup)
  window.print()
  setTimeout(cleanup, 1500)
}

const groupColor = (g) => ({
  Pitchers: '#38BDF8', Hitters: '#F97316', Infield: '#65D84E', Outfield: '#A78BFA', Varsity: '#FACC15', JV: '#F472B6',
}[g] || '#94A3B8')
</script>

<template>
  <component :is="embedded ? 'div' : Layout">
    <div>
    <div class="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)]">
      <div class="w-full px-4 py-6 lg:px-8 lg:py-8 pb-28 md:pb-12">

        <TrainingWorkoutBuilder v-if="routineEditing" :template="routineEditing.template" :assign-enabled="false" @save="saveImported" @cancel="routineEditing=null" /><button class="pp-btn no-print" @click="playerPreview=!playerPreview">Player Preview</button><PlayerWorkoutPreview v-if="playerPreview" :name="title" :date="date" :sections="previewSections" /><div class="practice-framework no-print"><small>FMTRX / TEAM PRACTICE</small><h2>Build your team training</h2><div><button v-for="section in practiceSections" :key="section.name" class="pp-chip" :class="{'pp-chip--on':selectedFramework===section.name}" @click="selectedFramework=section.name;openLibrary()">{{section.name}} ＋</button></div><label>Import a saved routine<select v-model="routineId" class="pp-input"><option value="">Choose Pitching, Hitting or Workout</option><option v-for="r in routines" :key="r.id" :value="String(r.id)">{{r.name}}</option></select></label><label>Destination<select v-model="routineSlot" class="pp-input"><option value="">Add sequential sections</option><option v-for="(slot,i) in slots" :key="slot.id" :value="slot.id">Station group {{i+1}}</option></select></label><button class="pp-btn" :disabled="!routineId" @click="importRoutine">Import independent copy</button><p v-if="libraryError" role="alert">{{libraryError}} <button @click="loadCustom();loadRoutines()">Retry</button></p></div>
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-3 mb-5 no-print">
          <div>
            <h1 class="text-2xl font-black tracking-wide flex items-center gap-2"><span>🧠</span> Practice Planner</h1>
            <p class="text-[var(--app-text-soft)] text-sm mt-0.5">Build a practice, drop in drills, split into stations, and share it with your staff.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button class="pp-btn" @click="newPlan">New</button>
            <button class="pp-btn" @click="copyPlan">Copy</button>
            <button class="pp-btn" @click="printPlan">Print / PDF</button>
            <button v-if="embedded" class="pp-btn pp-btn--primary" :disabled="savingPlan" @click="saveAndAssign">Save & Assign</button><button class="pp-btn pp-btn--primary" :disabled="savingPlan" @click="savePlan">{{ editingId ? 'Update Plan' : 'Save Plan' }}</button>
          </div>
        </div>

        <div v-if="message.text" class="mb-4 text-sm font-bold no-print" :class="message.type === 'success' ? 'text-green-300' : 'text-red-300'">{{ message.text }}</div>

        <div class="grid grid-cols-1 xl:grid-cols-[340px_1fr] gap-5">
          <!-- Left: info + saved plans -->
          <div class="flex flex-col gap-5 no-print">
            <div class="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
              <h2 class="pp-section">📋 Practice Info</h2>
              <label class="pp-label">Title</label>
              <input v-model="title" type="text" placeholder="e.g. Tuesday Hitting Session" class="pp-input" />
              <div class="grid grid-cols-3 gap-2 mt-3">
                <div>
                  <label class="pp-label">Date</label>
                  <input v-model="date" type="date" class="pp-input" />
                </div>
                <div>
                  <label class="pp-label">Start</label>
                  <input v-model="startTime" type="time" class="pp-input" />
                </div>
                <div>
                  <label class="pp-label">Planned</label>
                  <input v-model="totalDuration" type="number" min="0" class="pp-input" />
                </div>
              </div>
              <label class="pp-label mt-3">Focus</label>
              <select v-model="focus" class="pp-input">
                <option v-for="f in FOCUS_OPTIONS" :key="f" :value="f">{{ f }}</option>
              </select>
              <label class="pp-label mt-3">Notes</label>
              <textarea v-model="notes" rows="2" class="pp-input" placeholder="Anything the staff should know…"></textarea>
            </div>

            <div class="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4">
              <h2 class="pp-section flex items-center gap-2">💾 Saved Plans
                <span v-if="syncing" class="text-[10px] text-[var(--app-text-soft)] font-bold normal-case">syncing…</span>
                <span v-else-if="offline" class="text-[10px] text-amber-300/80 font-bold normal-case">offline (local only)</span>
                <span v-else class="text-[10px] text-green-300/70 font-bold normal-case">team-synced</span>
              </h2>
              <p v-if="!savedPlans.length" class="text-[var(--app-text-soft)] text-sm">No saved plans yet.</p>
              <div v-for="p in savedPlans" :key="p.id" class="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-soft)] p-3 mb-2"
                :class="editingId === p.id ? 'border-[#C00000]/50' : ''">
                <div class="flex items-center justify-between gap-2">
                  <button class="text-left flex-1 min-w-0" @click="loadPlan(p)">
                    <p class="text-sm font-bold text-[var(--app-text)] truncate">{{ p.title || 'Untitled' }}</p>
                    <p class="text-[11px] text-[var(--app-text-soft)]">{{ p.date }} · {{ p.drillCount }} drills · {{ minutesToTimestamp(p.scheduledMinutes) }}</p>
                  </button>
                  <div class="flex gap-1.5 shrink-0">
                    <button class="pp-mini" title="Duplicate" @click="duplicatePlan(p)">⧉</button>
                    <button class="pp-mini pp-mini--danger" title="Delete" @click="removePlan(p.id)">✕</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Right: timeline -->
          <div>
            <!-- Toolbar + totals -->
            <div class="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 mb-4 flex flex-wrap items-center gap-3 justify-between no-print">
              <div class="flex gap-2">
                <button class="pp-btn pp-btn--primary" @click="openAddDrill()">+ Add Drill</button>
                <button class="pp-btn" @click="openLibrary()">📚 Drill Library</button>
                <button class="pp-btn" @click="showEquipment = true">🧰 Equipment</button>
              </div>
              <div class="flex items-center gap-4 text-sm">
                <span class="text-[var(--app-text-soft)]">⏱ <b class="text-[var(--app-text)]">{{ minutesToTimestamp(scheduledMinutes) }}</b> scheduled</span>
                <span :class="isOver ? 'text-red-300' : 'text-[var(--app-text-soft)]'">
                  {{ isOver ? `⚠ ${minutesToTimestamp(Math.abs(remaining))} over` : `${minutesToTimestamp(remaining)} left` }}
                </span>
                <span class="text-[var(--app-text-soft)]">🎯 <b class="text-[var(--app-text)]">{{ drillCount }}</b> drills</span>
              </div>
            </div>

            <!-- Printable plan title -->
            <div class="hidden print:block mb-3">
              <h1 class="text-xl font-black">{{ title || 'Practice Plan' }}</h1>
              <p class="text-sm">{{ date }} · Focus: {{ focus }} · Planned {{ totalDuration }} min · Scheduled {{ minutesToTimestamp(scheduledMinutes) }}</p>
            </div>

            <!-- Empty -->
            <div v-if="!slots.length" class="rounded-2xl border border-dashed border-[var(--app-border)] bg-[var(--app-surface)] p-10 text-center no-print">
              <p class="text-[var(--app-text-soft)]">No drills yet. Add a drill or pull one from the library to start building the timeline.</p>
            </div>

            <!-- Timeline -->
            <div class="flex flex-col gap-3" id="practice-print">
              <div v-for="(slot, idx) in timeline" :key="slot.id" class="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
                <div class="flex items-center justify-between px-4 py-2 bg-[var(--app-surface-soft)] border-b border-[var(--app-border)]">
                  <div class="flex items-center gap-2">
                    <span class="text-[var(--training-link)] font-black text-sm tabular-nums">{{ slot.startLabel }} → {{ slot.endLabel }}</span>
                    <span class="text-[var(--app-text-soft)] text-xs">({{ slot.duration }} min)</span>
                    <span v-if="slot.blocks.length > 1" class="text-[10px] font-black uppercase text-[var(--training-purple)] border border-[#A78BFA]/40 rounded-full px-2 py-0.5">⟺ {{ slot.blocks.length }} stations</span>
                  </div>
                  <div class="flex gap-1 no-print">
                    <button class="pp-mini" :disabled="idx === 0" @click="moveSlot(idx, -1)">↑</button>
                    <button class="pp-mini" :disabled="idx === timeline.length - 1" @click="moveSlot(idx, 1)">↓</button>
                    <button class="pp-mini" title="Add a parallel station" @click="openLibrary(slot.id)">+⟺</button>
                  </div>
                </div>

                <div class="p-3 grid gap-3" :class="slot.blocks.length > 1 ? 'sm:grid-cols-2' : ''">
                  <div v-for="b in slot.blocks" :key="b.id" class="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-soft)] p-3">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <p class="font-bold text-[var(--app-text)] text-sm">{{ b.name }}</p>
                        <p class="text-[11px] text-[var(--app-text-soft)]">{{ b.focus }}</p>
                      </div>
                      <button class="pp-mini pp-mini--danger no-print shrink-0" @click="removeBlock(slot.id, b.id)">✕</button>
                    </div>

                    <div class="flex flex-wrap items-center gap-2 mt-2">
                      <span class="text-[10px] font-black uppercase rounded px-2 py-0.5" :style="{ background: groupColor(b.group) + '22', color: groupColor(b.group) }">{{ b.group }}</span>
                      <div class="flex items-center gap-1 no-print">
                        <input type="number" min="1" :value="b.minutes" @change="setBlockMinutes(b.id, $event.target.value)" class="pp-num" />
                        <span class="text-[10px] text-[var(--app-text-soft)]">min</span>
                      </div>
                      <span class="hidden print:inline text-[11px] text-[var(--app-text-soft)]">{{ b.minutes }} min</span>
                    </div>

                    <div class="flex flex-wrap gap-2 mt-2 no-print">
                      <select :value="b.group" @change="setBlockField(b.id, 'group', $event.target.value)" class="pp-mini-select">
                        <option v-for="g in GROUP_OPTIONS" :key="g" :value="g">{{ g }}</option>
                      </select>
                      <button class="pp-mini-btn" @click="openBlockLoc(b.id)">📍 {{ b.location || 'Location' }}</button>
                      <button class="pp-mini-btn" @click="openBlockEquip(b.id)">🧰 {{ (b.equipment || []).length ? `${b.equipment.length} equip` : 'Equipment' }}</button>
                      <button class="pp-mini-btn" @click="openPlayers(b.id)">👥 {{ (b.players || []).length || 'Players' }}</button>
                    </div>

                    <p v-if="b.location" class="text-[11px] text-[var(--training-success)] mt-2 font-bold">📍 {{ b.location }}</p>
                    <div v-if="(b.equipment || []).length" class="flex flex-wrap gap-1 mt-1">
                      <span v-for="t in b.equipment" :key="t" class="text-[9px] text-[var(--app-text-soft)] bg-[var(--app-surface-soft)] border border-[var(--app-border)] rounded px-1.5 py-0.5">🧰 {{ t }}</span>
                    </div>
                    <button v-if="b.exercises?.length" class="pp-mini-btn no-print" @click="editImported(b)">Edit imported routine · {{b.exercises.length}} exercises</button><label class="no-print text-xs text-[var(--app-text-soft)]">Coach instructions<textarea v-model="b.drillNotes" class="pp-input" rows="2"></textarea></label><p v-if="b.drillNotes" class="text-[11px] text-[var(--app-text-soft)] mt-2 italic">{{ b.drillNotes }}</p>
                    <p v-if="(b.players || []).length" class="text-[11px] text-[var(--training-link)] mt-1">{{ b.players.map(p => p.name).join(', ') }}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- One-page printable sheet (off-screen; cloned + scaled to fit on Print). -->
    <div id="practice-sheet" class="pp-sheet">
      <div class="ps-top">
        <div>
          <div class="ps-brand">{{ (title || 'Baseball Practice Plan').toUpperCase() }}</div>
          <div class="ps-sub">{{ formatSheetDate(date) }}<template v-if="startTime"> · {{ fmtClock(startMinutes) }} start</template> · Focus: {{ focus }} · {{ minutesToTimestamp(scheduledMinutes) }} ({{ drillCount }} drills)</div>
        </div>
        <div class="ps-logo">FMTRX</div>
      </div>

      <table class="ps-table">
        <tbody>
          <tr v-for="slot in printSlots" :key="slot.id">
            <td class="ps-time">{{ slot.label }}</td>
            <td class="ps-cell">
              <div v-for="b in slot.blocks" :key="b.id" class="ps-block">
                <div class="ps-line">
                  <span class="ps-name">{{ b.name }}</span>
                  <span class="ps-min">{{ b.minutes }}m</span>
                </div>
                <div class="ps-meta">
                  <span class="ps-group">{{ b.group }}</span>
                  <span v-if="b.location" class="ps-loc">📍 {{ b.location }}</span>
                  <span v-if="(b.equipment || []).length" class="ps-eq">🧰 {{ b.equipment.join(', ') }}</span>
                </div>
                <div v-if="b.drillNotes" class="ps-note">{{ b.drillNotes }}</div>
                <div v-if="(b.players || []).length" class="ps-players">{{ b.players.map(p => p.name).join(', ') }}</div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <div v-if="notes" class="ps-footnote">Notes: {{ notes }}</div>
      <div class="ps-foot">TRAIN · TRACK · TRANSFORM — fmtrx.com</div>
    </div>
    </div>

    <!-- Add Drill modal -->
      <Dialog v-if="showAddDrill" :open="true" class="pp-modal" @close="showAddDrill = false" @click.self="showAddDrill = false">
        <DialogPanel class="pp-modal-card">
          <DialogTitle as="h3" class="pp-section">+ Add Drill {{ parallelTargetSlotId ? '(parallel station)' : '' }}</DialogTitle>
          <label class="pp-label">Drill name</label>
          <input v-model="drillForm.name" class="pp-input" placeholder="e.g. Tee Work" />
          <div class="grid grid-cols-2 gap-2 mt-3">
            <div><label class="pp-label">Minutes</label><input v-model="drillForm.minutes" type="number" min="1" class="pp-input" /></div>
            <div><label class="pp-label">Focus</label>
              <select v-model="drillForm.focus" class="pp-input"><option v-for="c in DRILL_CATEGORIES" :key="c" :value="c">{{ c }}</option></select>
            </div>
          </div>
          <label class="pp-label mt-3">Group</label>
          <select v-model="drillForm.group" class="pp-input"><option v-for="g in GROUP_OPTIONS" :key="g" :value="g">{{ g }}</option></select>
          <label class="pp-label mt-3">Notes / coaching cues</label>
          <textarea v-model="drillForm.notes" rows="2" class="pp-input"></textarea>
          <div class="flex justify-end gap-2 mt-4">
            <button class="pp-btn" @click="showAddDrill = false">Cancel</button>
            <button class="pp-btn pp-btn--primary" @click="addCustomDrill">Add to Plan</button>
          </div>
        </DialogPanel>
      </Dialog>


    <!-- Library modal -->
      <Dialog v-if="showLibrary" :open="true" class="pp-modal" @close="showLibrary = false" @click.self="showLibrary = false">
        <DialogPanel class="pp-modal-card pp-modal-card--lg">
          <div class="flex items-center justify-between gap-2">
            <DialogTitle as="h3" class="pp-section">📚 Drill Library {{ parallelTargetSlotId ? '(parallel station)' : '' }}</DialogTitle>
            <button class="pp-mini" @click="showLibrary = false">✕</button>
          </div>
          <input v-model="librarySearch" class="pp-input mt-1" placeholder="Search drills…" />
          <div class="flex flex-wrap gap-1.5 my-3">
            <button v-for="c in ['All', ...DRILL_CATEGORIES]" :key="c" class="pp-chip" :class="libraryFilter === c ? 'pp-chip--on' : ''" @click="libraryFilter = c">{{ c }}</button>
          </div>
          <label class="flex items-center gap-2 mb-3 text-xs text-[var(--app-text-soft)] cursor-pointer select-none">
            <input type="checkbox" v-model="onlyRunnable" class="accent-[#C00000]" />
            Only show drills I can run with my equipment
            <button type="button" class="ml-auto text-[10px] font-black uppercase text-[var(--training-link)]" @click.prevent="showEquipment = true">Edit equipment</button>
          </label>
          <div class="overflow-y-auto pr-1" style="max-height: 48vh;">
            <button v-for="d in filteredLibrary" :key="d.id" class="w-full text-left rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-soft)] hover:bg-[var(--app-surface-soft)] p-3 mb-2" @click="addFromLibrary(d)">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-[var(--app-text)] text-sm">{{ d.name }}<span v-if="d.isCustom" class="ml-1 text-[9px] text-[var(--training-link)]">CUSTOM</span></span>
                <span class="text-[11px] text-[var(--app-text-soft)] shrink-0">{{ d.category }} · {{ d.suggestedMinutes }}m</span>
              </div>
              <p v-if="d.objective" class="text-[11px] text-[var(--app-text-soft)] mt-0.5">{{ d.objective }}</p>
              <div v-if="d.skill || d.difficulty || (d.equipmentTags && d.equipmentTags.length)" class="flex items-center flex-wrap gap-2 mt-1">
                <span v-if="d.skill" class="text-[9px] font-black uppercase tracking-wide text-[var(--training-link)] border border-[#38BDF8]/40 rounded-full px-2 py-0.5">{{ d.skill }}</span>
                <span v-if="d.difficulty" class="text-[10px] text-amber-300">{{ '★'.repeat(d.difficulty) }}</span>
                <span v-for="t in (d.equipmentTags || [])" :key="t" class="text-[9px] text-[var(--app-text-soft)] bg-[var(--app-surface-soft)] border border-[var(--app-border)] rounded px-1.5 py-0.5">🧰 {{ t }}</span>
              </div>
            </button>
            <p v-if="!filteredLibrary.length" class="text-[var(--app-text-soft)] text-sm text-center py-6">No drills match.</p>
          </div>
        </DialogPanel>
      </Dialog>


    <!-- Player picker modal -->
      <Dialog v-if="showPlayers" :open="true" class="pp-modal" @close="showPlayers = false" @click.self="showPlayers = false">
        <DialogPanel class="pp-modal-card">
          <div class="flex items-center justify-between gap-2">
            <DialogTitle as="h3" class="pp-section">👥 Assign Players</DialogTitle>
            <button class="pp-mini" @click="showPlayers = false">✕</button>
          </div>
          <input v-model="playerSearch" class="pp-input mt-1" placeholder="Search players…" />
          <div class="overflow-y-auto mt-3" style="max-height: 50vh;">
            <p v-if="playersLoading" class="text-[var(--app-text-soft)] text-sm">Loading roster…</p>
            <p v-else-if="!filteredPlayers.length" class="text-[var(--app-text-soft)] text-sm">No players found for this team.</p>
            <button v-for="p in filteredPlayers" :key="p.id"
              class="w-full text-left rounded-lg border border-[var(--app-border)] px-3 py-2 mb-1.5 flex items-center justify-between"
              :class="(blockById(playerBlockId)?.players || []).some(x => String(x.id) === String(p.id)) ? 'bg-[#C00000]/20 border-[#C00000]/40' : 'bg-[var(--app-surface-soft)]'"
              @click="togglePlayer(p)">
              <span class="text-sm text-[var(--app-text)]">{{ p.name }}</span>
              <span v-if="(blockById(playerBlockId)?.players || []).some(x => String(x.id) === String(p.id))" class="text-[var(--training-success)] text-sm">✓</span>
            </button>
          </div>
          <div class="flex justify-end mt-3"><button class="pp-btn pp-btn--primary" @click="showPlayers = false">Done</button></div>
        </DialogPanel>
      </Dialog>


    <!-- Available Equipment modal -->
      <Dialog v-if="showEquipment" :open="true" class="pp-modal" @close="showEquipment = false" @click.self="showEquipment = false">
        <DialogPanel class="pp-modal-card pp-modal-card--lg">
          <div class="flex items-center justify-between gap-2">
            <DialogTitle as="h3" class="pp-section">🧰 Available Equipment</DialogTitle>
            <button class="pp-mini" @click="showEquipment = false">✕</button>
          </div>
          <p class="text-[11px] text-[var(--app-text-soft)] mb-2">Check the gear your program has. The drill library can then show only drills you can run.</p>
          <div class="flex gap-2 mb-3">
            <button class="pp-btn" @click="setAllEquipment(true)">Select all</button>
            <button class="pp-btn" @click="setAllEquipment(false)">Clear all</button>
          </div>
          <div class="overflow-y-auto pr-1" style="max-height: 52vh;">
            <div v-for="(items, cat) in EQUIPMENT_LIBRARY" :key="cat" class="mb-3">
              <div class="text-[10px] font-black uppercase tracking-widest text-[var(--app-text-soft)] mb-1.5">{{ cat }}</div>
              <div class="flex flex-wrap gap-1.5">
                <button v-for="item in items" :key="item" type="button"
                  class="pp-chip" :class="hasEquipment(item) ? 'pp-chip--on' : ''"
                  @click="toggleEquipment(item)">
                  {{ hasEquipment(item) ? '✓ ' : '' }}{{ item }}
                </button>
              </div>
            </div>
          </div>
          <div class="flex justify-end mt-3"><button class="pp-btn pp-btn--primary" @click="showEquipment = false">Done</button></div>
        </DialogPanel>
      </Dialog>


    <!-- Per-block equipment modal -->
      <Dialog v-if="showBlockEquip" :open="true" class="pp-modal" @close="showBlockEquip = false" @click.self="showBlockEquip = false">
        <DialogPanel class="pp-modal-card pp-modal-card--lg">
          <div class="flex items-center justify-between gap-2">
            <DialogTitle as="h3" class="pp-section">🧰 Equipment — {{ targetBlock?.name || 'drill' }}</DialogTitle>
            <button class="pp-mini" @click="showBlockEquip = false">✕</button>
          </div>
          <p class="text-[11px] text-[var(--app-text-soft)] mb-2">Pick the equipment this drill/station will use.</p>
          <div class="overflow-y-auto pr-1" style="max-height: 52vh;">
            <div v-for="(items, cat) in EQUIPMENT_LIBRARY" :key="cat" class="mb-3">
              <div class="text-[10px] font-black uppercase tracking-widest text-[var(--app-text-soft)] mb-1.5">{{ cat }}</div>
              <div class="flex flex-wrap gap-1.5">
                <button v-for="item in items" :key="item" type="button" class="pp-chip" :class="blockHasEquip(item) ? 'pp-chip--on' : ''" @click="toggleBlockEquip(item)">{{ blockHasEquip(item) ? '✓ ' : '' }}{{ item }}</button>
              </div>
            </div>
          </div>
          <div class="flex justify-end mt-3"><button class="pp-btn pp-btn--primary" @click="showBlockEquip = false">Done</button></div>
        </DialogPanel>
      </Dialog>


    <!-- Per-block location modal -->
      <Dialog v-if="showBlockLoc" :open="true" class="pp-modal" @close="showBlockLoc = false" @click.self="showBlockLoc = false">
        <DialogPanel class="pp-modal-card pp-modal-card--lg">
          <div class="flex items-center justify-between gap-2">
            <DialogTitle as="h3" class="pp-section">📍 Location — {{ targetBlock?.name || 'drill' }}</DialogTitle>
            <button class="pp-mini" @click="showBlockLoc = false">✕</button>
          </div>
          <input v-model="locSearch" class="pp-input mt-1" placeholder="Search locations…" />
          <div class="mt-2"><button class="pp-chip" @click="setBlockLocation('')">Clear location</button></div>
          <div class="overflow-y-auto pr-1 mt-2" style="max-height: 50vh;">
            <div v-for="(items, cat) in filteredLocations" :key="cat" class="mb-3">
              <div class="text-[10px] font-black uppercase tracking-widest text-[var(--app-text-soft)] mb-1.5">{{ cat }}</div>
              <div class="flex flex-wrap gap-1.5">
                <button v-for="loc in items" :key="loc" type="button" class="pp-chip" :class="targetBlock?.location === loc ? 'pp-chip--on' : ''" @click="setBlockLocation(loc)">{{ loc }}</button>
              </div>
            </div>
          </div>
        </DialogPanel>
      </Dialog>

  </component>
</template>

<style scoped>
.practice-framework{padding:20px;background:#12223b;border:1px solid #304963;border-radius:14px;margin-bottom:20px}.practice-framework h2{font-size:24px;font-weight:800;margin:10px 0}.practice-framework>div{display:flex;flex-wrap:wrap;gap:8px;margin:15px 0}.practice-framework label{display:inline-block;max-width:100%;margin:10px 10px 10px 0}.practice-framework [role=alert]{color:#ffb6c4}

.pp-tabs { display: inline-flex; gap: 4px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); border-radius: 12px; padding: 4px; }
.pp-tab { background: transparent; border: none; color: rgba(255,255,255,.55); font-weight: 800; font-size: 13px; letter-spacing: .03em; padding: 8px 22px; border-radius: 9px; cursor: pointer; }
.pp-tab:hover { color: rgba(255,255,255,.8); }
.pp-tab--on { background: #d8232a; color: #fff; }
.pp-section { font-size: 13px; font-weight: 900; text-transform: uppercase; letter-spacing: .04em; color: #fff; margin-bottom: 10px; }
.pp-label { display: block; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: rgba(255,255,255,.45); margin-bottom: 4px; }
.pp-input {
  width: 100%; border-radius: 8px; border: 1px solid rgba(255,255,255,.15);
  background: rgba(255,255,255,.05); color: #fff; font-size: 13px; padding: 8px 10px; outline: none;
}
.pp-input:focus { border-color: rgba(248,113,113,.5); }
/* Override the global repeating select arrow with a single custom chevron. */
select.pp-input,
.pp-mini-select {
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M6 9l6 6 6-6'/></svg>");
  background-repeat: no-repeat;
  background-position: right 10px center;
  background-size: 14px;
}
select.pp-input { padding-right: 32px; }
.pp-mini-select { padding-right: 22px; background-position: right 5px center; background-size: 11px; }
.pp-num { width: 56px; text-align: center; border-radius: 6px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.05); color: #fff; font-size: 12px; padding: 3px 5px; outline: none; }
.pp-btn { border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.05); color: rgba(255,255,255,.85); border-radius: 8px; padding: 8px 14px; font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; cursor: pointer; }
.pp-btn--primary { background: #C00000; border-color: #C00000; color: #fff; }
.pp-btn--primary:hover { background: #a30000; }
.pp-mini { border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.05); color: rgba(255,255,255,.8); border-radius: 6px; width: 26px; height: 26px; font-size: 12px; cursor: pointer; }
.pp-mini:disabled { opacity: .35; }
.pp-mini--danger { color: #F87171; border-color: rgba(248,113,113,.4); }
.pp-mini-select { border-radius: 6px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.05); color: #fff; font-size: 11px; padding: 3px 6px; outline: none; }
.pp-mini-btn { border-radius: 6px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.05); color: rgba(255,255,255,.8); font-size: 11px; padding: 3px 8px; cursor: pointer; }
.pp-chip { border-radius: 999px; border: 1px solid rgba(255,255,255,.15); background: rgba(255,255,255,.05); color: rgba(255,255,255,.6); font-size: 11px; font-weight: 700; padding: 4px 10px; cursor: pointer; }
.pp-chip--on { background: rgba(8,155,255,.18); border-color: rgba(8,155,255,.5); color: #38BDF8; }
:global(.pp-modal) { position: fixed; inset: 0; z-index: 210; background: rgba(2,8,20,.82); display: flex; align-items: flex-start; justify-content: center; padding: 24px 16px; overflow-y: auto; }
:global(.pp-modal-card) { width: 100%; max-width: 460px; border-radius: 16px; border: 1px solid rgba(255,255,255,.15); background: #0a1020; padding: 18px; }
:global(.pp-modal-card--lg) { max-width: 640px; }

/* ── One-page printable sheet (light, station-map style) ── */
.pp-sheet {
  position: absolute; left: -10000px; top: 0;
  width: 720px; box-sizing: border-box;
  background: #fff; color: #0a1f3c;
  font-family: Arial, Helvetica, sans-serif; padding: 16px;
}
.ps-top {
  display: flex; align-items: center; justify-content: space-between;
  background: #0a1f3c; color: #fff; padding: 12px 16px; border-radius: 4px;
}
.ps-brand { font-size: 22px; font-weight: 900; letter-spacing: 1px; }
.ps-sub { font-size: 11px; color: #cbd5e1; margin-top: 2px; }
.ps-logo { font-size: 18px; font-weight: 900; font-style: italic; color: #fff; }
.ps-table { width: 100%; border-collapse: collapse; margin-top: 12px; table-layout: fixed; }
.ps-time {
  width: 86px; vertical-align: top; text-align: center;
  background: #0a1f3c; color: #fff; font-weight: 800; font-size: 14px;
  padding: 10px 6px; border: 2px solid #fff;
}
.ps-cell { border: 1px solid #cbd5e1; padding: 6px 12px; vertical-align: top; }
.ps-block { padding: 5px 0; border-bottom: 1px dashed #e2e8f0; }
.ps-block:last-child { border-bottom: none; }
.ps-line { display: flex; align-items: baseline; justify-content: space-between; }
.ps-name { font-weight: 800; font-size: 14px; color: #0a1f3c; }
.ps-min { font-size: 11px; color: #64748b; font-weight: 700; }
.ps-meta { font-size: 11px; color: #475569; margin-top: 1px; }
.ps-group { font-weight: 800; color: #C00000; text-transform: uppercase; margin-right: 10px; }
.ps-loc { margin-right: 10px; color: #166534; font-weight: 700; }
.ps-eq { color: #475569; }
.ps-note { font-size: 11px; color: #64748b; font-style: italic; margin-top: 1px; }
.ps-players { font-size: 11px; color: #1d4ed8; margin-top: 1px; }
.ps-footnote { font-size: 11px; color: #475569; margin-top: 10px; }
.ps-foot { text-align: center; font-size: 10px; font-weight: 800; letter-spacing: 2px; color: #94a3b8; margin-top: 12px; }
.practice-framework{background:linear-gradient(115deg,#141830,#1a1f45);color:white;padding:28px;border-radius:18px;border:0}.practice-framework h2{font-size:30px;letter-spacing:-.035em}.practice-framework small{color:#aacbeb;letter-spacing:1.4px}.practice-framework label{font-size:13px;color:#c9d6e7}.pp-section{color:var(--app-text,#f8fafc)}.pp-label{color:var(--app-text-soft,#b9bec7)}.pp-input,.pp-num,.pp-mini-select{color-scheme:var(--training-color-scheme);background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);color:var(--app-text,#f8fafc);min-height:42px}.pp-btn,.pp-mini,.pp-mini-btn,.pp-chip{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);color:var(--app-text,#f8fafc);min-height:42px;border-radius:10px;text-transform:none}.pp-btn--primary{background:var(--training-accent);border-color:var(--training-accent);color:white}.pp-btn--primary:hover{background:var(--training-accent-hover)}.pp-chip--on{background:var(--training-accent);border-color:#99b9df;color:white}.pp-mini--danger{color:var(--training-danger)}:global(.pp-modal-card){background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);color:var(--app-text,#f8fafc);border-radius:20px}.pp-tabs{background:var(--app-surface-soft,#111827);border-color:var(--app-border,#ffffff1f)}.pp-tab{color:var(--app-text-soft,#b9bec7)}.pp-tab--on{background:var(--training-accent);color:white}@media(max-width:760px){.practice-framework{padding:18px}.practice-framework h2{font-size:25px}.pp-input{font-size:16px}}
</style>

<style>
@media print {
  @page { size: A4 portrait; margin: 8mm; }
  body.practice-printing { background: #fff !important; }
  /* Show only the cloned, scaled one-page sheet. */
  body.practice-printing > *:not(#practice-print-portal) { display: none !important; }
  #practice-print-portal { display: block !important; }
  #practice-print-portal,
  #practice-print-portal * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  /* The cloned sheet was off-screen; bring it back on-page (printPlan also sets these inline). */
  #practice-print-portal .pp-sheet { position: static !important; left: 0 !important; top: 0 !important; }
}

</style>
