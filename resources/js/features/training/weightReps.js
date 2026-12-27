export function createWeightPrescription(ball) {
  return {ball_id:ball.id,label:ball.color,color:ball.hex,weight:ball.id==='baseball'?5:ball.grams,unit:ball.id==='baseball'?'oz':'g',sets:1,reps:5,target_mph:null}
}
export function adjustWeightReps(row, delta) {
  const current = Number(row.reps)
  return {...row,reps:Math.max(1,Math.min(999,Math.round(Number.isFinite(current)?current:1)+delta))}
}
