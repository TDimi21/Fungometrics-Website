import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildPlayerDevelopmentDashboard, clamp } from '../../resources/js/features/development/lib/playerDevelopmentDashboardAdapter.js'

const root = path.resolve(__dirname, '../..')
const source = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')
const page = source('resources/js/features/development/pages/PlayerDevelopmentDashboard.vue')
const identity = source('resources/js/features/development/components/PlayerIdentityCard.vue')
const percentile = source('resources/js/features/development/components/PercentileMetricRow.vue')
const percentilePanel = source('resources/js/features/development/components/PercentileRankingsPanel.vue')
const benchmarkEditor = source('resources/js/features/development/pages/AdminBenchmarksDashboard.vue')
const actions = source('resources/js/features/development/components/CoachActionPlanCard.vue')
const correlation = source('resources/js/features/development/components/CorrelationInsightsCard.vue')

const live = {
  player: { id: 'p1', name: 'Test Player', role: 'two-way', level: 'high school' },
  current: { max_exit_velocity: 99, avg_exit_velocity: 83.3, avg_fb_velocity: 86.1, hand_strength: 62, recovery_score: null },
  scores: { current_development_score: 64, performance_score: 71, strength_score: null, mobility_score: 52, recovery_score: null, trend_score: 68 },
  data_gaps: { recovery: true },
}
const intelligence = {
  generated_at: '2026-08-05T12:00:00Z',
  recommendations: [{ id: 'one', title: 'Use Current Plan', why: 'Observed limiter', action: 'Run the governed drill', category: 'hitting', confidence: 'medium' }],
  benchmark_profile: {
    comparison_bucket_key: 'high-school-hitter',
    benchmark_confidence: { overall: 'medium' },
    metrics: [{ metric_key: 'max_exit_velocity', display_name: 'Max EV', category: 'hitting', raw_value: 99, unit: 'mph', percentile: 93, label: 'elite', confidence: 'high', source: 'composite' }],
  },
  summary: {
    assessment: {
      assessment_date: '2026-08-01',
      squat: 315,
      metric_percentiles: { squat: 82, bat_speed: 76 },
      shoulder_mobility_score: 4,
      ankle_mobility_score: 3,
      t_spine_mobility_score: 5,
    },
    physical: { front_squat: 315, back_squat: 275, bat_speed: 72 },
  },
}

