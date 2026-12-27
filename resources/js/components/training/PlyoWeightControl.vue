<script setup>
import {computed,ref} from 'vue'
import TrainingDialog from './TrainingDialog.vue'
import {ballCatalog} from '@/features/training/referencePrescriptions'
import {createWeightPrescription,adjustWeightReps} from '@/features/training/weightReps'
const props=defineProps({exercise:{type:Object,required:true},disabled:Boolean})
const emit=defineEmits(['change'])
const choosing=ref(false)
const rows=computed(()=>props.exercise.metadata?.weight_prescriptions || [])
function update(next){props.exercise.metadata ||= {};props.exercise.metadata.weight_prescriptions=next;emit('change')}
function toggle(ball){if(props.disabled)return;const index=rows.value.findIndex(row=>row.ball_id===ball.id);update(index<0?[...rows.value,createWeightPrescription(ball)]:rows.value.filter((_,i)=>i!==index))}
function reps(index,delta){if(props.disabled)return;update(rows.value.map((row,i)=>i===index?adjustWeightReps(row,delta):row))}
function remove(index){if(!props.disabled)update(rows.value.filter((_,i)=>i!==index))}
</script>
<template>
 <div class="plyo-weight-control">
  <button type="button" class="training-weight-select" :disabled="disabled" :aria-label="`Select ball weights for ${exercise.exercise_name}`" @click="choosing=true">{{rows.length?'Change weights':'Select weight'}}</button>
  <div v-for="(row,index) in rows" :key="row.ball_id || index" class="plyo-selected-weight">
   <div class="plyo-weight-heading"><span v-if="row.color" class="ball-orb" :style="{'--ball':row.color}" aria-hidden="true"/><strong>{{row.weight}} {{row.unit}}<small v-if="row.label">{{row.label}}</small></strong><button type="button" :disabled="disabled" :aria-label="`Remove ${row.weight} ${row.unit} from ${exercise.exercise_name}`" @click="remove(index)">✕</button></div>
   <small v-if="Number(row.sets)>1">{{row.sets}} sets · reps per set</small>
   <div class="training-rep-control" role="group" :aria-label="`Reps for ${exercise.exercise_name}, ${row.weight} ${row.unit}`">
    <button type="button" :disabled="disabled || Number(row.reps)<=1" :aria-label="`Decrease ${row.weight} ${row.unit} reps for ${exercise.exercise_name}`" @click="reps(index,-1)">−</button>
    <span aria-live="polite">{{row.reps}} reps</span>
    <button type="button" :disabled="disabled || Number(row.reps)>=999" :aria-label="`Increase ${row.weight} ${row.unit} reps for ${exercise.exercise_name}`" @click="reps(index,1)">+</button>
   </div>
  </div>
  <TrainingDialog v-if="choosing" :title="`Ball weights · ${exercise.exercise_name}`" wide @close="choosing=false">
   <p>Select one or more weights for this drill. Adjust each weight’s reps below it in the workout.</p>
   <div class="ball-grid"><button v-for="ball in ballCatalog" :key="ball.id" type="button" class="ball-tile" :disabled="disabled" :aria-pressed="rows.some(row=>row.ball_id===ball.id)" @click="toggle(ball)"><span class="ball-orb" :style="{'--ball':ball.hex}" aria-hidden="true"/><span><strong>{{ball.grams}} g</strong><small>{{ball.color}} · {{ball.ounces}} oz</small></span></button></div>
   <template #footer><span>{{rows.length}} weights selected</span><button type="button" class="training-primary" @click="choosing=false">Done</button></template>
  </TrainingDialog>
 </div>
</template>
