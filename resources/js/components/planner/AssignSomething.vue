<script setup>
import {ref, computed, onMounted} from 'vue'
import PlayerWorkoutPreview from '@/components/workouts/PlayerWorkoutPreview.vue'
import TrainingPlannerModal from '@/components/training/TrainingPlannerModal.vue'
import TrainingLibrary from '@/components/training/TrainingLibrary.vue'
import PracticePlanner from '@/pages/practice/PracticePlanner.vue'
import {TRAINING_CATEGORIES, recurringDates, practiceBuckets, clone} from '@/features/training/trainingFramework'
import {useAxiosAuth} from '@/composables/axios-auth'
import {SCORED_SESSIONS, simpleAssignment, createAssignmentSchedule} from '@/features/planner/lib/assignmentFlow'
const props = defineProps({teamId: [String, Number], teamName: String, date: String, initialCategory: String})
const emit = defineEmits(['close', 'assigned', 'advanced'])
const {axiosGet, axiosPost} = useAxiosAuth()
const step = ref(0), kind = ref(''), session = ref(''), title = ref(''), notes = ref(''), date = ref(props.date), due = ref(''), players = ref([]), roster = ref([]), groups = ref([]), templates = ref([]), template = ref(null), error = ref(''), loading = ref(true), busy = ref(false), audience = ref('team')
const category=ref(''), practice=ref(null), repeatUntil=ref(props.date || ''), weekdays=ref([])
function chooseCategory(value){category.value=value;kind.value=value==='team_practice'?'practice':'guided';step.value=1;template.value=null;practice.value=null}
function useWorkout(value){template.value=value;title.value=value.name;step.value=2}
function usePractice(value){practice.value=value;title.value=value.title;step.value=2}
function addRecurring(){try{dates.value=[...new Set([...dates.value,...recurringDates(date.value,repeatUntil.value,weekdays.value)])].sort();error.value=''}catch(e){error.value=e.message}}
if (TRAINING_CATEGORIES.some(c=>c.id===props.initialCategory)) chooseCategory(props.initialCategory)
const dates = ref(props.date ? [props.date] : [])
const started = ref(false), savedDates = ref([])
const schedule = createAssignmentSchedule()
const modalTitle=computed(()=>step.value>=2 ? 'Assign Training' : (TRAINING_CATEGORIES.find(c=>c.id===category.value)?.name || 'Assign Training'))
const practiceSnapshot=computed(()=>practice.value ? practiceBuckets(practice.value) : [])
function addDate() {
  if (date.value && !dates.value.includes(date.value)) dates.value = [...dates.value, date.value].sort()
}
function removeDate(value) { dates.value = dates.value.filter(d => d !== value) }
const name = p => p.name?.full || p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Player'
const ready = computed(() => kind.value === 'guided' ? !!template.value : !!title.value.trim() && (kind.value === 'quick' || !!session.value))
onMounted(async () => {
  try {
    const [people, teams, library] = await Promise.all([axiosGet(`coach/teams/${props.teamId}`), axiosGet(`coach/player-groups?team_id=${props.teamId}`).catch(()=>({data:{data:[]}})), axiosGet('coach/workout-templates').catch(()=>({data:{data:[]}}))])
    roster.value = people.data.data || []; groups.value = teams.data.data || []; templates.value = library.data.data || []
    players.value = roster.value.map(p => String(p.id ?? p.user_id))
  } catch {error.value = 'Could not load assignment options. Close and retry.'}
  finally {loading.value = false}
})
function choose(value) {category.value='';kind.value = value; step.value = 1; title.value = ''; session.value = ''; template.value = null}
function chooseSession(s) {session.value = s.id; title.value = s.name + ' Session'}
function selectAudience(value) {audience.value = value; players.value = value === 'team' ? roster.value.map(p=>String(p.id ?? p.user_id)) : []}
function selectGroup(e) {const g = groups.value.find(g=>String(g.id)===e.target.value); players.value = (g?.member_ids || []).map(String)}
async function publish() {
  if (busy.value || !players.value.length) return
  busy.value = true; error.value = ''
  try {
    started.value = true
    await schedule.publish(dates.value, async ({date: assignmentDate, id, itemId}) => {
      let body
      if(kind.value==='practice') {
        body={id,team_id:String(props.teamId),date:assignmentDate,name:title.value,status:'published',assigned_player_ids:players.value,settings:{assignment_kind:'guided',training_category:'team_practice',practice_plan_id:practice.value.id,due_time:due.value || null},buckets:clone(practiceSnapshot.value)}
        if(notes.value) body.buckets.push({type:'coach_notes',note:notes.value,items:[]})
      } else if (kind.value === 'guided') {
        const {data} = await axiosPost(`coach/workout-templates/${template.value.id}/use`, {id, team_id: String(props.teamId), date: assignmentDate, player_ids: players.value})
        body = {...data.data, assigned_player_ids: players.value, status: 'published', settings: {...data.data.settings, assignment_kind: 'guided', training_category: category.value || template.value.category, due_time: due.value || null}}
        if (notes.value) body.buckets = [...body.buckets, {type: 'coach_notes', note: notes.value, items: []}]
      } else body = simpleAssignment({id, itemId, teamId: props.teamId, kind: kind.value, sessionType: session.value, name: title.value, instructions: notes.value, date: assignmentDate, dueTime: due.value, players: players.value})
      const {data} = await axiosPost('coach/daily-plans', body)
      if (!data?.data?.id) throw new Error('Save was not confirmed. Retry with this form open.')
      savedDates.value = [...savedDates.value, assignmentDate]
    })
    emit('assigned')
  } catch(e) {error.value = e.response?.data?.message || e.message || 'Assignment could not be saved.'}
  finally {busy.value = false}
}
</script>
<template>
 <TrainingPlannerModal :title="modalTitle" :context="[teamName, props.date].filter(Boolean).join(' · ')" :busy="busy" :confirm-close="step>0" :page-key="step" @close="emit('close')">
  <section class="assign-flow" aria-label="Assign training">
    <header><button :disabled="busy || started" @click="step ? step-- : emit('close')">← {{step ? 'Back' : 'Cancel'}}</button><span>{{ step ? `Step ${step} of 3` : teamName }}</span></header>
    <p v-if="error" role="alert">{{error}}</p><p v-if="loading" role="status">Loading your team and library…</p>
    <template v-if="step===0">
      <h2>Assign Training</h2><p class="info">Choose a training category. Your team and selected date stay with you.</p>
      <div class="training-category-grid"><button v-for="c in TRAINING_CATEGORIES" :key="c.id" class="category-card" :disabled="loading || !!error" @click="chooseCategory(c.id)"><span>{{c.icon}}</span><strong>{{c.name}}</strong><small>{{c.description}}</small><b>Build or select a plan →</b></button></div>
      <h3 class="secondary-heading">Other assignment options</h3>
      <button v-for="option in [{id:'quick',icon:'✓',name:'Quick Task',hint:'Simple instructions with a completion check-off.'},{id:'guided',icon:'▤',name:'Guided Workout',hint:'Exercises, sets and reps from your workout library.'},{id:'scored',icon:'▥',name:'Scored Session',hint:'Record actual performance using FMTRX scoring tools.'}]" :key="option.id" class="choice" :disabled="loading || !!error" @click="choose(option.id)"><span class="choice-icon">{{option.icon}}</span><span><strong>{{option.name}}</strong><small>{{option.hint}}</small></span><span>›</span></button>
      <p class="info">Live AB / Game scoring is coach-controlled. Start games from Sessions.</p>
    </template>
    <template v-if="step===1 && category">
      <PracticePlanner v-if="category==='team_practice'" embedded :initial-date="date" @assign="usePractice" />
      <TrainingLibrary v-else :key="category" :category="category" @select="useWorkout" @back="step=0;category=''" />
    </template>
    <template v-if="step===1 && !category">
      <h2>{{kind==='quick'?'Assign a Quick Task':kind==='guided'?'Choose a Guided Workout':'Assign a Scored Session'}}</h2>
      <template v-if="kind==='scored'"><button v-for="s in SCORED_SESSIONS" :key="s.id" class="choice" :class="{selected:session===s.id}" :aria-pressed="session===s.id" @click="chooseSession(s)"><span><strong>{{s.name}}</strong><small>{{s.description}}</small></span><span>{{session===s.id?'●':'○'}}</span></button></template>
      <template v-if="kind==='guided'"><button v-for="t in templates" :key="t.id" class="choice" :class="{selected:template?.id===t.id}" @click="template=t;title=t.name"><span><strong>{{t.name}}</strong><small>{{t.sections?.length || 0}} blocks · {{t.estimated_duration_minutes || '—'}} minutes</small></span></button><p v-if="!templates.length">Your library has no workouts yet.</p><button @click="emit('advanced')">Build a custom workout →</button></template>
      <label v-else>Assignment name<input v-model="title" maxlength="200" placeholder="What should the player do?"></label>
      <button class="primary" :disabled="!ready" @click="step=2">Next: Choose Players →</button>
    </template>
    <template v-if="step===2">
      <h2>Who and when?</h2><p>{{teamName}} · only selected players receive this assignment.</p>
      <div class="tabs"><button v-for="a in ['team','group','individuals']" :key="a" :class="{selected:audience===a}" @click="selectAudience(a)">{{a==='team'?'Entire Team':a==='group'?'Saved Group':'Individual Players'}}</button></div>
      <label v-if="audience==='group'">Group<select aria-label="Assignment group" @change="selectGroup"><option value="">Choose a group</option><option v-for="g in groups" :key="g.id" :value="g.id">{{g.name}}</option></select><small v-if="!groups.length">No saved groups. Choose individual players instead.</small></label>
      <div v-if="audience==='individuals'" class="player-list"><label v-for="p in roster" :key="p.id ?? p.user_id"><input type="checkbox" v-model="players" :value="String(p.id ?? p.user_id)">{{name(p)}}</label></div>
      <p>{{players.length}} players selected</p><div class="fields"><label>Add a date<input type="date" v-model="date"><button type="button" :disabled="!date" @click="addDate">+ Add Date</button></label><label>Due time (optional)<input type="time" v-model="due"></label></div>
      <div class="tabs" aria-label="Selected dates"><button v-for="d in dates" :key="d" type="button" :aria-label="`Remove ${d}`" @click="removeDate(d)">{{d}} ×</button></div><p>{{dates.length}} dates selected. Each date has its own completion and results.</p>
      <details><summary>Recurring schedule</summary><label>Repeat through<input type="date" v-model="repeatUntil" :min="date"></label><div class="tabs"><label v-for="(day,i) in ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']" :key="day"><input v-model="weekdays" type="checkbox" :value="i"> {{day}}</label></div><button type="button" @click="addRecurring">Add recurring dates</button></details>
      <label>Coach instructions (optional)<textarea v-model="notes" maxlength="500" rows="4" placeholder="Explain what you want players to work on."></textarea><small>{{notes.length}}/500</small></label>
      <button class="primary" :disabled="!players.length || !dates.length" @click="step=3">Next: Review & Assign →</button>
    </template>
    <template v-if="step===3">
      <h2>Review Assignment</h2><h3>{{title}}</h3><p>{{teamName}} · {{players.length}} players · {{dates.length}} dates · {{due || 'End of day'}}</p>
      <p>Scheduled dates: {{dates.join(', ')}}</p><p v-if="savedDates.length" role="status">Saved {{savedDates.length}} of {{dates.length}} dates. Retry continues with the remaining dates.</p>
      <p class="recipients">{{roster.filter(p=>players.includes(String(p.id ?? p.user_id))).map(name).join(', ')}}</p>
      <article class="preview"><small>PLAYER PREVIEW</small><h3>{{title}}</h3><p>{{notes || 'Follow the assigned training instructions.'}}</p><p v-for="s in template?.sections || []" :key="s.id">{{s.name}} · {{s.exercises?.length || 0}} exercises</p><strong class="preview-action">{{kind==='quick'?'Complete Task':['guided','practice'].includes(kind)?'Start Workout':'Record Session'}}</strong></article>
      <PlayerWorkoutPreview v-if="template || practice" :name="title" :sections="practice ? practiceSnapshot : template.sections" :date="date" />
      <p>Players record results in their session. You can review their progress and reports here.</p>
      <button class="primary" :disabled="busy" @click="publish">{{busy?'Assigning…':`Assign to ${players.length} Players on ${dates.length} Dates`}}</button>
    </template>
  </section>
 </TrainingPlannerModal>
