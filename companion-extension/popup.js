const status=document.getElementById('status');
document.getElementById('capture').addEventListener('click', async()=>{
  const button=document.getElementById('capture'); button.disabled=true;
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.id) throw new Error('Open your TikQuick Web Studio tab first.');
    const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>({nonce:document.documentElement?.dataset?.tqPairingNonce||null,origin:location.origin})});
    if(!result?.nonce) throw new Error('Go to your website and click “Start TikQuick login” first. Keep that tab active.');
    const origin=result.origin;
    const granted=await chrome.permissions.request({origins:[origin+'/*']});
    if(!granted) throw new Error('Permission to connect to your website was not granted.');
    await chrome.storage.local.set({tqPending:{nonce:result.nonce,backendOrigin:origin,expiresAt:Date.now()+5*60*1000}});
    await chrome.tabs.create({url:'https://tikquick.online/passport/api/extension/logintoextension.php'});
    status.textContent='TikQuick login opened. Sign in there; this extension will transfer the result after it appears.';
  } catch(e) { status.textContent=e.message||'Could not start login.'; }
  finally {button.disabled=false;}
});
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.tqResult?.newValue){status.textContent=changes.tqResult.newValue.message||'Login transfer finished.';}});
