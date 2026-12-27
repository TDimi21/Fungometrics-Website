import {it,expect} from 'vitest'
import {inlineReps,setInlineReps} from '../../resources/js/features/training/inlineReps'
import {normalizedWorkout} from '../../resources/js/features/training/trainingFramework'
it('saves changed reps with sets and side instructions intact',()=>{
 const original={exercise_id:'existing',exercise_name:'Hip movement',prescription_text:'2 × 5 each direction for each movement',metadata:{video_url:'https://example.com/video'}}
 const changed=setInlineReps(original,6)
 expect(changed).toMatchObject({sets_min:2,reps_min:6,reps_max:6,prescription_text:'2 × 6 reps each direction for each movement',exercise_id:'existing',metadata:original.metadata})
 const saved=normalizedWorkout({name:'Workout',sections:[{name:'Movement',section_type:'movement_prep',exercises:[changed]}]})
 expect(saved.sections[0].exercises[0].reps_min).toBe(6)
 expect(setInlineReps(changed,5).prescription_text).toBe('2 × 5 reps each direction for each movement')
 expect(original.prescription_text).toBe('2 × 5 each direction for each movement')
})
it('keeps timed and distance prescriptions separate from reps',()=>{
 const movement={prescription_text:'2 × 10 yd',distance_yards:10}
 expect(inlineReps(movement)).toBe(1)
 const changed=setInlineReps(movement,3)
 expect(changed).toMatchObject({sets_min:2,reps_min:3,distance_yards:10,prescription_text:'2 × 3 reps · 10 yd'})
 expect(setInlineReps(changed,4).prescription_text).toBe('2 × 4 reps · 10 yd')
 expect(setInlineReps({prescription_text:'30 sec',duration_seconds:30},2).duration_seconds).toBe(30)
 expect(setInlineReps({prescription_text:'15 sec each',duration_seconds:15},16,true)).toMatchObject({reps_min:16,duration_seconds:null,prescription_text:'16 reps each'})
})
it('handles arm-prep side counts and enforces a minimum of one rep',()=>{
 expect(inlineReps({prescription_text:'3/3'})).toBe(3)
 expect(setInlineReps({prescription_text:'3/3'},4).prescription_text).toBe('4 reps each side')
 expect(inlineReps({prescription_text:'Coach sets'})).toBe(1)
 expect(setInlineReps({prescription_text:'5 controlled reps'},0).prescription_text).toBe('1 controlled reps')
})