</template>
<style scoped>
.training-category-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:24px 0}.assign-flow .category-card{display:flex;flex-direction:column;align-items:flex-start;gap:15px;min-height:240px;padding:24px;text-align:left;background:var(--app-surface-soft,#111827);color:var(--app-text,#f8fafc);border-top:4px solid var(--training-accent);border-radius:12px}.category-card>span{font-size:12px;font-weight:800;color:var(--training-accent)}.category-card strong{font-size:24px}.category-card small{font-size:13px;line-height:1.6;color:var(--app-text-soft,#b9bec7)}.category-card b{font-size:12px;margin-top:auto}.secondary-heading{font-size:14px;color:var(--app-text-soft,#b9bec7);margin-top:25px}.assign-flow details{border:1px solid #29495f;border-radius:10px;padding:15px;margin:15px 0}.assign-flow summary{cursor:pointer;min-height:44px}@media(max-width:1000px){.training-category-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:520px){.training-category-grid{grid-template-columns:1fr}.assign-flow .category-card{min-height:180px}}

.assign-flow{max-width:1400px;margin:auto;background:#071724;border:1px solid #2b495d;border-radius:14px;padding:24px;color:#f0f6ff}.assign-flow header,.fields,.tabs{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.assign-flow h2{font-size:25px;font-weight:800;margin:26px 0 20px}.assign-flow h3{font-size:19px;font-weight:700}.assign-flow p,.assign-flow small,.assign-flow header span{color:#a9bfd2;font-size:13px;line-height:1.6;margin:12px 0}.assign-flow button{min-height:44px;border:1px solid #2b495d;border-radius:8px;padding:12px;background:#0b2030;color:white}.assign-flow button:disabled{opacity:.5;cursor:not-allowed}.assign-flow .choice{display:flex;align-items:center;gap:16px;width:100%;text-align:left;padding:20px;margin:12px 0}.choice>span:nth-last-child(2){flex:1}.choice small{display:block;margin:6px 0 0}.choice-icon{font-size:30px;color:#46d99b}.assign-flow .selected{border-color:#ff2948;background:#241b2b}.assign-flow .primary,.preview-action{display:block;width:100%;margin-top:24px;background:var(--training-accent);border:1px solid var(--training-accent);color:white;padding:14px;border-radius:8px;font-weight:700;text-align:center}.assign-flow label{display:block;margin:18px 0;color:#dce9f5;font-size:14px}.assign-flow input:not([type=checkbox]),.assign-flow select,.assign-flow textarea{display:block;width:100%;margin-top:8px;padding:12px;border:1px solid #335268;border-radius:8px;background:#0b2030;color:white;color-scheme:dark}.fields>label{flex:1}.assign-flow .player-list{max-height:280px;overflow:auto}.player-list label{display:flex;gap:12px;align-items:center}.preview,.info{background:#0d2233;border:1px solid #2b495d;border-radius:12px;padding:18px}.assign-flow :is(button,input,select,textarea):focus-visible{outline:2px solid #75bbff;outline-offset:3px}.recipients{max-height:100px;overflow:auto}
.assign-flow{background:var(--app-bg,#060b14);border:0;color:var(--app-text,#f8fafc);max-width:1220px;font-family:Inter,Arial,sans-serif;padding:30px}.assign-flow h2{font-size:32px;letter-spacing:-.04em}.assign-flow h3{color:var(--app-text,#f8fafc)}.assign-flow p,.assign-flow small,.assign-flow header span{color:var(--app-text-soft,#b9bec7)}.assign-flow button{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);color:var(--app-text,#f8fafc);border-radius:10px}.assign-flow .primary{background:var(--training-accent);border-color:var(--training-accent);color:white}.assign-flow .training-category-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.assign-flow .category-card{background:var(--app-surface,#0a1020);border:1px solid var(--app-border,#ffffff1f);border-radius:14px;min-height:160px;padding:24px;gap:9px}.assign-flow .category-card:hover{border-color:var(--training-link);background:var(--app-surface-soft,#111827)}.assign-flow .category-card>span{color:var(--training-link);background:var(--training-accent-soft);border-radius:10px;padding:8px}.assign-flow .category-card:nth-child(2)>span{color:var(--training-success);background:var(--training-success-bg)}.assign-flow .category-card:nth-child(3)>span{color:var(--training-warning);background:var(--app-surface-soft,#111827)}.assign-flow .category-card:nth-child(4)>span{color:var(--training-purple);background:var(--app-surface-soft,#111827)}.assign-flow .info,.assign-flow .preview{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f)}.assign-flow .selected{background:var(--training-accent-soft);border-color:var(--training-accent)}.assign-flow label{color:var(--app-text-soft,#b9bec7)}.assign-flow input:not([type=checkbox]),.assign-flow select,.assign-flow textarea{background:var(--app-surface,#0a1020);color:var(--app-text,#f8fafc);border-color:var(--app-border,#ffffff1f);color-scheme:var(--training-color-scheme)}.assign-flow details{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f)}.assign-flow .choice{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f)}.assign-flow .choice-icon{color:var(--training-link)}@media(max-width:760px){.assign-flow{padding:16px}.assign-flow .training-category-grid{grid-template-columns:1fr}.assign-flow .category-card{min-height:140px}.assign-flow h2{font-size:27px}}
</style>
