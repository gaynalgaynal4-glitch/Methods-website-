const $=id=>document.getElementById(id);
let connected=false, selectedFile=null;
async function api(url,options={}){const r=await fetch(url,{credentials:'same-origin',...options});const type=r.headers.get('content-type')||'';if(!r.ok){let msg=`Request failed (${r.status})`;if(type.includes('json')){const j=await r.json();msg=j.error||msg}else msg=(await r.text()).slice(0,250)||msg;throw new Error(msg)}return type.includes('json')?r.json():r}
function setMessage(id,text,kind=''){const e=$(id);e.textContent=text;e.className='message '+kind}
function progress(label,pct){$('progressWrap').hidden=false;$('progressLabel').textContent=label;$('progressPct').textContent=Math.round(pct)+'%';$('progressBar').style.width=pct+'%'}
async function refreshAuth(){const j=await api('/api/auth/me');connected=j.connected;$('authPanel').style.display=connected?'none':'block';$('processBtn').disabled=!connected||!selectedFile}
$('connectBtn').onclick=async()=>{const b=$('connectBtn');b.disabled=true;setMessage('authMsg','Preparing secure login pairing…');try{const j=await api('/api/auth/extension/start',{method:'POST'});window.__TQ_PAIRING_NONCE__=j.nonce;document.documentElement.dataset.tqPairingNonce=j.nonce;setMessage('authMsg','Pairing ready for 5 minutes. Open the TikQuick Companion extension, choose “Capture login”, then sign in on TikQuick. This page will update automatically.','success');b.textContent='Waiting for TikQuick login…';const stopAt=Date.now()+5*60*1000;const poll=setInterval(async()=>{try{await refreshAuth();if(connected){clearInterval(poll);delete document.documentElement.dataset.tqPairingNonce;setMessage('authMsg','TikQuick account connected successfully.','success')}else if(Date.now()>stopAt){clearInterval(poll);delete document.documentElement.dataset.tqPairingNonce;b.disabled=false;b.textContent='Start TikQuick login';setMessage('authMsg','Pairing expired. Start again.','error')}}catch{}},2000);}catch(e){setMessage('authMsg',e.message,'error');b.disabled=false}};
$('logoutBtn').onclick=async()=>{try{await api('/api/auth/logout',{method:'POST'})}catch{}connected=false;await refreshAuth();setMessage('authMsg','Disconnected.')};
$('videoFile').onchange=e=>{selectedFile=e.target.files[0]||null;$('fileTitle').textContent=selectedFile?selectedFile.name:'Choose a video';$('fileMeta').textContent=selectedFile?`${(selectedFile.size/1024/1024).toFixed(1)} MB`:'MP4, MOV, MKV, WebM and supported formats';$('processBtn').disabled=!connected||!selectedFile};
async function loadMethods(){try{const j=await api('/api/methods');$('methodSelect').innerHTML='';for(const m of j.methods){const o=document.createElement('option');o.value=m.id;o.textContent=m.name;$('methodSelect').append(o)}}catch{}}
async function status(){try{const j=await api('/api/server-status');if(j.online){$('serverState').textContent=`Server online · ${j.server_location||'TikQuick'}`;$('serverState').classList.add('online')}else $('serverState').textContent='Server unavailable'}catch{$('serverState').textContent='Server status unknown'}}
function xhrUpload(url,form,onProgress){return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('POST',url);x.withCredentials=true;x.upload.onprogress=e=>{if(e.lengthComputable)onProgress(e.loaded/e.total*100)};x.onload=()=>{if(x.status>=200&&x.status<300){resolve(x.response)}else{try{const j=JSON.parse(x.responseText);reject(new Error(j.error||`HTTP ${x.status}`))}catch{reject(new Error(`HTTP ${x.status}: ${x.responseText.slice(0,200)}`))}}};x.onerror=()=>reject(new Error('Network error'));x.responseType='blob';x.send(form)})}
$('processBtn').onclick=async()=>{if(!selectedFile||!connected)return;const btn=$('processBtn');btn.disabled=true;setMessage('processMsg','');try{
  const method=$('methodSelect').value;
  // Match extension flow: ordinary multipart for files up to 20 MiB.
  if(selectedFile.size<=20*1024*1024){
    const fd=new FormData();fd.append('video',selectedFile,selectedFile.name);fd.append('method',method);
    progress('Uploading / processing',0);
    const blob=await xhrUpload('/api/process',fd,p=>progress('Uploading',p));
    progress('Completed',100);downloadBlob(blob,selectedFile.name);setMessage('processMsg','Processing completed. Your file download has started.','success');
  } else {
    const chunkSize=20*1024*1024,totalChunks=Math.ceil(selectedFile.size/chunkSize);
    const init=await api('/api/upload/init',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filename:selectedFile.name,total_size:selectedFile.size,total_chunks:totalChunks,method})});
    if(!init.job_id||!init.job_otu)throw new Error('TikQuick upload init did not return job_id and job_otu.');
    for(let i=0;i<totalChunks;i++){
      const chunk=selectedFile.slice(i*chunkSize,Math.min((i+1)*chunkSize,selectedFile.size));
      const r=await fetch(`/api/upload/chunk?job_id=${encodeURIComponent(init.job_id)}&job_otu=${encodeURIComponent(init.job_otu)}&chunk_index=${i}`,{method:'POST',body:chunk,credentials:'same-origin'});
      if(!r.ok){let msg=`Chunk ${i+1} failed (${r.status})`;try{msg=(await r.json()).error||msg}catch{}throw new Error(msg)}
      progress(`Uploading chunk ${i+1}/${totalChunks}`,((i+1)/totalChunks)*85);
    }
    progress('TikQuick is processing your video',90);
    const r=await fetch(`/api/upload/complete?job_id=${encodeURIComponent(init.job_id)}&job_otu=${encodeURIComponent(init.job_otu)}`,{method:'POST',credentials:'same-origin'});
    if(!r.ok){let msg=`Processing failed (${r.status})`;try{msg=(await r.json()).error||msg}catch{}throw new Error(msg)}
    const blob=await r.blob();progress('Completed',100);downloadBlob(blob,selectedFile.name);setMessage('processMsg','Processing completed. Your file download has started.','success');
  }
}catch(e){setMessage('processMsg',e.message,'error')}finally{btn.disabled=!connected||!selectedFile}};
function downloadBlob(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name.replace(/\.[^.]+$/,'')+'_tikquick.mp4';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
(async()=>{await Promise.all([refreshAuth().catch(()=>{}),loadMethods(),status()]);})();