describe('Player Development Dashboard redesign', () => {
  it('uses embedded 40- and 60-yard benchmark objects to color the percentile rows', () => {
    const model = buildPlayerDevelopmentDashboard({
      current: {
        yd_40_dash: 4.5,
        yd_60_dash: 7.2,
        forty_yard_dash_benchmark: { percentile: 90, label: 'elite', unit: 'sec' },
        sixty_yard_dash_benchmark: { percentile: 43, label: 'below_average', unit: 'sec' },
      },
    }, {})
    const metrics = model.percentileGroups.flatMap((group) => group.metrics)

    expect(metrics.find((metric) => metric.key === 'forty_yard_dash')).toMatchObject({ percentile: 90, available: true })
    expect(metrics.find((metric) => metric.key === 'sixty_yard_dash')).toMatchObject({ percentile: 43, available: true })
  })

  it('uses intelligence physical fallbacks for dash and hand-strength values', () => {
    const model = buildPlayerDevelopmentDashboard({ current: {} }, {
      summary: { physical: { '40_yard_dash': 4.8, '60_yard_dash': 7.1, hand_strength: 62 } },
    })
    const metrics = model.percentileGroups.flatMap((group) => group.metrics)
    expect(metrics.find((metric) => metric.key === 'forty_yard_dash').value).toBe(4.8)
    expect(metrics.find((metric) => metric.key === 'sixty_yard_dash').value).toBe(7.1)
    expect(metrics.find((metric) => metric.key === 'hand_strength').value).toBe(62)
  })

  it('adapts live identity, quick metrics, baseline, scores, percentiles, and governed priorities', () => {
    const model = buildPlayerDevelopmentDashboard(live, intelligence, { canAddToPlanner: true })
    expect(model.player.name).toBe('Test Player')
    expect(model.quickMetrics.some((metric) => metric.key === 'avg_exit_velocity')).toBe(true)
    expect(model.baseline.some((metric) => metric.key === 'avg_fb_velocity')).toBe(true)
    expect(model.scores.map((score) => score.label)).toContain('Player Development Index')
    expect(model.percentileGroups.flatMap((group) => group.metrics).find((metric) => metric.key === 'max_exit_velocity').percentile).toBe(93)
    expect(model.priorities[0].title).toBe('Use Current Plan')
  })

  it('keeps missing data null and displays Needs Data instead of a fabricated zero', () => {
    const model = buildPlayerDevelopmentDashboard(live, intelligence)
    const strength = model.scores.find((score) => score.key === 'strength')
    const recovery = model.scores.find((score) => score.key === 'recovery')
    expect(strength.score).toBeNull()
    expect(strength.status).toBe('Needs Data')
    expect(recovery.score).toBeNull()
    expect(recovery.status).toBe('Needs Data')
  })

  it('maps the latest player assessment mobility categories onto the assessment five-point scale', () => {
    const model = buildPlayerDevelopmentDashboard(live, intelligence)
    expect(model.mobility.map((metric) => metric.display_value)).toEqual(['4/5', '3/5', '5/5'])
    expect(model.mobility.map((metric) => metric.bar_value)).toEqual([80, 60, 100])
    expect(model.mobility.every((metric) => metric.available)).toBe(true)
    expect(source('resources/js/features/development/components/MobilityAssessmentCard.vue')).toContain('metric.bar_value ?? metric.value ?? 0')
  })

  it('shows the most recent Athletic Testing hand-strength measurement', () => {
    const row = buildPlayerDevelopmentDashboard(live, intelligence).percentileGroups
      .flatMap((group) => group.metrics)
      .find((metric) => metric.key === 'hand_strength')
    expect(row.value).toBe(62)
    expect(row.display_value).toBe('62 lb')
  })

  it('matches canonical backend fastball benchmark keys to the displayed rows', () => {
    const pitchingIntelligence = {
      ...intelligence,
      benchmark_profile: {
        ...intelligence.benchmark_profile,
        metrics: [
          { metric_key: 'max_fastball_velocity', raw_value: 101, percentile: 96, label: 'elite', unit: 'mph' },
          { metric_key: 'average_fastball_velocity', raw_value: 99.3, percentile: 94, label: 'good', unit: 'mph' },
        ],
      },
    }
    const pitchingLive = { ...live, current: { ...live.current, max_fb_velocity: 101, avg_fb_velocity: 99.3 } }
    const rows = buildPlayerDevelopmentDashboard(pitchingLive, pitchingIntelligence).percentileGroups
      .flatMap((group) => group.metrics)

    expect(rows.find((metric) => metric.key === 'max_fb_velocity').percentile).toBe(96)
    expect(rows.find((metric) => metric.key === 'avg_fb_velocity').percentile).toBe(94)
  })

  it('uses the latest Blast Hub bat-speed range position in Percentile Rankings', () => {
    const blastLive = {
      ...live,
      current: {
        ...live.current,
        bat_speed: 65,
        bat_speed_best: 70,
        bat_speed_source: 'blast_hub_latest_completed_session',
        bat_speed_benchmark: {
          percentile: 50,
          label: 'In Suggested Range',
          source: 'Blast Motion Suggested Ranges supplied 2026-08-06',
          confidence: 'range-derived',
          range_min: 60,
          range_max: 70,
          evidence: { population_percentile: false },
        },
      },
    }
    const row = buildPlayerDevelopmentDashboard(blastLive, intelligence).percentileGroups
      .flatMap((group) => group.metrics)
      .find((metric) => metric.key === 'bat_speed')
    expect(row.value).toBe(65)
    expect(row.percentile).toBe(50)
    expect(row.status_label).toBe('In Suggested Range')
    expect(row.source).toContain('Blast Motion Suggested Ranges')
    expect(row.evidence.population_percentile).toBe(false)
  })

  it('clamps percentile marker positions and provides dashed accessible missing states', () => {
    expect(clamp(-12)).toBe(0)
    expect(clamp(114)).toBe(100)
    const missing = buildPlayerDevelopmentDashboard(live, intelligence).percentileGroups
      .flatMap((group) => group.metrics)
      .find((metric) => metric.key === 'avg_exit_velocity')
    expect(missing.percentile).toBeNull()
    expect(missing.status_label).toBe('Benchmark Not Configured')
    expect(percentile).toContain('Math.max(0, Math.min(100')
    expect(percentile).toContain("{ dashed: !ranked }")
    expect(percentile).toContain(':aria-label="aria"')
    expect(percentile).toContain(':class="percentileTone"')
    expect(percentile).toContain('.track.critical,.track.below-average,.marker.critical,.marker.below-average{--percentile-tone:#ff2d4f}')
    expect(percentile).toContain('.track.average,.marker.average{--percentile-tone:#efa92f}')
    expect(percentile).toContain('.track.above-average,.track.elite,.marker.above-average,.marker.elite{--percentile-tone:#2ecc71}')
  })

  it('lays out benchmark metrics as rows beneath switchable age-range tabs', () => {
    expect(benchmarkEditor).toContain("const activeAge = ref(AGE_GROUPS[0].key)")
    expect(benchmarkEditor).toContain('v-for="age in availableAgeGroups"')
    expect(benchmarkEditor).toContain('v-for="group in groupedMetrics"')
    expect(benchmarkEditor).toContain('v-for="metric in group.rows"')
    for (const tier of ['p5', 'p25', 'p50', 'p75', 'p95']) expect(benchmarkEditor).toContain(`'${tier}'`)
  })

  it('restores saved assessment percentiles without applying a shared benchmark to the wrong raw value', () => {
    const withStrength = {
      ...live,
      current: { ...live.current, front_squat: 315, back_squat: 275, bat_speed: 72 },
    }
    const rows = buildPlayerDevelopmentDashboard(withStrength, intelligence).percentileGroups.flatMap((group) => group.metrics)
    expect(rows.find((metric) => metric.key === 'front_squat').percentile).toBe(82)
    expect(rows.find((metric) => metric.key === 'front_squat').source).toBe('saved_assessment_percentile')
    expect(rows.find((metric) => metric.key === 'back_squat').percentile).toBeNull()
    expect(rows.find((metric) => metric.key === 'back_squat').status_label).toBe('Benchmark Not Configured')
    expect(rows.find((metric) => metric.key === 'bat_speed').percentile).toBe(76)
  })

  it('renders goal, gap, trend, status text, and grouped scale independently from color', () => {
    for (const field of ['metric.goal_display', 'metric.gap_display', 'metric.status_label', 'metric.trend']) expect(percentile).toContain(field)
    for (const tick of ['>0<', '>25<', '>50<', '>75<', '>100<']) expect(source('resources/js/features/development/components/PercentileScaleLegend.vue')).toContain(tick)
    expect(percentilePanel).toContain('PercentileCategorySection')
    expect(percentilePanel).toContain('font-size:16px')
    expect(percentile).toContain('.metric-name{font-size:12px')
  })

  it('renders strength v1 absolute relative peer confidence and descriptive body-weight states', () => {
    const strengthIntelligence = {
      ...intelligence,
      benchmark_profile: {
        ...intelligence.benchmark_profile,
        metrics: [
          ...intelligence.benchmark_profile.metrics,
          { metric_key: 'front_squat', display_name: 'Front Squat', category: 'maximum_strength', raw_value: 225, relative_value: 1.25, unit: 'lb', percentile: 72, label: 'Average', confidence: 'medium', source: 'composite', peer_group: ['15U_16U', '170_189', 'high_school'], goal: 240, gap: 15 },
          { metric_key: 'body_weight', display_name: 'Body Weight', category: 'body_context', raw_value: 180, unit: 'lb', percentile: 38, label: 'Descriptive', confidence: 'medium', source: 'fmtrx_population', peer_group: ['15U_16U', 'high_school'] },
        ],
      },
    }
    const rows = buildPlayerDevelopmentDashboard(live, strengthIntelligence).percentileGroups.flatMap((group) => group.metrics)
    const squat = rows.find((metric) => metric.key === 'front_squat')
    const weight = rows.find((metric) => metric.key === 'body_weight')
    expect(squat.display_value).toBe('225 lb')
    expect(squat.relative_display).toBe('1.25× BW')
    expect(squat.peer_group).toBe('15U_16U · 170_189 · high_school')
    expect(squat.confidence).toBe('medium')
    expect(squat.goal_display).toBe('240 lb')
    expect(squat.gap_display).toBe('15 lb')
    expect(weight.status_label).toBe('Descriptive')
    expect(percentile).toContain('relative value')
    expect(percentile).toContain('peer group')
    expect(percentile).toContain('confidence')
  })

  it('uses a fallback silhouette, protected coach actions, and read-only player mode', () => {
    expect(identity).toContain('player-photo-fallback')
    expect(actions).toContain('canAddToPlanner && !readOnly')
    expect(page).toContain(':read-only="dashboard.permissions.readOnly"')
    expect(page).toContain("access.canAccess('planner_create')")
    expect(page).toContain('canManageSubscriptions')
  })

  it('uses non-causal correlation language and supports all resilient page states', () => {
    expect(correlation).toContain('Observed associations')
    expect(correlation).toContain('do not establish causation')
    expect(correlation).toContain('Not enough connected data yet')
    for (const stateName of ['loading-state', 'error-state', 'partial-data-state', 'unauthorized-state', 'empty-player-state']) expect(page).toContain(stateName)
  })

  it('contains desktop, tablet, mobile, support-card, and print behavior', () => {
    expect(page).toContain('grid-template-columns:minmax(245px, .8fr) minmax(0, 2.8fr)')
    expect(page).toContain('review-videos')
    expect(page).toContain('reviewMetrics(dashboard,category)')
    expect(page).toContain('@media (max-width: 1260px)')
    expect(page).toContain('@media (max-width: 820px)')
    expect(page).toContain('overflow-x: hidden')
    for (const card of ['RecoverySleepCard', 'StrengthMetricsCard', 'MobilityAssessmentCard']) expect(page).toContain(card)
    expect(page).toContain('@media print')
    expect(page).toContain('print-dashboard')
  })
})

it('does not attach an older velocity ranking to a different current measurement', () => {
  const model = buildPlayerDevelopmentDashboard({current: {max_fb_velocity: 101}}, {
    benchmark_profile: {metrics: [{metric_key: 'max_fb_velocity', raw_value: 85, percentile: 54, peer_group: 'Age 18'}]}
  })
  const metric = model.percentileGroups.flatMap(group => group.metrics).find(row => row.key === 'max_fb_velocity')
  expect(metric.value).toBe(101)
  expect(metric.percentile).toBeNull()
})
it('preserves a named comparison population supplied as a string', () => {
  const model = buildPlayerDevelopmentDashboard({current: {max_fb_velocity: 101}}, {
    benchmark_profile: {metrics: [{metric_key: 'max_fb_velocity', raw_value: 101, percentile: 98, peer_group: 'Age 18'}]}
  })
  expect(model.percentileGroups.flatMap(group => group.metrics).find(row => row.key === 'max_fb_velocity').peer_group).toBe('Age 18')
})
