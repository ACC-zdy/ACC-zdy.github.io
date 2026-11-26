(function(){
 'use strict';
 const script=document.currentScript;
 const base=new URL('.',script.src);
 const worker=new Worker(new URL('platform-snapshot-worker.js',base));
 const nativeFetch=window.fetch.bind(window);
 let sequence=0;const pending=new Map();
 worker.onmessage=event=>{const result=event.data,request=pending.get(result.id);if(!request)return;pending.delete(result.id);request.cleanup();request.resolve(result);};
 worker.onerror=event=>{for(const request of pending.values()){request.cleanup();request.reject(Error(event.message||'Snapshot worker failed'));}pending.clear();};
 function send(type,url,options={},signal){
  return new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(new DOMException('Request aborted','AbortError'));return;}
   const id=++sequence;
   const abort=()=>{pending.delete(id);reject(new DOMException('Request aborted','AbortError'));};
   signal?.addEventListener('abort',abort,{once:true});
   pending.set(id,{resolve,reject,cleanup:()=>signal?.removeEventListener('abort',abort)});
   worker.postMessage({id,type,url,options});
  });
 }
 const ready=send('init',new URL(script.dataset.snapshot||'platform-snapshot.json.gz',base).href).then(result=>{
  if(result.status!==200)throw Error(result.body.error);
  window.PlatformSnapshot.info=result.body;
  window.dispatchEvent(new CustomEvent('platform-snapshot-ready',{detail:result.body}));
  return result.body;
 });
 // Attach a rejection observer; callers still receive the original failure.
 ready.catch(()=>{});
 window.fetch=async function(input,init={}){
  const url=new URL(typeof input==='string'||input instanceof URL?input.href||input:input.url,location.href);
  if(url.origin!==location.origin||!url.pathname.startsWith('/api/'))return nativeFetch(input,init);
  try{
   await ready;
   const result=await send('query',url.href,{method:init.method||(input instanceof Request?input.method:'GET')},init.signal||(input instanceof Request?input.signal:undefined));
   return new Response(JSON.stringify(result.body),{status:result.status,headers:{'Content-Type':'application/json; charset=utf-8','X-Platform-Data':'read-only-snapshot'}});
  }catch(error){if(error.name==='AbortError')throw error;return new Response(JSON.stringify({error:error.message}),{status:503,headers:{'Content-Type':'application/json'}});}
 };
 window.PlatformSnapshot={ready,nativeFetch,
  query:async(path,options={})=>{await ready;return send('query',new URL(path,location.href).href,options);},
  stop:()=>{worker.terminate();window.fetch=nativeFetch;for(const request of pending.values()){request.cleanup();request.reject(Error('Snapshot adapter stopped'));}pending.clear();}
 };
})();
