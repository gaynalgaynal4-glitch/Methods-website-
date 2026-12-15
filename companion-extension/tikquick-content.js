// Runs only on TikQuick's extension-login page. The transfer is enabled only
// after the user explicitly starts capture from the companion extension popup.
(async()=>{
  const pending=await chrome.storage.local.get('tqPending');
  const p=pending.tqPending;
  if(!p||!p.nonce||!p.backendOrigin||p.expiresAt<Date.now()) return;
  let sent=false;
  const tryCapture=async()=>{
    if(sent) return;
    const el=document.querySelector('#extension-token');
    const token=el?.dataset?.token;
    if(!token||typeof token!=='string'||token.length>4096) return;
    sent=true;
    try {
      const result = await chrome.runtime.sendMessage({type:'TQ_CAPTURED_TOKEN', token});
      if(!result?.ok) throw new Error(result?.error || 'Could not transfer login result.');
      await chrome.storage.local.set({tqResult:{ok:true,message:'TikQuick connected successfully. Return to your website.'}});
      await chrome.storage.local.remove('tqPending');
    } catch(e) {
      sent=false;
      await chrome.storage.local.set({tqResult:{ok:false,message:'Login transfer failed: '+(e.message||'Unknown error')}});
    }
  };
  const observer=new MutationObserver(tryCapture);
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true});
  await tryCapture();
  setTimeout(()=>observer.disconnect(),5*60*1000);
})();
