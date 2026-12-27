<script setup>
import {onMounted,onBeforeUnmount,ref} from 'vue'
import axios from 'axios'
import {apiBaseUrl} from '@/utils/apiTransport'
import {getAuthToken} from '@/utils/authToken'
const props=defineProps({video:{type:Object,required:true}})
const emit=defineEmits(['play'])
const element=ref(null),url=ref(''),failed=ref(false)
const controller=new AbortController()
let observer, active=true
async function load(){
 try {
  const token=getAuthToken()
  const response=await axios.get(`${apiBaseUrl}player-videos/${props.video.id}/thumbnail`,{withCredentials:true,headers:token?{Authorization:`Bearer ${token}`}:{},responseType:'blob',signal:controller.signal,timeout:30000})
  if(active)url.value=URL.createObjectURL(response.data)
 }catch{if(active)failed.value=true}
}
function imageError(){if(url.value)URL.revokeObjectURL(url.value);url.value='';failed.value=true}
onMounted(()=>{
 if(typeof IntersectionObserver==='undefined'){load();return}
 observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();load()}},{rootMargin:'150px'})
 observer.observe(element.value)
})
onBeforeUnmount(()=>{active=false;controller.abort();observer?.disconnect();if(url.value)URL.revokeObjectURL(url.value)})
</script>
<template>
 <button ref="element" type="button" class="video-thumbnail" :aria-label="`Play ${video.title} for ${video.player_name || 'player'}`" @click="emit('play',video)">
  <img v-if="url" :src="url" alt="" @error="imageError">
  <span v-else class="thumbnail-fallback">{{failed?'Preview unavailable':'Loading preview…'}}</span>
  <span class="thumbnail-play" aria-hidden="true">▶</span>
  <span class="thumbnail-category">{{video.category}}</span>
 </button>
</template>
<style scoped>
.video-thumbnail{position:relative;display:block;width:100%;aspect-ratio:16/9;padding:0!important;margin:0!important;border:0!important;border-radius:12px 12px 0 0!important;overflow:hidden;background:#172a45!important;color:white;cursor:pointer}
.video-thumbnail img{width:100%;height:100%;object-fit:cover}
.thumbnail-play{position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:50px;height:50px;border-radius:50%;background:#071322b8;border:1px solid #ffffff80;font-size:20px;padding-left:3px}
.thumbnail-category{position:absolute;left:12px;bottom:12px;padding:4px 8px;background:#071322d9;border-radius:5px;text-transform:capitalize;font-size:11px}
.thumbnail-fallback{position:absolute;left:10px;right:10px;top:16px;color:#cbd5e1;font-size:12px}
.video-thumbnail:focus-visible{outline:3px solid #8ac7ff;outline-offset:3px}
</style>
