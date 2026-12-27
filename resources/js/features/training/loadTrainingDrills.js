import {annotateReference} from './referencePrescriptions'
// Read the existing private/team and public databases; deduplicate by stable ID.
export async function loadTrainingDrills(get) {
  const own = await get('coach/drills')
  const records = new Map((own.data.data || []).map(d => [d.id, d]))
  let offset = 0
  while (true) {
    const response = await get(`coach/drills/library?limit=200&offset=${offset}`)
    for (const drill of response.data.data || []) if (!records.has(drill.id)) records.set(drill.id, drill)
    if (!response.data.meta?.has_more) break
    offset += 200
  }
  return [...records.values()].map(annotateReference)
}
