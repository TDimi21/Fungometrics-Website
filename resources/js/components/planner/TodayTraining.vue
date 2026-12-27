<script setup>
import '@/components/training/training-theme.css'
import {useRouter} from 'vue-router'
import {ref, computed, watch, onMounted, onBeforeUnmount} from 'vue'
import {storeToRefs} from 'pinia'
import {useTeamStore} from '@/store/team'
import {useAxiosAuth} from '@/composables/axios-auth'
import {assignmentStatus, assignmentSummary, groupAssignments, assignmentPlayersByStatus} from '@/features/planner/lib/assignmentFlow'
import {localDateKey} from '@/features/planner/lib/calendar'
import {planFromApi} from '@/features/planner/dailyPlanner'
import {TRAINING_CATEGORIES} from '@/features/training/trainingFramework'
import AssignSomething from './AssignSomething.vue'
import TrainingDialog from '@/components/training/TrainingDialog.vue'
const router = useRouter()
const props = defineProps({date: String, openAssignment: Boolean, columnLayout: Boolean})
const emit = defineEmits(['date','calendar','library','advanced','review','edit','assigned'])
const store = useTeamStore(), {team, teams, active_team_id, default_team_id} = storeToRefs(store), {axiosGet} = useAxiosAuth()
const teamId = computed(()=>team.value?.id_team ?? team.value?.id)
const assignmentCategory=ref('')
function startTraining(category=''){assignmentCategory.value=category;assigning.value=true}
const rows = ref([]), roster = ref([]), plans = ref([]), loading = ref(false), error = ref(''), assigning = ref(false), selected = ref(null), results = ref(props.columnLayout)
const statusFilter = ref(null)
const statusPlayers = computed(()=>assignmentPlayersByStatus(rows.value,statusFilter.value))
const counts = computed(()=>assignmentSummary(rows.value)), assignments = computed(()=>groupAssignments(rows.value))
const shown = computed(()=>selected.value ? rows.value.filter(r=>r.id===selected.value) : rows.value)
const labels = {assigned:'Assigned',completed:'Fully completed',submitted_incomplete:'Submitted with unfinished drills',in_progress:'In Progress',not_started:'Not Started'}
const name = id => {const p=roster.value.find(p=>String(p.id ?? p.user_id)===String(id));return p?.name?.full || [p?.first_name,p?.last_name].filter(Boolean).join(' ') || 'Player'}
let generation=0
async function load() {
 const g=++generation; rows.value=[];roster.value=[];plans.value=[];error.value='';selected.value=null;statusFilter.value=null
 if(!teamId.value){loading.value=false;return}
 loading.value=true
 try {
  const [day,people,saved]=await Promise.all([axiosGet(`coach/planner/day?team_id=${teamId.value}&date=${props.date}`),axiosGet(`coach/teams/${teamId.value}`),axiosGet(`coach/daily-plans?team_id=${teamId.value}`)])
  if(g!==generation)return
  rows.value=day.data.data || [];roster.value=people.data.data || [];plans.value=(saved.data.data || []).map(planFromApi)
 }catch {if(g===generation)error.value='Could not load today’s assignments. Please retry.'}
 finally{if(g===generation)loading.value=false}
}
function review(row) {const plan=plans.value.find(p=>p.id===row.id);if(plan)emit('review',plan,row.assignment.user_id);else error.value='This assignment is unavailable. Refresh to retry.'}
function selectTeam(e) {const t=teams.value.find(t=>String(t.id_team ?? t.id)===e.target.value);if(t)store.setTeam(t)}
function assigned(){assigning.value=false;load();emit('assigned')}
watch([teamId,()=>props.date],()=>{assigning.value=false;load()},{immediate:true})
watch(()=>props.openAssignment,value=>{if(value)assigning.value=true},{immediate:true})
onMounted(()=>store.initializePreferences())
onBeforeUnmount(()=>generation++)
</script>
<template>
 <AssignSomething v-if="assigning && teamId" :key="teamId" :team-id="teamId" :team-name="team?.name" :initial-category="assignmentCategory" :date="date" @close="assigning=false" @assigned="assigned" @advanced="assigning=false;emit('advanced')" />
 <TrainingDialog v-if="statusFilter" :title="`${labels[statusFilter]} players`" @close="statusFilter=null">
  <p class="status-context">{{team?.name}} · {{date}}</p>
  <p class="status-context">{{statusPlayers.length}} {{statusPlayers.length===1?'player':'players'}} · {{counts[statusFilter]}} {{counts[statusFilter]===1?'assignment':'assignments'}}</p>
  <ul v-if="statusPlayers.length" class="status-player-list">
    <li v-for="player in statusPlayers" :key="player.playerId" class="status-player">
      <h3>{{name(player.playerId)}}</h3>
      <ul class="status-assignment-list"><li v-for="(row,index) in player.assignments" :key="row.id+'-'+index">
        <span>{{row.name || 'Training assignment'}}</span><span :class="['badge',assignmentStatus(row)]">{{labels[assignmentStatus(row)]}}</span>
      </li></ul>
    </li>
  </ul>
  <p v-else class="status-empty">No players in this category for the selected date.</p>
  <template #footer><button type="button" @click="statusFilter=null">Close</button></template>
 </TrainingDialog>
 <section class="today-training" :class="{'column-layout':columnLayout}">
  <header class="planner-mast"><div><small>FMTRX / DAILY PLANNER</small><h1>Today’s Training</h1><label class="date-label"><input type="date" :value="date" aria-label="Training date" @change="$event.target.value && emit('date',$event.target.value)"><button v-if="date!==localDateKey()" @click="emit('date',localDateKey())">Today</button></label></div><label class="team-picker">Viewing team<select :value="teamId || ''" @change="selectTeam"><option v-if="!teams.length" value="">Select a team</option><option v-for="t in teams" :key="t.id_team ?? t.id" :value="t.id_team ?? t.id">{{t.name}}{{String(t.id_team ?? t.id)===String(default_team_id)?' ★':''}}</option></select><button v-if="active_team_id && String(active_team_id)!==String(default_team_id)" @click="store.setDefaultTeam()">Set as Default</button></label></header>
  <div class="planner-actionbar"><p>Build purposeful training. Track every player’s progress.</p><nav class="training-toolbar" aria-label="Planner quick actions"><button class="assign-button" :disabled="!teamId" @click="startTraining()">＋ Assign Training</button><button @click="emit('calendar')">▣ View Calendar</button><button @click="emit('library')">▤ Workout Library</button><button @click="results=true;selected=null">▥ Player Progress</button><button :disabled="!teamId" @click="router.push({name:'coach.readiness'})">♡ Player Readiness</button></nav></div>
  <p v-if="store.preferenceError" role="alert">{{store.preferenceError}}</p><p v-if="error" role="alert">{{error}} <button @click="load">Retry</button></p><p v-if="loading" role="status">Loading assignments and results…</p>
  <div class="summary" aria-label="Player assignment progress"><button v-for="key in ['assigned','completed','in_progress','not_started']" :key="key" type="button" class="summary-card" :class="key" :disabled="loading || !!error || !teamId" aria-haspopup="dialog" :aria-label="`${labels[key]}: ${counts[key]} assignments. View players`" @click="statusFilter=key"><strong>{{loading || error?'—':counts[key]}}</strong><span>{{labels[key]}}</span><small>View players →</small></button></div>
  <small>Player assignments for {{date}} · each player’s assignment is counted once.</small>
  <div class="training-content" :class="{'training-columns':columnLayout}">
  <section class="training-column" aria-label="Today’s Assignments">
  <div class="section-heading"><h2>Today’s Assignments</h2><button :disabled="loading" @click="load">Refresh</button><button @click="emit('calendar')">View Calendar →</button></div>
  <div class="assignments"><button v-for="a in assignments" :key="a.id" class="assignment-row" @click="selected=a.id;results=true"><span class="assignment-icon" :class="{done:a.completed===a.assigned}">{{a.completed===a.assigned?'✓':'▥'}}</span><span class="assignment-name"><strong>{{a.name || 'Training assignment'}}</strong><small>{{a.assigned}} players · {{a.rows[0]?.settings?.due_time || 'Due today'}}</small></span><progress :value="a.completed" :max="a.assigned" :aria-label="`${a.completed} of ${a.assigned} complete`"></progress><span>{{a.completed}} / {{a.assigned}}</span><span>›</span></button><p v-if="!loading && !error && !assignments.length" class="empty">{{teamId?'No assignments for this date. Assign a task, workout or scored session to get started.':'Select a team to see its training.'}}</p></div>
  <details v-if="plans.some(p=>p.status==='draft' && p.date===date)" class="drafts"><summary>Saved drafts</summary><button v-for="p in plans.filter(p=>p.status==='draft' && p.date===date)" :key="p.id" @click="emit('edit',p)">{{p.name || 'Untitled draft'}} →</button></details>
  </section>
  <section class="training-column" aria-label="Player Results">
  <div class="section-heading"><h2>Player Results</h2><button @click="results=!results;selected=null">{{results?'Hide results':'View player progress'}} →</button></div><p class="hint">See what players have recorded, open their reports, and review their feedback.</p>
  <section v-if="results" class="results"><div class="section-heading"><h3>{{selected?assignments.find(a=>a.id===selected)?.name:'All assignments'}}</h3><button v-if="selected" @click="selected=null">Show all</button><button :disabled="loading" @click="load">Refresh</button></div><div class="table-scroll"><table><thead><tr><th>Player</th><th>Assignment</th><th>Status</th><th>Recorded</th><th>Review</th></tr></thead><tbody><tr v-for="row in shown" :key="row.id+row.assignment.user_id"><td>{{name(row.assignment.user_id)}}</td><td>{{row.name}}</td><td><span :class="['badge',assignmentStatus(row)]">{{labels[assignmentStatus(row)]}}</span></td><td>{{row.session_links?.length || 0}} sessions · {{Object.values(row.actual_results || {}).filter(a=>a.done).length}} tasks</td><td><button @click="review(row)">View results →</button></td></tr></tbody></table></div><p v-if="!shown.length">No player results for this date yet.</p></section>
  </section>
  <section class="training-column" aria-label="Training Library">
  <h2 class="quick-title">Training Library</h2><p class="hint">Build a routine from your existing exercises, or select saved training for your team.</p><nav class="training-lanes" aria-label="Training categories"><button v-for="c in TRAINING_CATEGORIES" :key="c.id" :disabled="!teamId" @click="startTraining(c.id)"><small>{{c.icon}} / FMTRX</small><strong>{{c.name}}</strong><span>{{c.description}}</span><b>Open builder →</b></button></nav>
  </section>
  </div>

 </section>
