<script setup>
import {computed, onMounted, onBeforeUnmount, ref, watch} from 'vue'
import axios from 'axios'
import {useAxiosAuth} from '@/composables/axios-auth'
import {apiBaseUrl} from '@/utils/apiTransport'
import {getAuthToken} from '@/utils/authToken'
import VideoThumbnail from '@/features/video/VideoThumbnail.vue'
const props=defineProps({playerId:{type:String,required:true},category:{type:String,required:true}})
const {axiosGet}=useAxiosAuth()
const clips=ref([]),selectedId=ref(''),nextPage=ref(null),loading=ref(false),error=ref('')
const mediaUrl=ref(''),playing=ref(false),playError=ref('')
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
  if(!selectedId.value)selectedId.value=clips.value[0]?.id || ''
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
onMounted(()=>load())
onBeforeUnmount(()=>{active=false;stop()})
</script>
<template>
 <section class="development-video no-print" :aria-label="heading">
  <header><h2>{{heading}}</h2><button type="button" :disabled="loading" @click="load()">Refresh</button></header>
  <p v-if="error" role="alert">{{error}}</p>
  <p v-if="loading" role="status">Loading videos…</p>
  <template v-if="selected">
   <label>Choose clip<select v-model="selectedId"><option v-for="clip in clips" :key="clip.id" :value="clip.id">{{clip.title}} · {{clip.created_at?.slice(0,10)}}</option></select></label>
   <p v-if="playError" role="alert">{{playError}} <button type="button" @click="play">Retry playback</button></p>
   <video v-else-if="mediaUrl" :key="selectedId" :src="mediaUrl" :aria-label="selected.title" controls playsinline preload="metadata" @error="playError='This format cannot play in this browser. Try an H.264 MP4 clip.'" />
   <p v-else-if="playing" role="status">Loading video…</p>
   <VideoThumbnail v-else :key="selectedId" :video="selected" @play="play" />
   <p v-if="selected.notes">{{selected.notes}}</p>
  </template>
  <p v-else-if="!loading && !error">No {{category}} videos uploaded or shared with you for this player yet.</p>
  <button v-if="nextPage" type="button" :disabled="loading" @click="load(nextPage)">Load more clips</button>
  <RouterLink to="/player-videos">Open Video Library</RouterLink>
 </section>
</template>
<style scoped>
.development-video{padding:12px;border:1px solid #294b60;border-radius:9px;background:#081b28;color:#edf5fa;min-width:0}
header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}h2{margin:0;font-size:14px}button{padding:6px 8px;border:1px solid #345365;border-radius:6px;background:#102b3c;color:#c4d7e1;cursor:pointer;font-size:11px}button:disabled{opacity:.5}
label{display:block;font-size:11px;color:#c4d7e1}select{display:block;width:100%;min-width:0;margin:5px 0 10px;padding:8px;border:1px solid #345365;border-radius:6px;background:#06131f;color:#edf5fa;font-size:12px}
video{display:block;width:100%;max-height:350px;background:#000;border-radius:8px}p{font-size:12px;line-height:1.5;color:#c4d7e1}a{display:block;margin-top:10px;font-size:12px;color:#6fcafa}
</style>
