import catalog from './fmtrxDrillCatalog.json';
import {annotateReference} from './referencePrescriptions';

// Explicit placements from FMTRX-Database-Kit. Broad planner buckets are not
// section membership; candidate IDs in that kit are not verified record links.
const sectionNames = [
  ['Band Work', 'J-Bands & grip'],
  ['Stretch and Mobility', 'Stretch & mobility', 'Mobility'],
  ['Movement', 'Dynamic warm-up'],
  ['Arm Prep', 'Arm prep & care', 'Arm Prep / Arm Care'],
  ['Med Ball', 'Medicine Balls', 'Medicine ball power'],
  ['PlyoCare Work', 'Weighted Balls', 'PlyoCare throwing'],
  ['Throwing', 'Long Toss'],
  ['Mound Work', 'Flat Ground', 'Pitching Session'],
  ['Recovery'],
];
export function pitchingSectionId(section) {
  const name = String(section?.name || '').toLowerCase();
  const index = sectionNames.findIndex((names) =>
    names.some((value) => value.toLowerCase() === name),
  );
  return index < 0 ? null : String(index + 1);
}
export function pitchingSectionDrills(section) {
  const id = pitchingSectionId(section);
  if (!id) return [];
  return catalog
    .filter((drill) =>
      Object.prototype.hasOwnProperty.call(drill.placements, id),
    )
    .map((drill) =>
      annotateReference({
        ...drill,
        description: drill.placements[id],
        prescription_text: drill.placements[id],
        equipment: id === '7' ? 'Baseball' : drill.equipment,
        bucket: section.section_type,
        metadata: {
          ...drill.metadata,
          fmtrx_section_id: Number(id),
          fmtrx_library_id: drill.id,
          ...(id === '7' ? {ball_type: 'baseball'} : {}),
        },
      }),
    );
}

export const pitchingLibrary = catalog.map((drill) =>
  annotateReference({
    ...drill,
    description: Object.values(drill.placements)[0],
  }),
);

export function usesMappedDrills(category, section) {
  return category === 'pitching' ||
    (category === 'hitting' && ['2', '3', '5'].includes(pitchingSectionId(section)));
}
