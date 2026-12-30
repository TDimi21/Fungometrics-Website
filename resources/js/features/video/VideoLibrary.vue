<script setup>
import {apiBaseUrl} from '@/utils/apiTransport.js'
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import axios from 'axios'
import {readVideoDuration} from './videoDuration.js'
import {initialLibraryPlayer} from './librarySelection'
import VideoThumbnail from './VideoThumbnail.vue'
import TrainingDialog from '@/components/training/TrainingDialog.vue'
import '@/components/training/training-theme.css'
import Layout from '@/layout/Layout.vue'
import {useAxiosAuth} from '@/composables/axios-auth'
import {getAuthToken} from '@/utils/authToken'
const props=defineProps({embedded:Boolean,initialPlayerId:String,startUploadCategory:String})
const emit=defineEmits(['uploaded'])
const {axiosGet,axiosPost,axiosDelete}=useAxiosAuth()
const context=ref(null),playerId=ref(''),uploadPlayerId=ref(''),teamId=ref(''),videos=ref([]),nextPage=ref(null)
const uploadTarget=ref('')
const title=ref(''),category=ref('pitching'),notes=ref(''),file=ref(null),fileInput=ref(null),uploadOpen=ref(false),uploadError=ref(''),uploadStage=ref('')
const loading=ref(false),busy=ref(false),error=ref(''),success=ref(''),progress=ref(0),playing=ref(null),mediaUrl=ref(''),playbackError=ref(''),selectedTarget=ref({})
let generation=0,mediaGeneration=0,mediaController
const uploadPlayer=computed(()=>context.value?.players.find(p=>p.id===uploadPlayerId.value))
const targets=computed(()=>[
 ...(context.value?.teams || []).map(t=>({key:`team:${t.id}`,label:`Team: ${t.name} (all current coaches)`,team_id:t.id})),
 ...(context.value?.coaches || []).map(c=>({key:`coach:${c.team_id}:${c.id}`,label:`Coach: ${c.name} — ${context.value?.teams.find(t=>t.id===c.team_id)?.name || ''}`,team_id:c.team_id,coach_id:c.id})),
])
const message=e=>e?.response?.status===413?'The server rejected this upload because of its upload-size limit. Videos up to 100 MB are supported once the server limit is updated. Your selected video has been kept; please retry after the server is updated.':Object.values(e?.response?.data?.errors || {}).flat().join(' ') || e?.response?.data?.message || e?.message || 'Request failed. Please retry.'
const authHeaders=()=>{const token=getAuthToken();return token?{Authorization:`Bearer ${token}`}:{}}
function closeVideo(){mediaGeneration++;mediaController?.abort();playing.value=null;playbackError.value='';if(mediaUrl.value)URL.revokeObjectURL(mediaUrl.value);mediaUrl.value=''}
async function initialize(){
 error.value=''
 try{context.value=(await axiosGet('player-videos/context')).data;const chosen=initialLibraryPlayer(context.value,props.initialPlayerId);uploadPlayerId.value=chosen.upload;playerId.value=chosen.filter;await load();if(props.startUploadCategory)openUpload()}
 catch(e){context.value=null;error.value=message(e)}
}
async function load(page=1){
 const request=++generation
 loading.value=true;error.value=''
 if(page===1){videos.value=[];nextPage.value=null}
 try{
  const response=(await axiosGet('player-videos',{...(playerId.value?{player_id:playerId.value}:{}),page})).data
  if(request!==generation)return
  videos.value=page===1?response.data:[...videos.value,...response.data]
  nextPage.value=response.next_page
 }catch(e){if(request===generation)error.value=message(e)}
 finally{if(request===generation)loading.value=false}
}
watch(playerId,()=>{closeVideo();if(context.value)load()})
watch(uploadPlayerId,()=>{teamId.value=uploadPlayer.value?.team_ids[0] || '';uploadError.value=''})
function openUpload(){
 closeVideo();uploadTarget.value='';uploadError.value='';success.value='';file.value=null;title.value='';notes.value='';category.value=['pitching','hitting'].includes(props.startUploadCategory)?props.startUploadCategory:'pitching';progress.value=0
 uploadPlayerId.value=playerId.value || context.value?.players[0]?.id || ''
 teamId.value=uploadPlayer.value?.team_ids[0] || '';uploadOpen.value=true
}
function closeUpload(){if(!busy.value)uploadOpen.value=false}
async function upload(){
 if(busy.value)return
 if(!uploadPlayerId.value || !file.value || !title.value.trim()){uploadError.value='Choose a player, video and title.';return}
 if(context.value.role==='coach' && !teamId.value){uploadError.value='Choose the player’s team.';return}
 if(file.value.size>context.value.max_upload_bytes){uploadError.value='Choose a video smaller than 100 MB.';return}
 busy.value=true;uploadError.value='';progress.value=0;uploadStage.value='Checking clip length…'
 const data=new FormData()
 for(const [key,value] of Object.entries({player_id:uploadPlayerId.value,title:title.value.trim(),category:category.value,notes:notes.value,video:file.value}))data.append(key,value)
 if(context.value.role==='coach')data.append('team_id',teamId.value)
 const recipient=context.value.role==='player'?targets.value.find(t=>t.key===uploadTarget.value):null
 if(recipient){data.append('share_team_id',recipient.team_id);if(recipient.coach_id)data.append('share_coach_id',recipient.coach_id)}
 try{
  await readVideoDuration(file.value);uploadStage.value='Uploading video…'
  await axios.post(apiBaseUrl+'player-videos',data,{withCredentials:true,headers:authHeaders(),timeout:300000,onUploadProgress:event=>{if(event.total)progress.value=Math.round(event.loaded*100/event.total);if(progress.value===100)uploadStage.value='Finishing upload…'}})
  success.value=recipient?`Video uploaded and shared with ${recipient.label}.`:`Video uploaded for ${uploadPlayer.value?.name || 'the player'}.`
  file.value=null;uploadOpen.value=false
  if(playerId.value && playerId.value!==uploadPlayerId.value)playerId.value=uploadPlayerId.value
  else await load()
  emit('uploaded')
 }catch(e){uploadError.value=message(e)}
 finally{busy.value=false}
}
async function play(video){
 closeVideo();const request=mediaGeneration;playing.value=video;mediaController=new AbortController()
 try{
  const response=await axios.get(apiBaseUrl+`player-videos/${video.id}/content`,{withCredentials:true,headers:authHeaders(),responseType:'blob',signal:mediaController.signal,timeout:300000})
  if(request===mediaGeneration)mediaUrl.value=URL.createObjectURL(response.data)
 }catch{if(request===mediaGeneration)playbackError.value='Video could not be played. Close this window and refresh the library to check your access.'}
}
async function mutate(action){busy.value=true;error.value='';try{await action();await load()}catch(e){error.value=message(e)}finally{busy.value=false}}
function share(video){const target=targets.value.find(t=>t.key===selectedTarget.value[video.id]);if(target)return mutate(()=>axiosPost(`player-videos/${video.id}/shares`,{team_id:target.team_id,coach_id:target.coach_id || null}))}
function remove(video){if(!window.confirm(`Delete “${video.title}” from this player's library? This cannot be undone.`))return;closeVideo();return mutate(()=>axiosDelete('player-videos/',video.id))}
onMounted(initialize)
onBeforeUnmount(()=>{generation++;closeVideo()})
</script>
<template>
 <component :is="embedded ? 'div' : Layout"><main class="library" :class="{embedded}">
  <header class="library-heading"><div><h1>Video Library</h1><p>Browse your uploaded clips and videos shared with you.</p></div><button class="primary" :disabled="busy || !context?.players.length" @click="openUpload">＋ Add Player Video</button></header>
  <p v-if="success" role="status" class="success">{{success}}</p>
  <p v-if="error" role="alert" class="error">{{error}} <button :disabled="busy || loading" @click="context?load():initialize()">Retry</button></p>
  <div v-if="context" class="library-filters"><label v-if="context.role==='coach' && !embedded">Player<select v-model="playerId" :disabled="busy"><option value="">All players</option><option v-for="p in context.players" :key="p.id" :value="p.id">{{p.name}}</option></select></label><button :disabled="loading || busy" @click="load()">Refresh videos</button><span>{{videos.length}} videos shown</span></div>
  <p v-if="loading" role="status">Loading library…</p>
  <section v-if="context && !loading && !error && !videos.length" class="empty-state"><h2>No videos yet</h2><p>{{context.players.length?'Add a player video to get started. Videos shared with you will appear here too.':'Add players to your roster before uploading a player video.'}}</p><button v-if="context.players.length" class="primary" @click="openUpload">＋ Add Player Video</button></section>
  <div class="video-grid">
   <article v-for="video in videos" :key="video.id" class="video-card">
    <VideoThumbnail :video="video" @play="play" />
    <div class="video-card-body"><h2>{{video.title}}</h2><p class="player-name">{{video.player_name || context?.players.find(p=>p.id===video.player_id)?.name || 'Player'}}</p><p class="hint">{{video.category}} · {{video.created_at?.slice(0,10)}} · {{(video.bytes/1048576).toFixed(1)}} MB</p><p v-if="video.notes" class="clip-notes">{{video.notes}}</p>
     <div class="video-actions"><button :disabled="busy" @click="play(video)">Watch video</button><button v-if="video.can_delete" :disabled="busy" @click="remove(video)">Delete</button></div>
     <details v-if="video.can_manage_sharing" class="sharing"><summary>{{video.shares.length?'Manage sharing':'Private · Share video'}}</summary><p v-for="grant in video.shares" :key="grant.id">{{grant.coach_id?'Coach':'Team'}}: {{grant.name}} <button :disabled="busy" @click="mutate(()=>axiosDelete(`player-videos/${video.id}/shares/`,grant.id))">Remove access</button></p><label>Share this video<select v-model="selectedTarget[video.id]" :disabled="busy"><option value="">Choose team or coach</option><option v-for="target in targets" :key="target.key" :value="target.key">{{target.label}}</option></select></label><button :disabled="busy || !selectedTarget[video.id]" @click="share(video)">Grant access</button><p class="hint">Team sharing includes current coaches, not teammates. Remove both team and individual shares to revoke a coach completely.</p></details>
    </div>
   </article>
  </div>
  <button v-if="nextPage" :disabled="loading || busy" @click="load(nextPage)">Load more videos</button>
  <TrainingDialog v-if="uploadOpen" title="Add Player Video" wide @close="closeUpload">
   <form id="player-video-upload" class="video-upload-form" @submit.prevent="upload">
    <p v-if="uploadError" role="alert" class="error">{{uploadError}}</p>
    <div class="training-fields"><label>Player<select v-model="uploadPlayerId" :disabled="busy || context.role==='player' || (embedded && !!initialPlayerId)" required><option value="" disabled>Choose a player</option><option v-for="p in context.players" :key="p.id" :value="p.id">{{p.name}}</option></select></label><label v-if="context.role==='coach'">Team<select v-model="teamId" :disabled="busy" required><option v-for="id in uploadPlayer?.team_ids || []" :key="id" :value="id">{{context.teams.find(t=>t.id===id)?.name}}</option></select></label></div>
    <label v-if="context.role==='player'">Send to<select v-model="uploadTarget" :disabled="busy"><option value="">Keep private — share later</option><option v-for="target in targets" :key="target.key" :value="target.key">{{target.label}}</option></select></label>
    <label>Title<input v-model="title" maxlength="120" required :disabled="busy" placeholder="e.g. Bullpen mechanics"></label>
    <label>Category<select v-model="category" :disabled="busy"><option v-for="kind in ['pitching','hitting','fielding','other']" :key="kind">{{kind}}</option></select></label>
    <label>Notes<textarea v-model="notes" maxlength="2000" :disabled="busy" rows="3" /></label>
    <label>Video<input ref="fileInput" type="file" accept="video/mp4,video/quicktime,video/webm" required :disabled="busy" @change="file=$event.target.files[0] || null"></label>
    <p v-if="file" class="hint">{{file.name}} · {{(file.size/1048576).toFixed(1)}} MB</p>
    <aside class="upload-guidance" aria-label="Video upload requirements"><strong>15 seconds maximum per video</strong><p>Longer clips cannot be uploaded. Trim your clip to 15 seconds or less in your phone’s Photos or Gallery app first.</p><p>Original quality is preserved, including 1080p HD and 4K phone recordings, up to 100 MB per clip. Videos are not downscaled or compressed during upload.</p><p>MP4, MOV and WebM are accepted. H.264 MP4 offers the widest playback compatibility; HEVC/HDR playback depends on the device and browser.</p></aside><p class="hint">Each player’s library holds up to 50 clips or 2 GB.</p>
    <p class="hint">{{context.role==='coach'?'The clip will be attached to this player and shared with you. The player controls further sharing.':'Choose a coach or team to share this upload immediately, or keep it private. Shared videos appear in their web and app library.'}}</p>
    <div v-if="busy" role="status"><p>{{uploadStage}} {{progress}}%</p><progress :value="progress" max="100" aria-label="Video upload progress" /></div>
   </form>
   <template #footer><button :disabled="busy" @click="closeUpload">Cancel</button><button form="player-video-upload" type="submit" class="training-primary" :disabled="busy || !file || !title.trim() || !uploadPlayerId">{{busy?'Uploading…':'Upload video'}}</button></template>
  </TrainingDialog>
  <TrainingDialog v-if="playing" :title="playing.title" wide @close="closeVideo">
   <p>{{playing.player_name}}</p><p v-if="playbackError" role="alert" class="error">{{playbackError}}</p><video v-else-if="mediaUrl" class="video-player" :src="mediaUrl" controls playsinline preload="metadata" @error="playbackError='This format cannot play in this browser. Try an H.264 MP4.'"/><p v-else role="status">Loading video…</p>
   <template #footer><button @click="closeVideo">Close video</button></template>
  </TrainingDialog>
 </main></component>
