import taxonomy from './referenceTaxonomy.json'
export const ballCatalog = taxonomy.balls
export const ballKits = taxonomy.kits
const nameKey = value => String(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const reference = new Map(Object.entries(taxonomy.drills).map(([name, metadata]) => [nameKey(name), metadata]))
// Only annotate records already returned by authorized database APIs. No synthetic exercises.
export function annotateReference(drill) {
  const match = reference.get(nameKey(drill.name)) || {}
  const existing = drill.metadata && !Array.isArray(drill.metadata) ? drill.metadata : {}
  const metadata = {...match, ...existing}
  const video = drill.videoUrl || drill.video_url || existing.video_url || match.video_url
  if(video && video!==match.video_url && existing.related == null) metadata.related=false
  return {...drill, metadata, videoUrl:video}
}
export function medicineVolume(plan) {
  const multiplier = Number(plan.sets || 0) * (plan.each ? 2 : 1)
  return {min:multiplier * Number(plan.reps || 0), max:multiplier * Number(plan.upper || plan.reps || 0)}
}
export function applyMedicine(exercise) {
  const plan = exercise.metadata?.medicine_ball
  if (!plan) return exercise
  const {sets, reps, upper, load} = plan
  if (![sets,reps].every(n=>Number.isInteger(Number(n)) && Number(n)>0) || (upper != null && upper !== '' && (!Number.isInteger(Number(upper)) || Number(upper)<Number(reps)))) throw new Error('Medicine ball sets and reps must be positive whole numbers, with maximum reps at least the minimum.')
  if (load !== '' && load != null && !(Number(load)>0)) throw new Error('Medicine ball load must be positive.')
  for(const key of ['rest_seconds','target_mph']) if(plan[key]!=null && plan[key]!=='' && (!Number.isFinite(Number(plan[key])) || Number(plan[key])<0)) throw new Error('Rest and target speed must be zero or more.')
  if(plan.intensity!=null && plan.intensity!=='' && (!(Number(plan.intensity)>=1) || Number(plan.intensity)>10)) throw new Error('Effort must be between 1 and 10.')
  exercise.sets_min=exercise.sets_max=Number(sets)
  exercise.reps_min=Number(reps);exercise.reps_max=Number(upper || reps)
  exercise.metadata.rest_seconds = plan.rest_seconds === '' ? null : plan.rest_seconds
  const range = upper && Number(upper)!==Number(reps) ? `${reps}–${upper}` : reps
  exercise.prescription_text=[`${sets} × ${range}${plan.each?' each side':''}`,load?`${load} ${plan.unit}`:'',plan.intensity?`Effort ${plan.intensity}/10`:'',plan.objective,plan.target_mph?`Target ${plan.target_mph} mph`:''].filter(Boolean).join(' · ')
  return exercise
}
export const medicineDefaults = exercise => ({sets:exercise.sets_min || 1,reps:exercise.reps_min || '',upper:exercise.reps_max || '',each:false,load:'',unit:'lb',rest_seconds:null,intensity:null,objective:'',target_mph:null,...exercise.metadata?.medicine_ball})
