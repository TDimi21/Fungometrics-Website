<script setup>
import DevelopmentScoreCard from './DevelopmentScoreCard.vue'
defineProps({ compact:Boolean, scores: { type: Array, default: () => [] } })
</script>
<template>
  <section class="score-stack" :class="{compact}" data-testid="development-scores">
    <header><p>Development Scores</p><span>Backend-governed scores · 0–100</span></header>
    <DevelopmentScoreCard v-for="score in scores" :key="score.key" :score="score" />
  </section>
</template>
<style scoped>
.score-stack{display:grid;gap:7px}.score-stack header{display:flex;justify-content:space-between;align-items:flex-end;padding:0 2px 2px;color:#fff}.score-stack header p{text-transform:uppercase;font-size:11px;font-weight:900;letter-spacing:.11em}.score-stack header span{font-size:9px;color:#708797}
.compact{padding:16px;background:#071725;border:1px solid #326477;border-radius:12px}.compact header span{display:none}.compact :deep(.score-card){border:0;padding:7px 0;background:none}.compact :deep(.score-card>p),.compact :deep(.score-card ul),.compact :deep(.score-head span){display:none}.compact :deep(.score-head>div){display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px}.compact :deep(.score-head strong){font-size:18px}.compact :deep(.score-head small){font-size:10px;color:#d4e3ed}.compact :deep(.bar){height:7px}
</style>
