// Extract only the supplied reference's data declarations, inside an isolated VM.
// No prototype UI, browser storage, or sample players/assignments are imported.
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const source = fs.readFileSync(process.argv[2], 'utf8');
const start = source.indexOf("const YARD_PROGRAM =");
const end = source.indexOf("const cats=", start);
if (start < 0 || end < 0) throw new Error('Unrecognized reference format');
const context = {};
vm.runInNewContext(source.slice(start, end) + '\nresult={sections:ARM_PATH,medicine:medDB,tread:treadGroups,balls,kitNames};', context, {timeout:1000});
const output = {source:'FMTRX-Training-Planner.html',sha256:crypto.createHash('sha256').update(source).digest('hex'),...context.result};
fs.writeFileSync('database/data/training-planner-pitching-reference.json', JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({sections:output.sections.length,medicine:output.medicine.length,tread:output.tread.reduce((n,g)=>n+g.rows.length,0),balls:output.balls.length}));

const drills = {};
for(const section of output.sections) for(const drill of section.drills) {
 const current = drills[drill.exercise_name] || {};
 drills[drill.exercise_name] = {...current,...drill.metadata,reference_sections:[...new Set([...(current.reference_sections || []),section.title])]};
}
for(const drill of [...output.medicine,...output.tread.flatMap(group=>group.rows)]) drills[drill.exercise_name]={...drills[drill.exercise_name],...drill.metadata};
fs.writeFileSync('resources/js/features/training/referenceTaxonomy.json',JSON.stringify({drills,balls:output.balls,kits:output.kitNames},null,2)+'\n');
