<script setup>
import {computed, onMounted, onBeforeUnmount, ref, watch} from 'vue'
import axios from 'axios'
import {useAxiosAuth} from '@/composables/axios-auth'
import {apiBaseUrl} from '@/utils/apiTransport'
import {getAuthToken} from '@/utils/authToken'
import VideoThumbnail from '@/features/video/VideoThumbnail.vue'
import TrainingDialog from '@/components/training/TrainingDialog.vue'
import '@/components/training/training-theme.css'
const props=defineProps({playerId:{type:String,required:true},category:{type:String,required:true},comparison:Boolean,initialVideoId:String})
const emit=defineEmits(['upload','review'])
const {axiosGet}=useAxiosAuth()
const clips=ref([]),selectedId=ref(''),nextPage=ref(null),loading=ref(false),error=ref('')
const mediaUrl=ref(''),playing=ref(false),playError=ref(''),comparing=ref(false),speed=ref(1),videoElement=ref(null)
const selected=computed(()=>clips.value.find(clip=>clip.id===selectedId.value))
const heading=computed(()=>props.category==='pitching'?'Pitching video':'Hitting video')
let active=true,mediaGeneration=0,mediaController
function stop(){mediaGeneration++;mediaController?.abort();playing.value=false;playError.value='';if(mediaUrl.value)URL.revokeObjectURL(mediaUrl.value);mediaUrl.value=''}
async function load(page=1){
 if(loading.value)return
 loading.value=true;error.value=''
 if(page===1){stop();clips.value=[];selectedId.value='';nextPage.value=null}
 try{
  const response=(await axiosGet('player-videos',{player_id:props.playerId,category:props.category,page})).data
  if(!active)return
  clips.value=page===1?response.data:[...clips.value,...response.data]
  nextPage.value=response.next_page
  if(!selectedId.value)selectedId.value=clips.value.find(clip=>clip.id===props.initialVideoId)?.id || clips.value[props.comparison && clips.value.length>1?1:0]?.id || ''
 }catch{if(active)error.value='Could not load videos. Please retry.'}
 finally{if(active)loading.value=false}
}
async function play(){
 if(!selected.value)return
 stop();playing.value=true;const generation=mediaGeneration;mediaController=new AbortController()
 try{
  const token=getAuthToken()
  const response=await axios.get(`${apiBaseUrl}player-videos/${selected.value.id}/content`,{withCredentials:true,headers:token?{Authorization:`Bearer ${token}`}:{},responseType:'blob',signal:mediaController.signal,timeout:300000})
  if(active && generation===mediaGeneration)mediaUrl.value=URL.createObjectURL(response.data)
 }catch{if(active && generation===mediaGeneration)playError.value='Unable to play this video. Refresh to check your access and try again.'}
}
watch(selectedId,stop)
function refreshOnReturn(){if(document.visibilityState==='visible' && !playing.value)load()}
function applySpeed(){if(videoElement.value)videoElement.value.playbackRate=Number(speed.value)}
onMounted(()=>{load();window.addEventListener('focus',refreshOnReturn)})
onBeforeUnmount(()=>{active=false;stop();window.removeEventListener('focus',refreshOnReturn)})
</script>
<template>
 <section class="development-video no-print" :aria-label="heading">
  <header><h2>{{comparison?'Compare clip':heading}}</h2><button type="button" :disabled="loading" @click="load()">Refresh</button></header>
  <p v-if="error" role="alert">{{error}}</p>
  <p v-if="loading" role="status">Loading videos…</p>
  <template v-if="selected">
   <label>Choose clip<select v-model="selectedId"><option v-for="clip in clips" :key="clip.id" :value="clip.id">{{clip.title}} · {{clip.created_at?.slice(0,10)}}</option></select></label>
   <p v-if="playError" role="alert">{{playError}} <button type="button" @click="play">Retry playback</button></p>
   <video ref="videoElement" v-else-if="mediaUrl" @loadedmetadata="applySpeed" :key="selectedId" :src="mediaUrl" :aria-label="selected.title" controls playsinline preload="metadata" @error="playError='This format cannot play in this browser. Try an H.264 MP4 clip.'" />
   <p v-else-if="playing" role="status">Loading video…</p>
   <VideoThumbnail v-else :key="selectedId" :video="selected" @play="play" />
   <label v-if="mediaUrl">Playback speed<select v-model.number="speed" @change="applySpeed"><option :value="0.5">0.5×</option><option :value="1">1×</option><option :value="2">2×</option></select></label>
   <p v-if="selected.notes">{{selected.notes}}</p>
  </template>
  <p v-else-if="!loading && !error">No {{category}} videos uploaded or shared with you for this player yet.</p>
  <button v-if="nextPage" type="button" :disabled="loading" @click="load(nextPage)">Load more clips</button>
  <div v-if="!comparison" class="video-tools">
    <button type="button" class="upload-video" @click="emit('upload',category)">↑ Upload {{category==='hitting'?'Hitting':'Pitching'}} Video</button>
    <button type="button" :disabled="!selected" :aria-expanded="comparing" @click="stop();comparing=true">{{comparing?'Close comparison':'Compare'}}</button>
    <button type="button" @click="emit('review',category)">{{category==='hitting'?'Hitting':'Pitching'}} metrics</button>
  </div>
  <TrainingDialog v-if="comparing && !comparison" :title="`Compare ${category} videos`" wide @close="comparing=false">
    <p>Choose two clips. Use each player’s controls to review at your own pace.</p>
    <div class="video-comparison"><PlayerDevelopmentVideo :player-id="playerId" :category="category" :initial-video-id="selectedId" comparison /><PlayerDevelopmentVideo :player-id="playerId" :category="category" comparison /></div>
    <template #footer><button type="button" @click="comparing=false">Close comparison</button></template>
  </TrainingDialog>
 </section>
</template>
<style scoped>
.development-video{padding:12px;border:1px solid #294b60;border-radius:9px;background:#081b28;color:#edf5fa;min-width:0}
header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}h2{margin:0;font-size:14px}button{padding:6px 8px;border:1px solid #345365;border-radius:6px;background:#102b3c;color:#c4d7e1;cursor:pointer;font-size:11px}button:disabled{opacity:.5}
label{display:block;font-size:11px;color:#c4d7e1}select{display:block;width:100%;min-width:0;margin:5px 0 10px;padding:8px;border:1px solid #345365;border-radius:6px;background:#06131f;color:#edf5fa;font-size:12px}
video{display:block;width:100%;max-height:350px;background:#000;border-radius:8px}p{font-size:12px;line-height:1.5;color:#c4d7e1}a{display:block;margin-top:10px;font-size:12px;color:#6fcafa}
.development-video{border-color:#428395;border-radius:12px;background:linear-gradient(145deg,#0b2230,#06131f)}h2{text-transform:uppercase;font-weight:850}.video-tools{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}.video-tools button{flex:1;min-height:35px;white-space:nowrap}.video-tools .upload-video{background:#a51a30;border-color:#ff3553;color:white}.video-comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}@media(max-width:680px){.video-comparison{grid-template-columns:1fr}}
</style>
