export const reviewTabs = [
  {id:'overview',label:'Overview'}, {id:'development',label:'Development'},
  {id:'assessments',label:'Assessments'}, {id:'workouts',label:'Workouts'},
  {id:'videos',label:'Video Library'}, {id:'trends',label:'Trends'},
]
export const reviewCategories = [
  {id:'all',label:'All categories'}, {id:'hitting',label:'Hitting'},
  {id:'pitching',label:'Pitching'}, {id:'strength',label:'Strength'},
  {id:'athletic',label:'Mobility & athletic'}, {id:'recovery',label:'Recovery'},
]
export const normalizeReviewTab = value => value==='chart'?'trends':reviewTabs.some(tab=>tab.id===value)?value:'overview'
export const reviewMetrics = (dashboard, category) => {
  const definitions = category==='hitting'
    ? [['max_exit_velocity','Exit velocity'],['bat_speed','Bat speed'],['launch_angle','Launch angle']]
    : [['max_fb_velocity','Fastball velocity'],['avg_fb_velocity','Average fastball'],['bullpen_score','Bullpen score']]
  const rows=[...(dashboard.percentileGroups || []).flatMap(group=>group.metrics),...(dashboard.baseline || [])]
  return definitions.map(([key,label])=>({key,label,display:rows.find(row=>row.key===key)?.display_value || 'Needs Data'}))
}
