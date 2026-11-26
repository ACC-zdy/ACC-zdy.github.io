/* Read-only compatibility layer for the original Mobile Air Sensing Platform. */
importScripts('./platform-snapshot-core.js');
let snapshot, district, devices, matching, initialized;
const ready = async (url) => {
 if(!initialized) initialized=(async()=>{
  const response=await fetch(url);if(!response.ok)throw Error('Original-platform snapshot could not be loaded');
  const bytes=new Uint8Array(await response.arrayBuffer());
  let text;
  if(bytes[0]===0x1f&&bytes[1]===0x8b){
   const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
   text=await new Response(stream).text();
  }else text=new TextDecoder().decode(bytes);
  snapshot=JSON.parse(text);
  if(snapshot.schemaVersion!==1||!snapshot.readOnly)throw Error('Unsupported platform snapshot');
  district=makeDistrict(snapshot.districtGeometry);
  devices=makeDevices().createDeviceStore({readStatuses:()=>snapshot.statuses});
  matching=makeMatching(snapshot);
  return {snapshotAt:snapshot.snapshotAt,...snapshot.scope,records:snapshot.data.observations.length,devices:new Set(snapshot.data.observations.map(row=>row.deviceId)).size};
 })();
 return initialized;
};
function json(body,status=200){return {body,status};}
function localPlaceSearch(query){
 const q=query.toLocaleLowerCase();const groups=new Map();
 for(const road of snapshot.searchRoads){if(road.name.toLocaleLowerCase().includes(q)&&!groups.has(road.name.toLocaleLowerCase()))groups.set(road.name.toLocaleLowerCase(),road);if(groups.size>=10)break;}
 return {results:[...groups.values()].map(road=>({name:road.name,nameEN:road.name,address:'Local official-road name',x:road.coordinate[0],y:road.coordinate[1],coordinateSystem:'WGS84',localRoadId:road.id})),source:'Hong Kong Transport Department official road names · local fallback',fallback:true};
}
async function governmentJSON(url){
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),5000);
 try{const result=await fetch(url,{signal:controller.signal});if(!result.ok)throw Error('Government service unavailable');return await result.json();}finally{clearTimeout(timeout);}
}
async function query(url, options={}){
 const parsed=new URL(url,'https://snapshot.invalid'),pathname=parsed.pathname,params=parsed.searchParams;
 if((options.method||'GET').toUpperCase()!=='GET')return json({error:'This public platform is a read-only snapshot.'},405);
 if(pathname==='/api/platform-snapshot')return json({snapshotAt:snapshot.snapshotAt,readOnly:true,...snapshot.scope});
 if(pathname==='/api/place-search'){
  const q=(params.get('q')||'').trim();if(!q||q.length>100)return json({error:'Enter a place name of 1–100 characters'},400);
  if(!options.localOnly)try{
   const rows=await governmentJSON('https://www.map.gov.hk/gs/api/v1.0.0/locationSearch?q='+encodeURIComponent(q));
   if(!Array.isArray(rows))throw Error('Unexpected government response');
   return json({results:rows.filter(row=>Number.isFinite(row.x)&&Number.isFinite(row.y)).slice(0,10).map(row=>({name:row.nameZH||row.nameEN,nameEN:row.nameEN||'',address:[row.districtZH||row.districtEN,row.addressZH||row.addressEN].filter(Boolean).join(' · '),x:row.x,y:row.y})),source:'Hong Kong Lands Department'});
  }catch{}
  return json(localPlaceSearch(q));
 }
 if(pathname==='/api/place-coordinate'){
  const x=Number(params.get('x')),y=Number(params.get('y'));
  // Local road fallback uses WGS84 directly; do not send it to the HK80 endpoint.
  if(x>=113.7&&x<=114.6&&y>=22.1&&y<=22.65)return json({longitude:x,latitude:y,source:'Local official-road geometry'});
  if(!params.has('x')||!params.has('y')||!Number.isFinite(x)||!Number.isFinite(y)||x<700000||x>950000||y<700000||y>950000)return json({error:'Invalid HK80 coordinates'},400);
  try{const result=await governmentJSON(`https://www.geodetic.gov.hk/transform/v2/?inSys=hkgrid&outSys=wgsgeog&e=${x}&n=${y}`);if(!Number.isFinite(result.wgsLat)||!Number.isFinite(result.wgsLong))throw Error('Invalid conversion');return json({longitude:result.wgsLong,latitude:result.wgsLat});}catch{return json({error:'Coordinate conversion is temporarily unavailable. Try a local road-name result.'},502);}
 }
 const data=snapshot.data,range=core.getDateRange(params);
 if(pathname==='/api/overview')return json(core.buildOverview(data,range));
 if(pathname==='/api/air-quality/sessions')return json({sessions:core.filterSessions(data,range),filters:range});
 if(pathname==='/api/sensors/status')return json({devices:devices.devices(data,range,Date.parse(snapshot.snapshotAt)),filters:range,generatedAt:snapshot.snapshotAt,offlineAfterSeconds:300,snapshotAt:snapshot.snapshotAt,readOnly:true});
 if(pathname==='/api/district-statistics')return json(district.buildDistrictStats(data,params));
 if(pathname==='/api/road-network')return json(snapshot.networkMetadata);
 if(pathname==='/api/processing/capabilities')return json({mapMatching:{current:'nearest-projection-grid-v1',status:'implemented',adapterEnv:'ROAD_MATCHING_ADAPTER'},interpolation:{current:'idw-viewport-v1',status:'implemented',adapterEnv:'POLLUTION_GRID_ADAPTER',legacyResolution:'idw-v0'},snapshotAt:snapshot.snapshotAt,readOnly:true});
 if(pathname==='/api/map-observations'){
  const nearest=params.get('matching')==='nearest';const observations=[];
  data.observations.forEach((row,index)=>{const date=(row.timestamp||'').slice(0,10);if(range.startDate&&date<range.startDate||range.endDate&&date>range.endDate)return;const hit=nearest?snapshot.matching.hits[index]:null;observations.push({observationId:'obs-'+index,timestamp:row.timestamp,sourceFile:row.sourceFile,deviceId:row.deviceId,roadId:hit?.roadId||null,matchDistanceMetres:hit?.distanceMetres??null,matchAmbiguous:hit?.ambiguous||false,...Object.fromEntries(METRICS.map(key=>[key,row[key]]))});});
  return json({observations});
 }
 const metric=params.get('metric')||'pm2p5';
 if(!METRICS.includes(metric))return json({error:'Unsupported metric'},400);
 if(pathname==='/api/map-samples'){
  const bbox=(params.get('bbox')||'').split(',').map(Number),[west,south,east,north]=bbox;
  if(bbox.length!==4||!bbox.every(Number.isFinite)||west < -180||east>180||south < -90||north>90||west>=east||south>=north)return json({error:'Invalid metric or bounding box'},400);
  const features=core.filterObservations(data,range).filter(row=>Number.isFinite(row.lon)&&Number.isFinite(row.lat)&&row.lon>=west&&row.lon<=east&&row.lat>=south&&row.lat<=north).map(row=>({type:'Feature',geometry:{type:'Point',coordinates:[row.lon,row.lat]},properties:{value:row[metric],quality:core.qualityForMetric(metric,row[metric])}}));
  return json({type:'FeatureCollection',features});
 }
 if(pathname==='/api/road-segments'||pathname==='/api/map-match'){
  const filters={level:params.get('level')||'all',quality:params.get('quality')||'all'};
  const min=params.has('valueMin')?Number(params.get('valueMin')):-Infinity,max=params.has('valueMax')?Number(params.get('valueMax')):Infinity;
  if(params.has('valueMin')&&(!params.get('valueMin')||!Number.isFinite(min))||params.has('valueMax')&&(!params.get('valueMax')||!Number.isFinite(max))||min>=max)return json({error:'Invalid numeric range'},400);
  const nearest=params.get('matching')==='nearest'||pathname==='/api/map-match';
  const result=nearest?matching.statistics(data,range,metric,filters,METRICS,core.qualityForMetric):{segments:core.roadSegmentsForApi(data,range,metric,filters)};
  if(nearest)result.matching.networkRoads=snapshot.networkMetadata.features;
  if(params.has('valueMin')||params.has('valueMax'))result.segments=result.segments.filter(segment=>Number.isFinite(segment.metrics?.[metric])&&segment.metrics[metric]>=min&&segment.metrics[metric]<max);
  return json({...result,geojson:core.toLineGeoJson(result.segments,metric),filters:{...range,...filters},metric});
 }
 if(pathname==='/api/pollution-grid'){
  if(params.has('zoom')||params.has('bbox')){
   const zoom=Number(params.get('zoom')),bbox=(params.get('bbox')||'').split(',').map(Number);
   if(!params.has('zoom')||!params.get('zoom')||!Number.isFinite(zoom)||bbox.length!==4||!bbox.every(Number.isFinite)||bbox[0]>=bbox[2]||bbox[1]>=bbox[3])return json({error:'Valid zoom and west,south,east,north bbox required'},400);
   return json(viewport.buildViewportGrid(core.filterObservations(data,range),metric,zoom,bbox,core.qualityForMetric));
  }
  return json(core.buildGrid(data,range,metric,Math.max(6,Math.min(40,Number(params.get('resolution')||18)))));
 }
 return json({error:'API not found'},404);
}
self.onmessage=async event=>{
 const {id,type,url,options}=event.data;
 try{if(type==='init'){const info=await ready(url);self.postMessage({id,status:200,body:info});}else{await initialized;self.postMessage({id,...await query(url,options)});}}
 catch(error){self.postMessage({id,status:type==='init'?503:400,body:{error:error.message}});}
};
