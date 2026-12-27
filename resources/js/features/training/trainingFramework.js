import {pitchingSectionDrills, usesMappedDrills} from './fmtrxDrillCatalog';
import {validScript} from '@/utils/scriptedPractice'
import {medicineVolume} from './referencePrescriptions'
// Presentation frameworks use existing planner bucket types and database exercise IDs.
export const TRAINING_CATEGORIES = [
  {id:'pitching', name:'Pitching', description:'Arm care, throwing progressions and pitching sessions.', icon:'01'},
  {id:'hitting', name:'Hitting', description:'Movement, bat speed and hitting development.', icon:'02'},
  {id:'workout', name:'Workout', description:'Strength, power, speed and conditioning.', icon:'03'},
  {id:'team_practice', name:'Team Practice', description:'Team schedules, stations, coaches and player groups.', icon:'04'},
]
const definitions = {
  pitching: [
    ['Band Work', 'arm_care'],
    ['Stretch and Mobility', 'movement_prep'],
    ['Movement', 'movement_prep'],
    ['Arm Prep', 'arm_care'],
    ['Med Ball', 'strength_secondary'],
    ['PlyoCare Work', 'throwing'],
    ['Throwing', 'throwing'],
    ['Mound Work', 'pitching'],
    ['Recovery', 'recovery'],
  ],
  hitting: [
    ['Stretch and Mobility', 'movement_prep'],
    ['Movement', 'movement_prep'],
    ['Med Ball', 'strength_secondary'],
    ['Bat Speed', 'hitting'],
    ['Tee Work', 'hitting'],
    ['Front Toss', 'hitting'],
    ['Machine Work', 'hitting'],
    ['Hitting Session', 'hitting'],
  ],
  workout: [['Dynamic Warm-Up','movement_prep'],['Mobility','movement_prep'],['Activation','movement_prep'],['Speed & Agility','speed_agility'],['Plyometrics','strength_secondary'],['Explosive Power','strength_secondary'],['Strength Training','strength_primary'],['Conditioning','conditioning'],['Recovery','recovery']],
  team_practice: [['Team Warm-Up','movement_prep'],['Throwing','throwing'],['Individual Defense','defense'],['Position Work','defense'],['Station Rotations','defense'],['Team Defense','defense'],['Team Offense','hitting'],['Competition','hitting'],['Recovery','recovery']],
}
export const clone = value => JSON.parse(JSON.stringify(value))
export const framework = category => (definitions[category] || definitions.workout).map(([name, section_type]) => ({name,section_type,instructions:'',exercises:[]}))
export const categoryOf = template => {
  const value = `${template.category || ''} ${template.program_type || ''}`.toLowerCase()
  if (/hitt|bat|tee|cage|exit.?velocity/.test(value)) return 'hitting'
  if (/pitch|throw|arm|velocity/.test(value)) return 'pitching'
  return 'workout'
}
export const newWorkout = category => ({name:'',sport:'Baseball',category,description:'',sections:framework(category)})
export function drillToExercise(drill) {
  const metadata = clone(drill.metadata && !Array.isArray(drill.metadata) ? drill.metadata : {})
  const video = drill.videoUrl || drill.video_url || metadata.video_url
  if (video) metadata.video_url = video
  metadata.source = drill.source
  metadata.source_category = drill.categoryGroup || drill.category_group || drill.bucket
  metadata.workload_type = drill.workloadType || metadata.workload_type || ''
  if(!metadata.tracking_type && ['radar','quick_throws','session'].includes(drill.trackingType)) metadata.tracking_type=drill.trackingType
  if(!metadata.session_type && drill.sessionType) metadata.session_type=drill.sessionType
  return {
    exercise_id:drill.id,exercise_name:drill.name,
    prescription_text:drill.prescription_text || drill.description || drill.coachCue || '',
    sets_min:drill.defaultSets ?? null,sets_max:drill.defaultSets ?? null,
    reps_min:drill.defaultReps ?? drill.defaultThrows ?? null,reps_max:drill.defaultReps ?? drill.defaultThrows ?? null,
    duration_seconds:drill.defaultDurationSec ?? null,distance_yards:drill.distance_yards ?? null,
    equipment: Array.isArray(drill.equipment) ? drill.equipment.join(', ') : drill.equipment || '',
    instructions:drill.coachCue || drill.instructions || '',ball_weights:clone(drill.ball_weights || []),metadata,
  }
}
export function sectionDrills(drills, section, all = false, query = '', tier = '', category = '') {
  const q=query.toLowerCase().trim()
  const curated = usesMappedDrills(category, section)
  const options = curated ? pitchingSectionDrills(section) : drills
  return options.filter(d => {
    const text=[d.name,d.description,d.equipment,d.categoryGroup,d.category_group,d.subcategory,...(d.metadata?.reference_sections || []),...(d.tags || [])].join(' ').toLowerCase()
    if (q && !text.includes(q)) return false
    if (tier && String(d.tier || d.metadata?.tier || '') !== tier) return false
    if (curated || all || !section) return true
    const n=section.name.toLowerCase()
    if (/^band work$/.test(n)) return /band/.test(text);
    if (/medicine|med ball/.test(n)) return !!d.metadata?.family || /medicine|med.ball/.test(text)
    if (/weighted|plyocare/.test(n)) return /weighted|plyo|tread/.test(text) || d.bucket==='throwing'
    if (/dynamic warm|^movement$/.test(n) && d.metadata?.reference_sections?.includes('Blood Flow')) return true
    if (/arm prep/.test(n) && d.metadata?.reference_sections?.includes('FungoMetrics J-Bands')) return true
    if (/mobility/.test(n)) return /mobility|stretch/.test(text)
    if (/tee work/.test(n)) return /tee/.test(text)
    if (/machine work/.test(n)) return /machine/.test(text);
    if (/front toss/.test(n)) return /front toss|soft toss/.test(text)
    if (/bat speed/.test(n)) return /bat speed|overload|underload/.test(text)
    return d.bucket===section.section_type
  })
}
export function throwingVolume(sections) {
  return sections.reduce((total,s) => total + s.exercises.reduce((sum,e) => {
    if (e.metadata?.medicine_ball) return sum+medicineVolume(e.metadata.medicine_ball).min
    if (!['throwing','pitching'].includes(s.section_type) && e.metadata?.workload_type!=='throwing') return sum
    const rows=e.metadata?.weight_prescriptions || []
    if (rows.length) return sum + rows.reduce((n,r)=>n+(Number(r.sets)||0)*(Number(r.reps)||0),0)
    if (e.metadata?.planned_pitch_count != null) return sum+Number(e.metadata.planned_pitch_count || 0)
    return sum+(Number(e.sets_min)||1)*(Number(e.reps_min)||0)
  },0),0)
}
export function normalizedWorkout(draft) {
  const copy=clone(draft)
  copy.sections=copy.sections.filter(s=>s.exercises.length)
  if (!copy.name?.trim()) throw new Error('Give this workout a name.')
  if (!copy.sections.length) throw new Error('Add at least one exercise or scoring session.')
  for (const section of copy.sections) for (const exercise of section.exercises) {
    if (!exercise.exercise_name?.trim()) throw new Error('Every exercise needs a name.')
    exercise.prescription_text ||= [exercise.sets_min ? `${exercise.sets_min} sets` : '',exercise.reps_min ? `${exercise.reps_min} reps` : '',exercise.instructions || 'Follow the coach instructions.'].filter(Boolean).join(' · ')
    for(const range of ['sets','reps','intensity']) if(exercise[range+'_min']!=null && exercise[range+'_max']!=null && exercise[range+'_max']!=='' && Number(exercise[range+'_min'])>Number(exercise[range+'_max'])) throw new Error('Minimum prescriptions cannot exceed maximums.')
    if(exercise.metadata?.session_variant==='scripted_bullpen'){
      if(!validScript(exercise.metadata.script_plan,'P')) throw new Error('Add a valid pitch sequence for this scripted bullpen.')
      exercise.metadata.planned_pitch_count=exercise.metadata.script_plan.length
    }
    const weights=exercise.metadata?.weight_prescriptions || []
    if(weights.some(r=>!(Number(r.weight)>0) || !Number.isInteger(Number(r.sets)) || Number(r.sets)<1 || !Number.isInteger(Number(r.reps)) || Number(r.reps)<1)) throw new Error('Each ball weight needs a positive weight and whole-number sets and reps.')
    const previous=exercise.metadata?.generated_weight_summary
    if(previous && exercise.prescription_text.endsWith('\n'+previous)) exercise.prescription_text=exercise.prescription_text.slice(0,-previous.length-1)
    if(exercise.metadata?.weight_prescriptions){exercise.ball_weights=weights.map(r=>`${r.weight} ${r.unit}`);delete exercise.metadata.generated_weight_summary}
    if(weights.length) {
      const summary=weights.map(r=>`${r.weight} ${r.unit}: ${r.sets} × ${r.reps}${r.target_mph!=null && r.target_mph!==''?' · target '+r.target_mph+' mph':''}`).join('\n')
      exercise.metadata.generated_weight_summary=summary
      exercise.prescription_text += '\n'+summary
    }
    for (const key of ['sets_min','sets_max','reps_min','reps_max','duration_seconds','distance_yards']) if(exercise[key]==='') exercise[key]=null
  }
  return copy
}
export function recurringDates(start, end, weekdays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end<start) throw new Error('Choose a valid start and end date.')
  const d=new Date(`${start}T12:00:00Z`), last=new Date(`${end}T12:00:00Z`), result=[]
  if(!Number.isFinite(+d) || !Number.isFinite(+last) || d.toISOString().slice(0,10)!==start || last.toISOString().slice(0,10)!==end) throw new Error('Choose a valid start and end date.')
  if((last-d)/86400000>365) throw new Error('Schedule up to one year at a time.')
  while(d<=last){if(weekdays.includes(d.getUTCDay())) result.push(d.toISOString().slice(0,10));d.setUTCDate(d.getUTCDate()+1)}
  if(!result.length) throw new Error('Choose at least one weekday in this date range.')
  return result
}
export function practiceBuckets(practice) {
  return (practice.slots || []).flatMap(slot=>(slot.blocks || []).map(block=>({
    type: block.section_type || (/throw|pitch/i.test(block.focus) ? 'throwing' : /hitt|offense/i.test(block.focus) ? 'hitting' : 'defense'),
    title:block.section || block.name,note:block.drillNotes || '',
    practice_source:{id:practice.id,title:practice.title,slot_id:slot.id,group:block.group,coaches:block.coaches,location:block.location},
    items: block.exercises?.length ? block.exercises.map(e=>({id:crypto.randomUUID(),name:e.exercise_name,exerciseId:e.exercise_id,prescription_text:e.prescription_text,sets:e.sets_min,reps:e.reps_min,sets_min:e.sets_min,sets_max:e.sets_max,reps_min:e.reps_min,reps_max:e.reps_max,durationSec:e.duration_seconds,distance:e.distance_yards,equipment:e.equipment,intensity_min:e.intensity_min,intensity_max:e.intensity_max,required:!e.is_optional,note:e.instructions,template_id:block.routine_source?.id,template_version:block.routine_source?.version,template_exercise_id:e.id,metadata:clone(e.metadata || {}),ball_weights:clone(e.ball_weights || [])})) : [{id:crypto.randomUUID(),name:block.name,exerciseId:block.exercise_id || block.drillId,required:true,durationSec:Number(block.minutes||0)*60,note:block.drillNotes || '',metadata:{execution_type:'COMPLETE',group:block.group,location:block.location,video_url:block.videoUrl}}],
  })))
}

export const coachScoredExercises = template => (template.sections || []).flatMap(s=>s.exercises || []).filter(e=>e.metadata?.session_variant==='scripted_bullpen')
export const coachScoringUrl = (template, exercise) => `/create/bullpen?workout_template=${encodeURIComponent(template.id)}&workout_exercise=${encodeURIComponent(exercise.id)}`

export const throwingVolumeUpper = sections => throwingVolume(sections)+sections.reduce((n,s)=>n+s.exercises.reduce((sum,e)=>{const p=e.metadata?.medicine_ball;if(!p)return sum;const range=medicineVolume(p);return sum+range.max-range.min},0),0)
