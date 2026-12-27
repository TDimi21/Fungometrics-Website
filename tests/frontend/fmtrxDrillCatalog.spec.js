import {test, expect} from 'vitest';
import {framework, sectionDrills, drillToExercise, normalizedWorkout} from '../../resources/js/features/training/trainingFramework';
import catalog from '../../resources/js/features/training/fmtrxDrillCatalog.json';

const choices = (index, all = false, query = '') => sectionDrills(
  [{id: 'unrelated', name: 'Unrelated band throwing drill', bucket: 'arm_care'}],
  framework('pitching')[index], all, query, '', 'pitching',
);
test('all catalog entries have explicit placements and each section excludes unrelated records', () => {
  expect(catalog.filter(d => d.metadata.fmtrx_catalog_id)).toHaveLength(250);
  expect(new Set(catalog.map(d => d.id)).size).toBe(catalog.length);
  expect(framework('pitching').map((_, i) => choices(i).length)).toEqual([37,33,16,106,32,56,9,4,6]);
  for (let i = 0; i < 9; i++) {
    expect(choices(i).every(d => Object.hasOwn(d.placements, String(i + 1)))).toBe(true);
    expect(choices(i, true).map(d => d.id)).toEqual(choices(i).map(d => d.id));
    expect(choices(i).some(d => d.id === 'unrelated')).toBe(false);
  }
});
test('secondary placements use their own prescriptions and preserve baseball equipment when saved', () => {
  const bands = choices(0).find(d => d.id === 'yard-library-044');
  const recovery = choices(8).find(d => d.id === bands.id);
  expect(bands.description).toBe('10');
  expect(recovery.description).toBe('2 × 10');
  const throwing = choices(6).find(d => d.id === 'yard-library-144');
  const plyo = choices(5).find(d => d.id === throwing.id);
  expect(throwing.equipment).toBe('Baseball');
  expect(throwing.description).toBe('70 ft · baseball');
  expect(plyo.equipment).not.toBe('Baseball');
  const saved = normalizedWorkout({name:'Throwing', sections:[{
    ...framework('pitching')[6], exercises:[drillToExercise(throwing)],
  }]});
  expect(saved.sections[0].exercises[0]).toMatchObject({
    exercise_id:'yard-library-144', equipment:'Baseball',
    prescription_text:'70 ft · baseball',
    metadata:{fmtrx_catalog_id:144, fmtrx_section_id:7},
  });
  expect(normalizedWorkout(saved)).toEqual(saved);
});
test('search stays inside the chosen section and other workout categories retain their libraries', () => {
  expect(choices(0, true, 'Rocker Throws')).toHaveLength(0);
  expect(choices(6, false, 'Rocker Throws')).toHaveLength(1);
  const drills=[{id:'tee', name:'Tee Drill', bucket:'hitting'}];
  expect(sectionDrills(drills, {name:'Tee Work', section_type:'hitting'},false,'','','hitting')).toEqual(drills);
  expect(sectionDrills(drills, {name:'Unknown', section_type:'throwing'},true,'','','pitching')).toEqual([]);
});

test('hitting uses eight ordered sections and the exact shared pitching libraries', () => {
  const hitting = framework('hitting');
  expect(hitting.map(s => s.name)).toEqual([
    'Stretch and Mobility', 'Movement', 'Med Ball', 'Bat Speed',
    'Tee Work', 'Front Toss', 'Machine Work', 'Hitting Session',
  ]);
  const unrelated = [{id:'wrong', name:'Unrelated mobility drill', bucket:'movement_prep'}];
  for (const section of hitting.slice(0, 3)) {
    const pitching = framework('pitching').find(s => s.name === section.name);
    const expected = sectionDrills([], pitching, false, '', '', 'pitching');
    expect(sectionDrills(unrelated, section, false, '', '', 'hitting')).toEqual(expected);
    expect(sectionDrills(unrelated, section, true, '', '', 'hitting')).toEqual(expected);
    expect(sectionDrills(unrelated, section, true, 'Unrelated', '', 'hitting')).toEqual([]);
  }
  const drills = [
    {id:'machine', name:'Pitching Machine Hitting', bucket:'hitting'},
    {id:'tee', name:'Tee Drill', bucket:'hitting'},
  ];
  expect(sectionDrills(drills,hitting[6],false,'','','hitting').map(d=>d.id)).toEqual(['machine']);
});
