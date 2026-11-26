/* Separately validated PM road model and current-hour mobile-assisted fusion. */
(() => {
 const pm=()=>['pm25','pm10'].includes(S.metric),special=()=>pm()&&['revised','background','fusion'].includes(S.model);
 const previous={value:window.value,matches:window.matches,update:window.update,detail:window.detail};
 const labels={revised:'PM road-pattern update',background:'PM station background',fusion:'PM + current-hour mobile support',baseline:'Report v6',extended:'Traffic trial',difference:'Traffic trial minus v6'};
 let method=null;
 $('filters-toggle').onclick=()=>{const open=document.body.classList.toggle('filters-open');$('filters-toggle').setAttribute('aria-expanded',String(open));};
 const support=i=>pm()?(S.hour.pollution[S.metric].mobile_correction_links?.[i]||0):0;
 const rawInput=i=>special()?S.hour.pollution[S.metric].calibration_raw_inputs?.[S.model]?.[i]:null;
 const flag=i=>special()?S.hour.pollution[S.metric].calibration_ranges?.[S.model]?.[i]:null;
 const flagText=v=>v===-1?'Below reference-comparison range':v===1?'Above reference-comparison range':v===0?'Within reference-comparison range':'Not available';
 const source=i=>['traffic','section'].includes(S.metric)?'':S.roads.elevation[i]<0?'underground_separate':isMobile(i)?'reference_adjusted_mobile':S.model==='fusion'?(support(i)>0?'background_plus_current_hour_mobile':'station_background_only'):S.model==='background'?'station_background':S.model==='revised'?'background_plus_learned_road_component':'road_model';
 function forPoll(p,i){const q=S.hour.pollution[p];if(S.model==='difference')return finite(q.extended[i])&&finite(q.baseline[i])?q.extended[i]-q.baseline[i]:null;if(['revised','background','fusion'].includes(S.model))return q[S.model]?.[i]??q.baseline[i];return q[S.model]?.[i]??q.baseline[i];}
 window.value=function(i){return special()?S.hour.pollution[S.metric][S.model]?.[i]??null:previous.value(i);};
 window.matches=function(i){if(!previous.matches(i))return false;if(S.filter==='mobile-correction')return S.model==='fusion'&&pm()&&!isMobile(i)&&support(i)>0;if(S.filter==='background-only')return S.model==='fusion'&&pm()&&!isMobile(i)&&support(i)===0;return true;};
 window.detail=function(){
  previous.detail();if(S.selected===null||!S.hour)return;
  const i=S.selected,table=document.querySelector('#road-detail .road-values');
  if(table){table.innerHTML='<thead><tr><th>Measure · unit</th><th>v6</th><th>Selected</th></tr></thead><tbody>'+['no2','pm25','pm10','o3','co'].map(p=>`<tr><td>${C[p]} · ${ViewUnits.unit(p)}</td><td>${fmt(S.hour.pollution[p].baseline[i],1)}</td><td>${fmt(forPoll(p,i),1)}</td></tr>`).join('')+'</tbody>';}
  if(!special()||S.roads.elevation[i]<0)return;
  const el=document.createElement('section');el.className='calibration-applicability';
  const supportLabel=isMobile(i)?'Direct mobile observation, adjusted to the government reference.':S.model==='fusion'?support(i)>0?`Nearby mobile correction: ${support(i)} source road links within 1.5 km.`:'Station-background estimate; no nearby mobile correction.':S.model==='revised'?'Public background and learned road-environment component.':'Station-background estimate.';
  const fit=method?.model?.[S.metric]?.affine;
  el.innerHTML=`<strong>${escapeHTML(labels[S.model])}</strong><p>${escapeHTML(supportLabel)}</p><p>${escapeHTML(flagText(flag(i)))}${fit?` (${fmt(fit.reference_fit_raw_min,2)}–${fmt(fit.reference_fit_raw_max,2)} µg/m³ on the raw-input scale)`:''}. Raw input: ${fmt(rawInput(i),2)} µg/m³.</p>`;
  $('road-detail').append(el);
 };
 window.update=function(){
  const isPM=['pm25','pm10'].includes($('metric').value),select=$('model');
  for(const option of select.options)if(['revised','background','fusion'].includes(option.value))option.disabled=!isPM;
  if(!isPM&&['revised','background','fusion'].includes(select.value))select.value='baseline';
  const mobileMode=isPM&&select.value==='fusion';
  for(const option of $('filter').options)if(['mobile-correction','background-only'].includes(option.value))option.disabled=!mobileMode;
  if(!mobileMode&&['mobile-correction','background-only'].includes($('filter').value))$('filter').value='all';
  previous.update();if(!S.hour)return;
  $('mobile-correction-row').hidden=!mobileMode;
  $('correction-count').textContent=fmt(S.visible.filter(i=>!isMobile(i)&&support(i)>0).length,0);
  $('calibration-summary').hidden=!special()||!S.visible.some(i=>[-1,0,1].includes(flag(i)));
  if(special()){
   const outside=S.visible.filter(i=>[-1,1].includes(flag(i))).length;
   $('calibration-summary').textContent=`${fmt(outside,0)} selected roads use raw inputs outside the reference-comparison range.`;
  }
  $('estimate-mode').textContent=['traffic','section'].includes(S.metric)?'Transport estimates · independent of the selected pollution model':S.model==='revised'?'PM road-pattern update · public background and local road environment':S.model==='fusion'?'PM fusion · nearby observations from this survey hour':S.model==='background'?'PM station background · direct observations shown where available':labels[S.model];
  const score=S.manifest.pmRoadValidation?.[S.metric]?.[S.model];
  if(finite(score)){
   const spatial=S.manifest.pmSpatialValidation?.[S.metric]?.[S.model];
   $('road-pattern-validation').textContent=S.model==='fusion'?`Other-road holdout test with same-hour mobile support: R² ${fmt(score,2)}.`:finite(spatial)?`Road-pattern R²: held-out dates ${fmt(score,2)} · held-out regions ${fmt(spatial,2)}.`:`Road-pattern test across held-out dates: R² ${fmt(score,2)}.`;
  }
 };
 for(const id of ['metric','model','filter'])$(id).onchange=()=>window.update();
 $('export').onclick=()=>{
  if(!S.hour)return;
  const mode=$('colour-view').value,reference=S.spatialView?.median,[lo,hi]=window.range();
  const fields=['link_id','road_name','hour_start_HKT','measure','unit','model','pollution_source','display_value','traffic_flow_veh_min','traffic_estimate_veh_min','typical_section_flow_veh_min','detector_context','observed_minutes','annual_aadt','annual_source','distance_to_mobile_m','colour_view','colour_value','colour_min','colour_max','hour_surface_network_median','mobile_correction_source_links','calibration_input_raw_ugm3','calibration_range_flag'];
  const rows=S.visible.map(i=>[S.roads.id[i],S.roads.name[i],S.manifest.hours[S.index].date+' '+S.manifest.hours[S.index].hour+':00',C[S.metric],ViewUnits.unit(S.metric),S.model,source(i),value(i),S.hour.traffic_flow[i],S.hour.traffic_estimate[i],S.hour.section_flow[i],S.hour.detector_context[i],S.hour.observed_minutes[i],S.roads.aadt[i],S.roads.annual_source[i]?'ATC2024':'model',S.roads.mobile_distance[i],mode,mode==='deviation'&&finite(value(i))?value(i)-reference:value(i),lo,hi,reference,S.model==='fusion'?support(i):'',rawInput(i),special()?flagText(flag(i)):'']);
  const blob=new Blob(['\ufeff'+[fields,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`citywide_${S.hour.key}_${S.metric}_${S.model}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 };
 fetch('./citywide/data/pm_fusion_method.json').then(r=>r.json()).then(data=>{method=data;if(S.hour)window.update();}).catch(()=>{});
 if(S.hour)window.update();
})();
