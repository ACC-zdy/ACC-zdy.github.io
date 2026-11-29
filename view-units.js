/* Original platform display units; source concentration files remain in ug/m3. */
window.ViewUnits=Object.freeze({
 massPerPpb:Object.freeze({co:1.1650094987078288,no2:1.9134827970197539,o3:1.9963641301129984}),
 unit(metric){return this.massPerPpb[metric]?'ppb':['traffic','section'].includes(metric)?'veh/min':'µg/m³';},
 fromStored(metric,value){return value===null||value===undefined?null:this.massPerPpb[metric]?value/this.massPerPpb[metric]:value;},
 payload(raw){
  if(!raw?.pollution||raw.displayUnitVersion)return raw;
  const pollution={...raw.pollution};
  for(const metric of Object.keys(this.massPerPpb)){
   const values=raw.pollution[metric];if(!values)continue;
   pollution[metric]={...values};
   for(const variant of ['baseline','extended','observed','revised','background','fusion'])if(Array.isArray(values[variant]))pollution[metric][variant]=values[variant].map(value=>this.fromStored(metric,value));
  }
  return {...raw,pollution,storedPollutionUgM3:raw.pollution,displayUnitVersion:1};
 },
 manifest(raw){
  const metrics={...raw.metrics};
  for(const [metric,factor] of Object.entries(this.massPerPpb)){
   if(metrics[metric])metrics[metric]={...metrics[metric],range:metrics[metric].range.map(v=>v/factor),differenceRange:metrics[metric].differenceRange/factor};
  }
  return {...raw,metrics,storedMetricScales:raw.metrics,pollutionStorageUnit:raw.pollutionUnit,pollutionUnit:'per measure',displayUnits:{pm25:'µg/m³',pm10:'µg/m³',no2:'ppb',o3:'ppb',co:'ppb',traffic:'veh/min',section:'veh/min'}};
 },
 context(raw){
  const ranges={...raw.deviationHalfRanges};
  for(const [metric,factor] of Object.entries(this.massPerPpb))if(Number.isFinite(ranges[metric]))ranges[metric]/=factor;
  return {...raw,deviationHalfRanges:ranges};
 }
});