</template>
<style scoped>
.today-training{container-type:inline-size;min-width:0;max-width:1100px;margin:auto;padding:28px;background:linear-gradient(130deg,#071a28,#04111d);border:1px solid #2d4c61;border-radius:14px;color:#f4f8ff}.today-training header{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap}.today-training h1{font-size:29px;font-weight:800;margin:6px 0}.today-training h2{font-size:17px;font-weight:750}.today-training small,.hint{font-size:12px;color:var(--app-text-soft,#b9bec7)}.today-training button{min-height:44px;background:#0a2030;border:1px solid #29495f;border-radius:7px;padding:10px 14px;color:#e6f0fb}.today-training button:disabled{opacity:.5}.today-training :is(button,select,input):focus-visible{outline:2px solid #81c9ff;outline-offset:3px}.today-training select,.today-training input{background:#0a2030;border:1px solid #29495f;color:#e6f0fb;border-radius:7px;padding:10px;color-scheme:dark;min-height:44px}.team-picker{font-size:11px;color:var(--app-text-soft,#b9bec7);min-width:220px}.team-picker select{display:block;width:100%;font-size:14px;margin-top:5px}.team-picker button{font-size:11px;padding:4px;background:none;border:0}.date-label{display:flex;gap:8px}.today-training .assign-button{width:100%;background:var(--training-accent);border-color:var(--training-accent);font-size:17px;font-weight:750;margin:22px 0;padding:16px}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:8px}.summary .summary-card{background:#0c2434;border-radius:9px;text-align:center;padding:18px 8px}.summary strong{display:block;font-size:28px;font-weight:800}.summary span{font-size:12px;display:block;margin-top:5px}.completed strong,.done{color:#20db83}.in_progress strong{color:#f5cd46}.not_started strong{color:#ff4252}.section-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:26px 0 12px;flex-wrap:wrap}.section-heading button{border:0;background:none;font-size:12px}.assignments{border:1px solid #29495f;border-radius:10px;overflow:hidden}.today-training .assignment-row{display:flex;align-items:center;gap:16px;text-align:left;border:0;border-bottom:1px solid #29495f;border-radius:0;background:#0a1d2c;width:100%;padding:20px}.assignment-icon{font-size:25px;color:#a1b2ff}.assignment-name{flex:1;min-width:0;overflow-wrap:anywhere}.assignment-name strong{font-size:15px;display:block}.assignment-name small{display:block;margin-top:5px}.assignment-row progress{width:100px;height:7px;accent-color:#20db83}.assignment-row>span:not(.assignment-name){font-size:13px;white-space:nowrap}.assignment-row .assignment-icon{font-size:25px}.empty{padding:25px;font-size:14px;color:var(--app-text-soft,#b9bec7)}.quick-title{margin:24px 0 12px}.quick-actions{display:flex;gap:12px;flex-wrap:wrap}.quick-actions button{flex:1;white-space:nowrap}.results{border:1px solid #29495f;border-radius:12px;padding:16px}.table-scroll{overflow:auto}table{width:100%;font-size:13px;text-align:left}th,td{padding:12px 8px;border-bottom:1px solid #29495f}th{color:var(--app-text-soft,#b9bec7);font-size:11px}.badge{white-space:nowrap;font-size:11px;border-radius:20px;padding:5px 8px;background:#1c2b3c}.badge.completed{color:#20db83}.badge.in_progress{color:#f5cd46}.badge.not_started{color:#ff6574}.drafts{margin:16px 0;color:var(--app-text-soft,#b9bec7);font-size:13px}.drafts button{display:block;margin-top:10px}@media(max-width:600px){.today-training{padding:16px}.team-picker{width:100%}.summary{gap:6px}.summary strong{font-size:23px}.summary span{font-size:10px}.today-training .assignment-row{gap:10px;padding:14px}.assignment-row progress{width:45px}.assignment-name strong{font-size:13px}.quick-actions button{font-size:12px}}
@container(max-width:600px){.assignment-row progress{width:40px}.today-training .assignment-row{gap:8px;padding:12px}.assignment-name strong{font-size:13px}.summary{gap:6px}.summary strong{font-size:23px}.summary span{font-size:10px}.quick-actions button{font-size:12px}}
.today-training{max-width:1400px;padding:32px;background:#0b1930;border-color:#293d58;border-radius:18px}.today-training h1{font-size:34px;letter-spacing:-.8px}.today-training h2{font-size:21px}.summary{gap:16px;margin:6px 0 14px}.summary .summary-card{background:var(--app-surface-soft,#111827);color:var(--app-text,#f8fafc);text-align:left;border-radius:12px;padding:22px;border-top:3px solid #91a4bf}.summary .summary-card.completed{border-color:var(--training-success)}.summary .summary-card.in_progress{border-color:#b88015}.summary .summary-card.not_started{border-color:var(--training-danger)}.summary strong{font-size:34px}.summary .completed strong{color:var(--training-success)}.summary .in_progress strong{color:var(--training-warning)}.summary .not_started strong{color:var(--training-danger)}.training-lanes{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-top:18px}.training-lanes button{display:flex;flex-direction:column;gap:14px;text-align:left;padding:22px;background:var(--app-surface-soft,#111827);color:var(--app-text,#f8fafc);border-radius:12px;border-top:3px solid var(--training-accent)}.training-lanes strong{font-size:21px}.training-lanes small{color:var(--training-accent);font-size:10px;letter-spacing:1px}.training-lanes span{font-size:13px;line-height:1.6;color:var(--app-text-soft,#b9bec7)}.training-lanes b{margin-top:auto;font-size:12px}.today-training .assign-button{width:auto;min-width:220px;padding:14px 24px}@media(max-width:950px){.training-lanes{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:600px){.today-training{padding:16px}.today-training h1{font-size:28px}.summary{grid-template-columns:repeat(2,minmax(0,1fr))}.summary .summary-card{padding:16px}.summary span{font-size:12px}.training-lanes{grid-template-columns:1fr}.today-training .assign-button{width:100%}}
.today-training{background:var(--app-bg,#060b14);border:0;color:var(--app-text,#f8fafc);max-width:1220px;font-family:Inter,Arial,sans-serif}.planner-mast{padding:32px;border-radius:18px;background:linear-gradient(115deg,#141830,#1a1f45);color:white}.planner-mast h1{font-size:clamp(30px,4vw,44px);letter-spacing:-.04em;margin:9px 0 16px}.planner-mast small{color:#aacbeb;letter-spacing:1.4px;font-weight:700;font-size:11px}.today-training button{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);color:var(--app-text,#f8fafc);border-radius:10px}.today-training select,.today-training input{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);color:var(--app-text,#f8fafc);color-scheme:var(--training-color-scheme)}.today-training .planner-mast button{background:#102749;border-color:#6b85a4;color:white}.planner-actionbar{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:20px 0}.planner-actionbar p{font-size:14px;color:var(--app-text-soft,#b9bec7)}.today-training .assign-button{background:var(--training-accent);border-color:var(--training-accent);color:white;margin:0;font-size:16px}.summary .summary-card{background:var(--app-surface,#0a1020);border:1px solid var(--app-border,#ffffff1f);padding:20px}.summary strong{font-size:31px;color:var(--training-link)}.today-training small,.hint{color:var(--app-text-soft,#b9bec7)}.planner-mast .team-picker{color:#c9d6e7}.assignments,.results{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);border-radius:14px}.today-training .assignment-row{background:var(--app-surface,#0a1020);border-color:var(--app-border,#ffffff1f);padding:22px;color:var(--app-text,#f8fafc)}.today-training .assignment-row:hover{background:var(--app-surface-soft,#111827)}.assignment-name strong{font-size:16px}.assignment-icon{background:var(--training-accent-soft);color:var(--training-link);border-radius:12px;padding:12px}.empty,.drafts{color:var(--app-text-soft,#b9bec7)}.today-training h2{font-size:23px;letter-spacing:-.035em}.training-lanes button{background:var(--app-surface,#0a1020);border:1px solid var(--app-border,#ffffff1f);border-radius:14px}.training-lanes button:hover{border-color:var(--training-link);background:var(--app-surface-soft,#111827)}.training-lanes strong{font-size:21px}.training-lanes small{color:var(--training-link)}.quick-actions button{background:var(--app-surface,#0a1020)}.badge{background:var(--app-surface-soft,#111827);color:var(--app-text-soft,#b9bec7)}.badge.completed{color:var(--training-success)}.badge.in_progress{color:var(--training-warning)}.badge.not_started{color:var(--training-danger)}th,td{border-color:var(--app-border,#ffffff1f)}th{color:var(--app-text-soft,#b9bec7)}@media(max-width:760px){.planner-mast{padding:20px}.today-training{padding:14px}.planner-actionbar{gap:12px}.planner-actionbar .assign-button{width:100%}.today-training .assignment-row{padding:15px 10px}.assignment-row progress{display:none}}
.today-training .planner-mast small{color:#aacbeb}

.column-layout .training-columns{display:grid;grid-template-columns:minmax(0,1fr);gap:20px;margin-top:24px;align-items:start}
.column-layout .training-column{min-width:0;padding:18px;border:1px solid var(--app-border,#ffffff1f);border-radius:14px;background:var(--app-surface,#0a1020)}
.column-layout .training-column>.section-heading,.column-layout .training-column>.quick-title{margin-top:0}
.column-layout .training-column h2{font-size:21px}
.column-layout .training-lanes{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.column-layout .training-lanes button{padding:14px;gap:8px}
.column-layout .training-lanes strong{font-size:17px}
.column-layout .results{padding:8px;border:0}
.column-layout .assignment-row{padding:14px;gap:8px;flex-wrap:wrap}
.column-layout .assignment-row progress{width:60px}
.column-layout .assignment-icon{padding:8px}
.column-layout .assignment-name strong{font-size:14px}
@container(min-width:760px){.column-layout .training-columns{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container(max-width:400px){.column-layout .training-lanes{grid-template-columns:minmax(0,1fr)}}

.planner-actionbar>p{flex-basis:100%}
.training-toolbar{display:flex;flex-wrap:nowrap;gap:8px;width:100%;min-width:0;overflow-x:auto;padding:2px 2px 8px}
.today-training .training-toolbar button{flex:1 0 auto;min-width:0;width:auto;margin:0;padding:10px 12px;font-size:13px;white-space:nowrap;min-height:44px}

.today-training .summary .summary-card{cursor:pointer;min-width:0;white-space:normal;text-align:left;background:var(--app-surface,#0a1020);border:1px solid var(--app-border,#ffffff1f);border-radius:12px}
.today-training .summary .summary-card:hover:not(:disabled){border-color:var(--training-link);background:var(--app-surface-soft,#111827)}
.summary-card small{display:block;margin-top:12px;font-size:11px}
.status-context,.status-empty{color:var(--app-text-soft,#b9bec7);margin-bottom:12px}
.status-player-list,.status-assignment-list{list-style:none;padding:0;margin:0}
.status-player{padding:16px 0;border-bottom:1px solid var(--app-border,#ffffff1f)}
.status-player h3{font-size:17px;font-weight:700;margin-bottom:10px;color:var(--app-text,#f8fafc)}
.status-assignment-list li{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:8px 0;color:var(--app-text,#f8fafc)}
.status-assignment-list li>span:first-child{overflow-wrap:anywhere;min-width:0;flex:1}
</style>
