import {describe,it,expect} from 'vitest'
import {SCORED_SESSIONS,simpleAssignment,assignmentSummary,assignmentPlayersByStatus,groupAssignments,sessionReportType} from '../../resources/js/features/planner/lib/assignmentFlow'
const base={id:'plan',itemId:'item',teamId:'team',kind:'scored',sessionType:'weighted_ball',name:'Velocity',date:'2026-10-24',players:['one','one','two'],dueTime:'18:00',instructions:'Ten throws'}
describe('Simple assignment contract',()=>{
 it('publishes one authoritative launcher, deduplicates recipients and retains retry IDs',()=>{
  const p=simpleAssignment(base)
  expect(p.id).toBe('plan');expect(p.assigned_player_ids).toEqual(['one','two'])
  expect(p.buckets[0].items[0].metadata).toEqual({execution_type:'LAUNCH_SESSION',session_type:'weighted_ball',tracking_type:'session'})
  expect(p.settings.due_time).toBe('18:00');expect(p.buckets[0].items[0].prescription_text).toBe('Ten throws')
  expect(simpleAssignment(base)).toEqual(p)
 })
 it('excludes Live AB and rejects unsupported sessions',()=>{
  expect(SCORED_SESSIONS).toHaveLength(6)
  expect(()=>simpleAssignment({...base,sessionType:'live_ab'})).toThrow()
  expect(()=>simpleAssignment({...base,players:[]})).toThrow()
 })
 it('does not treat saved partial results as a submitted assignment',()=>{
  const rows=[{id:'a',actual_results:{x:{done:true}}},{id:'a',completion:{completed_at:'2026-10-24'}},{id:'b'}]
  expect(assignmentSummary(rows)).toEqual({assigned:3,completed:0,submitted_incomplete:1,in_progress:1,not_started:1})
  expect(groupAssignments(rows)[0]).toMatchObject({assigned:2,completed:0,submitted_incomplete:1,in_progress:1})
 })
 it('routes all session types to the matching report',()=>{
  expect(SCORED_SESSIONS.map(s=>sessionReportType(s.id))).toEqual(['bullpen','weight_ball','cage','batting','long_toss','exit_velocity'])
  expect(sessionReportType('live_ab')).toBeNull()
 })
})

it('counts finalized linked scored sessions but not partial or unlinked results',()=>{
 const plan={...simpleAssignment(base),actual_results:{item:{done:true,session_status:'completed',session_id:'saved'}},session_links:[{item_id:'item',practice_id:'saved'}]}
 expect(assignmentSummary([plan]).completed).toBe(1)
 expect(assignmentSummary([{...plan,session_links:[]}]).completed).toBe(0)
 expect(assignmentSummary([{...plan,actual_results:{item:{done:false,session_status:'in_progress',session_id:'saved'}}}]).completed).toBe(0)
 expect(assignmentSummary([{...plan,settings:{assignment_kind:'guided'}}]).completed).toBe(0)
})

it('status drilldowns list each player once and retain only their matching assignments',()=>{
 const completed={...simpleAssignment(base),assignment:{user_id:'one'},actual_results:{item:{done:true,session_status:'completed',session_id:'saved'}},session_links:[{item_id:'item',practice_id:'saved'}]};
 const rows=[completed,{id:'second',assignment:{user_id:'one'},progress:{started_at:'2026-10-24'}},{id:'third',assignment:{user_id:'two'}},{id:'fourth',assignment:{user_id:'one'},actual_results:{x:{done:true}}}];
 expect(assignmentPlayersByStatus(rows,'assigned').map(p=>[p.playerId,p.assignments.length])).toEqual([['one',3],['two',1]]);
 expect(assignmentPlayersByStatus(rows,'completed')).toEqual([{playerId:'one',assignments:[completed]}]);
 expect(assignmentPlayersByStatus(rows,'in_progress')[0].assignments.map(r=>r.id)).toEqual(['second','fourth']);
 expect(assignmentPlayersByStatus(rows,'not_started').map(p=>p.playerId)).toEqual(['two']);
 for(const key of ['assigned','completed','in_progress','not_started']) {
  expect(assignmentPlayersByStatus(rows,key).reduce((n,p)=>n+p.assignments.length,0)).toBe(assignmentSummary(rows)[key]);
 }
});
it('empty categories do not show unrelated players or submitted unfinished work as complete',()=>{
 const rows=[{id:'partial',assignment:{user_id:'one'},completion:{completed_at:'2026-10-24'}}];
 expect(assignmentPlayersByStatus(rows,'completed')).toEqual([]);
 expect(assignmentPlayersByStatus(rows,'assigned')).toHaveLength(1);
 expect(assignmentPlayersByStatus(rows,'submitted_incomplete')).toHaveLength(1);
 expect(assignmentPlayersByStatus([], 'assigned')).toEqual([]);
 expect(assignmentPlayersByStatus(rows,null)).toEqual([]);
});
