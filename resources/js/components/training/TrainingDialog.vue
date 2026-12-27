<script setup>
import {Dialog, DialogPanel, DialogTitle} from '@headlessui/vue'
defineProps({title:String,wide:Boolean})
const emit=defineEmits(['close'])
</script>
<template>
 <Dialog :open="true" class="training-dialog" @close="emit('close')">
  <div class="training-backdrop" aria-hidden="true" />
  <div class="training-dialog-position"><DialogPanel class="training-sheet" :class="{'training-sheet-wide':wide}">
   <header><DialogTitle as="h2">{{title}}</DialogTitle><button type="button" aria-label="Close dialog" @click="emit('close')">✕</button></header>
   <div class="training-sheet-body"><slot /></div><footer v-if="$slots.footer"><slot name="footer" /></footer>
  </DialogPanel></div>
 </Dialog>
</template>
