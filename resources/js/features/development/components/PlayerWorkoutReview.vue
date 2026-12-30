<script setup>
import {ref,onMounted,onBeforeUnmount} from 'vue'
import {useAxiosAuth} from '@/composables/axios-auth'
const props=defineProps({playerId:String,isPlayer:Boolean,canManage:Boolean})
const {axiosGet}=useAxiosAuth()
const summary=ref(null),loading=ref(false),error=ref('')
let active=true
async function load(){loading.value=true;error.value='';try{const {data}=await axiosGet(props.isPlayer?'player/workout-weekly-summary':`coach/players/${props.playerId}/workout-weekly-summary`);if(active)summary.value=data.data}catch(e){if(active)error.value=e.response?.status===404?'No assigned workout history is available for this player.':'Workout progress is unavailable. Check your access and try again.'}finally{if(active)loading.value=false}}
onMounted(load);onBeforeUnmount(()=>{active=false})
</script>
<template><section class="workout-review"><header><h2>Workout review</h2><button @click="load" :disabled="loading">Refresh</button></header><p v-if="loading" role="status">Loading saved workout results…</p><p v-if="error" role="status">{{error}}</p><template v-if="summary"><p>{{summary.week_start}} – {{summary.week_end}}</p><div class="totals"><article><b>{{summary.current.assigned}}</b><span>Assigned</span></article><article><b>{{summary.current.fully_completed}}</b><span>Fully complete</span></article><article><b>{{summary.current.submitted}}</b><span>Submitted</span></article></div><table><thead><tr><th>Recorded results</th><th>This week</th><th>Last week</th></tr></thead><tbody><tr v-for="metric in summary.metrics.filter(m=>m.current!=null || m.previous!=null)" :key="metric.key"><td>{{metric.label}}</td><td>{{metric.current ?? '—'}}</td><td>{{metric.previous ?? '—'}}</td></tr></tbody></table><p>{{summary.note}}</p></template><RouterLink v-if="isPlayer" to="/player-dashboard">Open player home →</RouterLink><RouterLink v-else-if="canManage" to="/workout-library">Open team workout library →</RouterLink></section></template>
<style scoped>
.workout-review{padding:20px;background:#071725;border:1px solid #326477;border-radius:12px}header{display:flex;justify-content:space-between}h2{font-weight:800;font-size:18px}p{color:#9db3c3;font-size:12px;margin:12px 0}.totals{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.totals article{display:grid;padding:15px;border:1px solid #34576b;border-radius:10px}.totals b{font-size:28px;color:#63e1dc}.totals span{font-size:12px}table{width:100%;margin:15px 0;font-size:12px;text-align:left}td,th{padding:8px;border-bottom:1px solid #284354}a,button{color:#63e1dc;font-size:13px}
</style>