</template>
<style scoped>
.library{max-width:1400px;margin:auto;padding:24px;color:var(--app-text,#fff)}
.library-heading{display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap}.library h1{font-size:30px;font-weight:800}.library p{margin:10px 0}.library-heading p,.hint,.library-filters>span{font-size:13px;color:var(--app-text-soft,#bdc9da)}
.library-filters{display:flex;align-items:end;gap:16px;flex-wrap:wrap;margin:24px 0}.library-filters label{min-width:230px}.library label{display:block;margin:12px 0}.library select{display:block;width:100%;padding:10px;border:1px solid var(--app-border,#40516b);color:var(--app-text,#fff);background:var(--app-surface,#101c35);border-radius:8px}
.library button{padding:10px 16px;background:var(--app-surface-soft,#204a7d);color:var(--app-text,#fff);border:1px solid var(--app-border,#40516b);border-radius:8px;min-height:44px;cursor:pointer}.library button.primary{background:var(--training-accent,#c00000);color:white}.library button:disabled{opacity:.5;cursor:default}.library :is(button,select):focus-visible{outline:2px solid #8ac7ff;outline-offset:3px}
.video-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.video-card{min-width:0;background:var(--app-surface,#101c35);border:1px solid var(--app-border,#40516b);border-radius:12px;overflow:hidden}.video-card-body{padding:16px}.video-card h2{font-size:18px;font-weight:700;overflow-wrap:anywhere}.player-name{font-weight:600}.clip-notes{font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}.video-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}.sharing{margin-top:14px;font-size:13px}.sharing summary{cursor:pointer;padding:10px 0}.sharing select{max-width:100%}.empty-state{padding:48px 20px;text-align:center;border:1px dashed var(--app-border,#40516b);border-radius:12px}.empty-state h2{font-size:22px;font-weight:700}
.upload-guidance{padding:16px;border:1px solid #d6a347;border-radius:10px;background:#30291d;color:#fff0ce}.upload-guidance p{margin:8px 0 0;line-height:1.5}.library.embedded{max-width:none;margin:0;padding:0}.error{padding:12px;background:var(--training-danger-bg,#5d2030);color:var(--training-danger,#ffb4b4);border-radius:8px}.success{padding:12px;background:var(--training-success-bg,#10352c);color:var(--training-success,#72e0ad);border-radius:8px}.video-upload-form>label{display:block;margin:14px 0}.video-upload-form progress{width:100%;accent-color:var(--training-accent)}.video-player{display:block;width:100%;max-height:65vh;margin-top:12px;background:#000}
@media(max-width:1000px){.video-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:600px){.library{padding:14px}.video-grid{grid-template-columns:minmax(0,1fr)}.library-heading>button,.library-filters label{width:100%}}
</style>
