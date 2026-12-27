<script setup>
import {computed,ref} from 'vue'
import {ballCatalog,ballKits} from '@/features/training/referencePrescriptions'
const props=defineProps({exercise:Object})
const kit=ref('All')
const rows=computed(()=>props.exercise.metadata.weight_prescriptions ||= [])
const available=computed(()=>ballCatalog.filter(b=>!ballKits[kit.value] || ballKits[kit.value].includes(b.grams)))
const volume=computed(()=>rows.value.reduce((n,r)=>n+Number(r.sets||0)*Number(r.reps||0),0))
function toggle(ball){const i=rows.value.findIndex(r=>r.ball_id===ball.id);if(i>=0){rows.value.splice(i,1);return}rows.value.push({ball_id:ball.id,label:ball.color,color:ball.hex,weight:ball.id==='baseball'?5:ball.grams,unit:ball.id==='baseball'?'oz':'g',sets:1,reps:5,target_mph:null})}
</script>
<template>
 <div class="ball-prescription">
  <h3>Balls & reps</h3><p>Select the balls for this drill. Set the volume for each weight.</p>
  <nav class="training-tabs" aria-label="Ball kits"><button v-for="(_,name) in ballKits" :key="name" :aria-pressed="kit===name" @click="kit=name">{{name}}</button></nav>
  <div class="ball-grid"><button v-for="b in available" :key="b.id" class="ball-tile" :aria-pressed="rows.some(r=>r.ball_id===b.id)" @click="toggle(b)"><span class="ball-orb" :style="{'--ball':b.hex}" /><span><strong>{{b.grams}} g</strong><small>{{b.color}} · {{b.ounces}} oz</small><small>{{b.category}}</small></span></button></div>
  <article v-for="(r,i) in rows" :key="i" class="ball-dose"><header><strong>{{r.label || 'Custom weight'}} · {{r.weight}} {{r.unit}}</strong><button @click="rows.splice(i,1)" aria-label="Remove ball weight">✕</button></header><div class="training-fields"><label>Weight<input v-model.number="r.weight" type="number" min="0.1" step="any"></label><label>Unit<select v-model="r.unit"><option>g</option><option>oz</option><option>lb</option><option>kg</option></select></label><label>Sets<input v-model.number="r.sets" type="number" min="1" max="999"></label><label>Reps<input v-model.number="r.reps" type="number" min="1" max="999"></label><label>Target speed (mph)<input v-model.number="r.target_mph" type="number" min="0" step="any"></label></div><div class="training-tabs"><button v-for="n in [3,5,8,10]" :key="n" @click="r.reps=n">{{n}} reps</button></div></article>
  <button class="training-link" @click="rows.push({weight:5,unit:'oz',sets:1,reps:5})">＋ Custom weight</button><p class="training-volume">{{volume}} planned throws · {{rows.length}} ball weights</p>
 </div>
</template>
