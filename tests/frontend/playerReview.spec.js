import {describe,it,expect} from 'vitest'
import {reviewTabs,reviewCategories,normalizeReviewTab,reviewMetrics} from '../../resources/js/features/development/lib/playerReview'

describe('player review navigation and actual data',()=>{
 it('keeps old chart links working and rejects unknown tab values',()=>{
  expect(normalizeReviewTab('chart')).toBe('trends')
  for(const tab of reviewTabs)expect(normalizeReviewTab(tab.id)).toBe(tab.id)
  expect(normalizeReviewTab('unavailable')).toBe('overview')
  expect(normalizeReviewTab(undefined)).toBe('overview')
 })
 it('covers the six reviews and each supported benchmark category',()=>{
  expect(reviewTabs.map(t=>t.label)).toEqual(['Overview','Development','Assessments','Workouts','Video Library','Trends'])
  expect(reviewCategories.map(t=>t.id)).toEqual(['all','hitting','pitching','strength','athletic','recovery'])
 })
 it('uses measured hitting values and baseline launch angle without inventing a score',()=>{
  const model={percentileGroups:[{metrics:[{key:'max_exit_velocity',display_value:'92.4 mph'},{key:'bat_speed',display_value:'0 mph'}]}],baseline:[{key:'launch_angle',display_value:'14.6°'}]}
  expect(reviewMetrics(model,'hitting').map(m=>m.display)).toEqual(['92.4 mph','0 mph','14.6°'])
  expect(reviewMetrics(model,'pitching').every(m=>m.display==='Needs Data')).toBe(true)
 })
 it('handles absent measurements and does not substitute unrelated pitching statistics',()=>{
  expect(reviewMetrics({},'hitting').every(m=>m.display==='Needs Data')).toBe(true)
  const model={percentileGroups:[{metrics:[{key:'max_fb_velocity',display_value:'88 mph'},{key:'bullpen_score',display_value:'78'}]}]}
  expect(reviewMetrics(model,'pitching').map(m=>m.display)).toEqual(['88 mph','Needs Data','78'])
 })
})
