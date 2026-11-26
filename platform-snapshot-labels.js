PlatformSnapshot.ready.then(info=>{
 const hkt=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Hong_Kong',year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(info.snapshotAt));
 const el=document.querySelector('.platform-data-note');
 if(el)el.textContent=`Original platform demo snapshot · ${hkt} HKT. Includes demonstration records; Jan–Apr project results are in Citywide estimates.`;
}).catch(()=>{});
