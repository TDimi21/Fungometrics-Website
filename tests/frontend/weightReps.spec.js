import {it,expect} from 'vitest'
import {createWeightPrescription,adjustWeightReps} from '../../resources/js/features/training/weightReps'
import {ballCatalog} from '../../resources/js/features/training/referencePrescriptions'
import {normalizedWorkout,throwingVolume} from '../../resources/js/features/training/trainingFramework'
it('saves separate weights and rep counts and retains them on reopen',()=>{
 const blue=createWeightPrescription(ballCatalog.find(b=>b.id==='blue'))
 const black=createWeightPrescription(ballCatalog.find(b=>b.id==='black'))
 const exercise={exercise_id:'plyo',exercise_name:'Reverse Throws',prescription_text:'Coach instructions',metadata:{weight_prescriptions:[adjustWeightReps(blue,1),black]}}
 const workout={name:'Plyo day',sections:[{name:'PlyoCare Work',section_type:'throwing',exercises:[exercise]}]}
 expect(throwingVolume(workout.sections)).toBe(11)
 const saved=normalizedWorkout(workout)
 expect(saved.sections[0].exercises[0].ball_weights).toEqual(['450 g','2000 g'])
 expect(saved.sections[0].exercises[0].metadata.weight_prescriptions.map(r=>r.reps)).toEqual([6,5])
 expect(normalizedWorkout(saved)).toEqual(saved)
 saved.sections[0].exercises[0].metadata.weight_prescriptions.splice(0,1)
 expect(throwingVolume(saved.sections)).toBe(5)
 const removed=normalizedWorkout(saved).sections[0].exercises[0]
 expect(removed.ball_weights).toEqual(['2000 g'])
 expect(removed.prescription_text).not.toContain('450 g')
})
it('rep buttons respect bounds without changing sets, weight or targets',()=>{
 const row={weight:450,unit:'g',sets:3,reps:1,target_mph:50}
 expect(adjustWeightReps(row,-1)).toEqual(row)
 expect(adjustWeightReps(row,1)).toEqual({...row,reps:2})
 expect(adjustWeightReps({...row,reps:999},1).reps).toBe(999)
 expect(row.reps).toBe(1)
})
