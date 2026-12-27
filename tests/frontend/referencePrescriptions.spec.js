import {describe,it,expect} from 'vitest'
import {annotateReference,applyMedicine,medicineVolume,ballCatalog} from '../../resources/js/features/training/referencePrescriptions'
import {normalizedWorkout,throwingVolume,drillToExercise} from '../../resources/js/features/training/trainingFramework'
describe('supplied training reference',()=>{
 it('annotates only an existing record and keeps its identity and video',()=>{
  const drill=annotateReference({id:'existing',name:'Rotational Scoop Toss',videoUrl:'https://example.com/original'})
  expect(drill.id).toBe('existing');expect(drill.videoUrl).toBe('https://example.com/original');expect(drill.metadata.tier).toBe(1)
  expect(annotateReference({id:'other',name:'Unmapped'}).id).toBe('other')
 })
 it('preserves the twelve supplied equipment choices',()=>{
  expect(ballCatalog).toHaveLength(12);expect(ballCatalog.find(b=>b.id==='yellow').grams).toBe(150)
 })
 it('calculates per-side medicine ball ranges and stores a readable prescription',()=>{
  const e={exercise_name:'Scoop',metadata:{medicine_ball:{sets:2,reps:5,upper:8,each:true,load:4,unit:'lb',rest_seconds:30}}}
  expect(medicineVolume(e.metadata.medicine_ball)).toEqual({min:20,max:32})
  applyMedicine(e);expect(e.prescription_text).toBe('2 × 5–8 each side · 4 lb');expect(e.reps_max).toBe(8)
  expect(throwingVolume([{section_type:'strength_secondary',exercises:[e]}])).toBe(20)
 })
 it('rejects inverted ranges and invalid effort before saving',()=>{
  expect(()=>applyMedicine({metadata:{medicine_ball:{sets:2,reps:8,upper:5}}})).toThrow('maximum reps')
  expect(()=>applyMedicine({metadata:{medicine_ball:{sets:2,reps:8,intensity:11}}})).toThrow('Effort')
  expect(()=>normalizedWorkout({name:'Test',sections:[{exercises:[{exercise_name:'Drill',sets_min:4,sets_max:2}]}]})).toThrow('Minimum')
 })
 it('preserves existing drill tracking settings',()=>{expect(drillToExercise({id:'db',name:'Weighted throw',trackingType:'radar',sessionType:'weighted_ball'}).metadata).toMatchObject({tracking_type:'radar',session_type:'weighted_ball'})})
 it('removes generated weighted prescriptions when every ball is deselected',()=>{
  const draft={name:'Pitching',sections:[{section_type:'throwing',exercises:[{exercise_name:'Throw',prescription_text:'Coach instructions',metadata:{weight_prescriptions:[{weight:150,unit:'g',sets:1,reps:5}]}}]}]}
  const saved=normalizedWorkout(draft);saved.sections[0].exercises[0].metadata.weight_prescriptions=[]
  const changed=normalizedWorkout(saved).sections[0].exercises[0]
  expect(changed.prescription_text).toBe('Coach instructions');expect(changed.ball_weights).toEqual([])
 })

})
