<script setup>
import {computed, onMounted, ref} from 'vue'
import {useAxiosAuth} from '@/composables/axios-auth'
import {useUserStore} from '@/store/user'
import TrainingWorkoutBuilder from './TrainingWorkoutBuilder.vue'
import {newWorkout, categoryOf, clone, coachScoredExercises, coachScoringUrl} from '@/features/training/trainingFramework'
import PlayerWorkoutPreview from '@/components/workouts/PlayerWorkoutPreview.vue'
const props=defineProps({category:String})
const emit=defineEmits(['select','back'])
const {axiosGet,axiosPost,axiosPut}=useAxiosAuth()
const user=useUserStore()
const templates=ref([]), draft=ref(null), selected=ref(null), tab=ref('saved'), search=ref(''), error=ref(''), message=ref(''), loading=ref(false), busy=ref(false)
const filtered=computed(()=>templates.value.filter(t=>categoryOf(t)===props.category && (tab.value==='templates'?t.is_premade:tab.value==='recent'?!!t.last_used_at:!t.is_premade) && `${t.name} ${t.description || ''}`.toLowerCase().includes(search.value.toLowerCase())).sort((a,b)=>tab.value==='recent'?String(b.last_used_at).localeCompare(String(a.last_used_at)):a.name.localeCompare(b.name)))
const editable=t=>!t.is_premade && String(t.created_by)===String(user.userData?.id)
const failure=e=>Object.values(e.response?.data?.errors || {}).flat().join(' ') || e.response?.data?.message || e.message || 'Unable to save this workout.'
async function load(){loading.value=true;error.value='';try{templates.value=(await axiosGet('coach/workout-templates')).data.data || []}catch(e){error.value=failure(e)}finally{loading.value=false}}
onMounted(load)
async function save(data,assign=false){if(busy.value)return;busy.value=true;error.value='';try{const res=data.id?await axiosPut(`coach/workout-templates/${data.id}`,data):await axiosPost('coach/workout-templates',data);const t=res.data.data;templates.value=[...templates.value.filter(x=>x.id!==t.id),t];draft.value=null;selected.value=t;tab.value='saved';message.value='Workout saved to your library.';if(assign)emit('select',t)}catch(e){error.value=failure(e)}finally{busy.value=false}}
function duplicate(t){const copy=clone(t);delete copy.id;delete copy.version;copy.name=`${copy.name} (copy)`;draft.value=copy;selected.value=null}
</script>
<template>
 <section class="training-library">
  <p v-if="error" role="alert">{{error}} <button v-if="!draft" @click="load">Retry</button></p><p v-if="message" role="status">{{message}}</p>
  <TrainingWorkoutBuilder v-if="draft" :key="draft.id || 'new'" :template="draft" :routines="templates" :busy="busy" @save="save" @cancel="draft=null" />
  <template v-else><header><div><small>FMTRX / {{category}}</small><h2>Build or select training</h2></div><button @click="emit('back')">← Categories</button></header><button class="scratch" @click="draft=newWorkout(category)"><strong>＋ Build from Scratch</strong><span>Start with nine optional training sections.</span></button>
   <nav aria-label="Workout library"><button v-for="t in [['saved','Saved Workouts'],['templates','Workout Templates'],['recent','Recently Used']]" :key="t[0]" :class="{selected:tab===t[0]}" @click="tab=t[0]">{{t[1]}}</button></nav><input v-model="search" aria-label="Search saved workouts" placeholder="Find a workout"><p v-if="loading">Loading your saved workouts…</p>
   <div class="library-grid"><article v-for="t in filtered" :key="t.id"><small>{{t.is_premade?'Template':'Saved workout'}}</small><h3>{{t.name}}</h3><p>{{t.description}}</p><p>{{t.sections?.length || 0}} sections · {{t.estimated_duration_minutes || '—'}} min</p><div class="actions"><button @click="selected=selected?.id===t.id?null:t">Player Preview</button><button v-if="editable(t)" @click="draft=clone(t)">Edit</button><button @click="duplicate(t)">Duplicate</button><a v-for="e in coachScoredExercises(t)" :key="e.id" :href="coachScoringUrl(t,e)" target="_blank" rel="noopener noreferrer" class="training-video">Start Scripted Bullpen ↗</a><button class="primary" :disabled="coachScoredExercises(t).length>0" @click="emit('select',t)">Assign Workout</button></div></article></div><p v-if="!loading && !filtered.length">No workouts in this view. Choose another tab or build from scratch.</p><PlayerWorkoutPreview v-if="selected" :name="selected.name" :sections="selected.sections" :minutes="selected.estimated_duration_minutes" />
  </template>
 </section>
</template>
<style scoped>
.training-library{color:#f1f5fc}.training-library header,.actions{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.training-library h2{font-size:28px;font-weight:800}.training-library h3{font-size:20px;font-weight:750}.training-library small{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#a8bbd5}.training-library button{padding:12px 16px;border:1px solid #3d526c;border-radius:9px;background:#172a43;color:#fff;min-height:44px;font-size:13px}.training-library .scratch{width:100%;display:flex;flex-direction:column;align-items:center;gap:7px;margin:20px 0;background:#f5f7fc;color:#15253d;border:2px dashed #9aacc5;padding:28px}.scratch strong{font-size:20px}.scratch span{font-size:13px}.training-library nav{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:15px}.training-library .selected,.training-library .primary{background:#df2441;border-color:#df2441}.training-library>input{width:100%;padding:12px;border-radius:8px;color:#10213a;margin-bottom:16px}.library-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}.library-grid article{border:1px solid #3d526c;border-radius:12px;padding:20px;background:#10213a}.library-grid p{font-size:13px;color:#b7c8de;margin:12px 0}.training-library [role=alert]{color:#ffb2c2;padding:12px}.training-library [role=status]{color:#98edc7;margin:10px 0}.training-library :is(button,input):focus-visible{outline:3px solid #80caff;outline-offset:3px}
.training-library{color:#11243e;background:#f1f4f8;padding:16px;border-radius:16px;font-family:Inter,Arial,sans-serif}.training-library h2{font-size:32px;letter-spacing:-.04em}.training-library small{color:#566881}.training-library button{background:white;border-color:#d7e0ec;color:#11243e;border-radius:10px}.training-library .scratch{background:white;border-color:#b7c9de;border-radius:14px}.training-library .selected{background:#173b69;border-color:#173b69;color:white}.training-library .primary{background:#df3029;border-color:#df3029;color:white}.library-grid article{background:white;border-color:#e2e8f0;border-radius:14px}.library-grid p{color:#566881}.training-library [role=alert]{color:#ae2124}.training-library [role=status]{color:#008160}
</style>
