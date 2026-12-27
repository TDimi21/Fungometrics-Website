import {describe,it,expect,vi} from 'vitest'
import {framework,newWorkout,drillToExercise,normalizedWorkout,throwingVolume,sectionDrills,recurringDates,practiceBuckets,clone} from '../../resources/js/features/training/trainingFramework'

import {loadTrainingDrills} from '../../resources/js/features/training/loadTrainingDrills'

describe('training frameworks using existing records',()=>{
 it.each(['pitching','hitting','workout','team_practice'])('%s starts with its empty optional sections',category=>{
  const sections=framework(category);expect(sections).toHaveLength(category==='hitting'?8:9);expect(sections.every(s=>s.exercises.length===0)).toBe(true)
 })
 it('preserves database identity, instructions and videos',()=>{
  const d={id:'existing-id',name:'Existing exercise',bucket:'hitting',description:'Original instructions',videoUrl:'https://example.com/video',defaultSets:3,defaultReps:8}
  const e=drillToExercise(d);expect(e.exercise_id).toBe(d.id);expect(e.metadata.video_url).toBe(d.videoUrl);expect(e.prescription_text).toBe(d.description);expect(e.sets_min).toBe(3)
 })
 it('keeps unmapped exercises accessible under All Exercises without inventing records',()=>{
  const records=[{id:'one',name:'Unknown group',bucket:'unknown'},{id:'two',name:'Tee',bucket:'hitting'}]
  expect(sectionDrills(records,{name:'Tee Work',section_type:'hitting'}).map(d=>d.id)).toEqual(['two'])
  expect(sectionDrills(records,null,true).map(d=>d.id)).toEqual(['one','two'])
 })
 it('excludes empty sections and preserves source routines while importing',()=>{
  const draft=newWorkout('pitching');draft.name='Test';draft.sections[4].exercises.push({exercise_id:'db-id',exercise_name:'Existing drill',sets_min:2,reps_min:5,metadata:{}})
  const snapshot=clone(draft);const saved=normalizedWorkout(draft)
  expect(saved.sections).toHaveLength(1);expect(saved.sections[0].exercises[0].exercise_id).toBe('db-id');expect(draft).toEqual(snapshot)
  saved.sections[0].exercises[0].reps_min=10;expect(draft.sections[4].exercises[0].reps_min).toBe(5)
 })
 it('keeps weighted prescriptions stable across save and reopen',()=>{
  const draft=newWorkout('pitching');draft.name='Weights';draft.sections[4].exercises=[{exercise_name:'Existing',prescription_text:'Keep the instruction',metadata:{weight_prescriptions:[{weight:5,unit:'oz',sets:2,reps:5}]}}]
  const saved=normalizedWorkout(draft);expect(normalizedWorkout(saved)).toEqual(saved)
  saved.sections[0].exercises[0].metadata.weight_prescriptions[0].sets=3
  expect(normalizedWorkout(saved).sections[0].exercises[0].prescription_text).toBe('Keep the instruction\n5 oz: 3 × 5')
 })
 it('loads private and every public page without duplicate exercises',async()=>{
  const get=vi.fn().mockResolvedValueOnce({data:{data:[{id:'one',name:'Private'}]}}).mockResolvedValueOnce({data:{data:[{id:'one',name:'Public'},{id:'two'}],meta:{has_more:true}}}).mockResolvedValueOnce({data:{data:[{id:'three'}],meta:{has_more:false}}})
  const records=await loadTrainingDrills(get);expect(records.map(d=>d.id)).toEqual(['one','two','three']);expect(records[0].name).toBe('Private');expect(get).toHaveBeenLastCalledWith('coach/drills/library?limit=200&offset=200')
 })
 it('counts weighted throws per weight without counting strength reps',()=>{
  expect(throwingVolume([{section_type:'throwing',exercises:[{metadata:{weight_prescriptions:[{weight:5,sets:2,reps:10},{weight:7,sets:3,reps:4}]}}]},{section_type:'pitching',exercises:[{metadata:{planned_pitch_count:25}}]},{section_type:'strength_primary',exercises:[{sets_min:3,reps_min:10}]}])).toBe(57)
 })
 it('validates per-weight prescriptions',()=>{
  const draft=newWorkout('pitching');draft.name='Test';draft.sections[4].exercises=[{exercise_name:'Drill',metadata:{weight_prescriptions:[{weight:5,unit:'oz',sets:0,reps:5}]}}]
  expect(()=>normalizedWorkout(draft)).toThrow('positive weight')
 })
 it('generates deduplicatable recurrence dates without timezone drift',()=>{
  expect(recurringDates('2026-12-28','2027-01-08',[1,3,5])).toEqual(['2026-12-28','2026-12-30','2027-01-01','2027-01-04','2027-01-06','2027-01-08'])
  expect(()=>recurringDates('2026-02-31','2026-03-10',[1])).toThrow('valid')
  expect(()=>recurringDates('2026-12-28','2028-12-28',[1])).toThrow('one year')
  expect(()=>recurringDates('2026-12-28','2027-01-08',[])).toThrow('weekday')
 })
 it('copies practice routines into assignment items with original exercise IDs and scoring metadata',()=>{
  const practice={id:'practice',title:'Team',slots:[{id:'slot',blocks:[{name:'Station',group:'Group A',location:'Cage',exercises:[{exercise_id:'original',exercise_name:'Cage work',prescription_text:'Original',metadata:{session_type:'cage'}}]}]}]}
  const before=clone(practice), first=practiceBuckets(practice),second=practiceBuckets(practice)
  expect(first[0].items[0].exerciseId).toBe('original');expect(first[0].items[0].metadata.session_type).toBe('cage');expect(first[0].items[0].id).not.toBe(second[0].items[0].id);expect(practice).toEqual(before)
 })
})
