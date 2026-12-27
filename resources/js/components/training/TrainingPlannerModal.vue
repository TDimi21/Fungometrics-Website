<script setup>
import {ref, watch, nextTick, onUnmounted} from 'vue'
import {Dialog, DialogPanel, DialogTitle} from '@headlessui/vue'
import TrainingDialog from './TrainingDialog.vue'
import './training-theme.css'
const props = defineProps({title: String, context: String, busy: Boolean, confirmClose: Boolean, pageKey: [String, Number]})
const emit = defineEmits(['close'])
const returnFocus = typeof document === 'undefined' ? null : document.activeElement
onUnmounted(() => {
  nextTick(() => requestAnimationFrame(() => {
    if (returnFocus?.isConnected) returnFocus.focus({preventScroll: true})
  }))
})
const closing = ref(false), body = ref(null), closeButton = ref(null)
function requestClose() {
  if (props.busy) return
  if (props.confirmClose) closing.value = true
  else emit('close')
}
watch(() => props.pageKey, async () => {await nextTick(); body.value?.scrollTo({top: 0})})
</script>
<template>
  <Dialog :open="true" :initial-focus="closeButton" class="training-planner-modal" @close="requestClose">
    <div class="planner-modal-backdrop" aria-hidden="true" />
    <div class="planner-modal-position">
      <DialogPanel class="planner-modal-panel">
        <header class="planner-modal-header">
          <div><DialogTitle as="h2">{{title}}</DialogTitle><p v-if="context">{{context}}</p></div>
          <button ref="closeButton" type="button" :disabled="busy" aria-label="Close training planner" @click="requestClose">✕</button>
        </header>
        <div ref="body" class="planner-modal-body"><slot /></div>
        <TrainingDialog v-if="closing" title="Close training planner?" @close="closing=false">
          <p>Any changes you haven’t saved will be lost. Saved workouts and published assignments will remain available.</p>
          <template #footer><button type="button" @click="closing=false">Keep editing</button><button type="button" class="training-primary" @click="emit('close')">Close planner</button></template>
        </TrainingDialog>
      </DialogPanel>
    </div>
  </Dialog>
</template>
<style>
.training-planner-modal{position:fixed;inset:0;z-index:150;color:var(--app-text,#f8fafc);font-family:Inter,Arial,sans-serif}
.planner-modal-backdrop{position:fixed;inset:0;background:#020617b8;backdrop-filter:blur(4px)}
.planner-modal-position{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px}
.planner-modal-panel{display:flex;flex-direction:column;width:min(1480px,100%);height:calc(100dvh - 48px);min-height:0;overflow:hidden;background:var(--app-bg,#060b14);border:1px solid var(--app-border,#ffffff1f);border-radius:20px;box-shadow:0 24px 80px #0008}
.planner-modal-header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex:none;padding:16px 24px;background:var(--app-surface,#0a1020);border-bottom:1px solid var(--app-border,#ffffff1f)}
.planner-modal-header h2{font-size:20px;font-weight:700;margin:0;color:var(--app-text,#f8fafc)}
.planner-modal-header p{font-size:12px;color:var(--app-text-soft,#b9bec7);margin:4px 0 0}
.planner-modal-header button{width:44px;min-height:44px;flex:none;background:var(--app-surface-soft,#111827);color:var(--app-text,#f8fafc);border:1px solid var(--app-border,#ffffff1f);border-radius:10px;cursor:pointer}
.planner-modal-header button:focus-visible{outline:3px solid var(--training-link);outline-offset:2px}
.planner-modal-header button:disabled{opacity:.45;cursor:wait}
.planner-modal-body{overflow:auto;overscroll-behavior:contain;min-height:0;flex:1;padding:8px;scrollbar-gutter:stable}
.planner-modal-body .assign-flow{max-width:none;margin:0;border-radius:0}
.planner-modal-body .training-workspace{padding:16px}
@media(max-width:760px){.planner-modal-position{padding:0}.planner-modal-panel{width:100%;height:100dvh;border:0;border-radius:0}.planner-modal-header{padding:calc(12px + env(safe-area-inset-top)) 16px 12px}.planner-modal-header h2{font-size:18px}.planner-modal-body{padding:0 0 env(safe-area-inset-bottom)}.planner-modal-body .training-workspace{padding:8px}}
</style>
