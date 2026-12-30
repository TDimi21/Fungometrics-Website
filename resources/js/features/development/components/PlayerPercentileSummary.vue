<script setup>
import {computed} from 'vue'
const props=defineProps({groups:{type:Array,default:()=>[]}})
defineEmits(['review'])
const rows=computed(()=>props.groups.flatMap(group=>group.metrics).filter(row=>row.value!==null || row.available).slice(0,8))
</script>
<template><section class="summary-card"><header><h2>Percentile rankings</h2><button @click="$emit('review')" type="button">View all →</button></header><p>Compared with the benchmark population.</p><div v-for="row in rows" :key="row.key" class="metric"><div><span>{{row.label}}</span><b>{{row.percentile==null?'Needs Data':'P'+Math.round(row.percentile)}}</b></div><div class="track"><i :style="{width: (row.percentile==null?0:Math.max(0,Math.min(100,row.percentile)))+'%'}" /></div><small>{{row.display_value || 'Needs Data'}}</small></div><p v-if="!rows.length">Add measurements to establish percentile rankings.</p></section></template>
<style scoped>
.summary-card{background:#071725;border:1px solid #326477;border-radius:12px;padding:16px;min-width:0;color:#edf5fa}header,.metric>div:first-child{display:flex;justify-content:space-between;gap:10px}h2{font-size:14px;text-transform:uppercase;font-weight:800}button{color:#67e4e2;font-size:11px;white-space:nowrap}p,small{color:#95aebd;font-size:11px}.metric{margin-top:12px;font-size:12px}.metric b{color:#70e4df}.track{height:7px;background:#203847;border-radius:5px;margin:5px 0;overflow:hidden}.track i{display:block;height:100%;background:linear-gradient(90deg,#20baba,#66eddf);border-radius:5px}
</style>
