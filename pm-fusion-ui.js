/* Section 2.2 two-stage calibrated road models (PM2.5, PM10, NO2, O3, plus general-station 12 km IDW CO) and optional PM mobile-support fusion. */
(() => {
 const pm=()=>['pm25','pm10'].includes(S.metric);
 const upgraded=()=>['pm25','pm10','no2','o3','co'].includes(S.metric);
 const special=()=>(upgraded()&&S.model==='revised')||(pm()&&['background','fusion'].includes(S.model));
 const previous={value:window.value,matches:window.matches,update:window.update,detail:window.detail};
 const labels={revised:'Two-stage calibrated model',background:'PM power-law station background',fusion:'PM + same-hour mobile support',baseline:'Single-stage RF baseline',extended:'Traffic extension (trial)',difference:'Traffic trial minus RF baseline'};
 let method=null;
 $('filters-toggle').onclick=()=>{const open=document.body.classList.toggle('filters-open');$('filters-toggle').setAttribute('aria-expanded',String(open));};
 const support=i=>pm()?(S.hour.pollution[S.metric].mobile_correction_links?.[i]||0):0;
 const rawInput=i=>special()?S.hour.pollution[S.metric].calibration_raw_inputs?.[S.model]?.[i]:null;
 const flag=i=>special()?S.hour.pollution[S.metric].calibration_ranges?.[S.model]?.[i]:null;
 const flagText=v=>v===-1?'Below calibration domain':v===1?'Above calibration domain':v===0?'Within calibration domain':'Not available';
 const source=i=>['traffic','section'].includes(S.metric)?'':S.roads.elevation[i]<0?'underground_separate':S.metric==='co'&&S.model==='revised'?'station_background_idw':isMobile(i)?'reference_adjusted_mobile':S.model==='fusion'?(support(i)>0?'background_plus_current_hour_mobile':'station_background_only'):S.model==='background'?'powerlaw_station_background':S.model==='revised'?'two_stage_road_model':'road_model';
 function forPoll(p,i){const q=S.hour.pollution[p];if(S.model==='difference')return finite(q.extended[i])&&finite(q.baseline[i])?q.extended[i]-q.baseline[i]:null;if(S.model==='revised')return q.revised?.[i]??q.baseline[i];if(['background','fusion'].includes(S.model))return q[S.model]?.[i]??q.revised?.[i]??q.baseline[i];return q[S.model]?.[i]??q.baseline[i];}
 window.value=function(i){return special()?S.hour.pollution[S.metric][S.model]?.[i]??null:previous.value(i);};
 window.matches=function(i){if(!previous.matches(i))return false;if(S.filter==='mobile-correction')return S.model==='fusion'&&pm()&&!isMobile(i)&&support(i)>0;if(S.filter==='background-only')return S.model==='fusion'&&pm()&&!isMobile(i)&&support(i)===0;return true;};
 window.detail=function(){
  previous.detail();if(S.selected===null||!S.hour)return;
  const i=S.selected,table=document.querySelector('#road-detail .road-values');
  if(table){table.innerHTML='<thead><tr><th>Measure · unit</th><th>RF baseline</th><th>Selected</th></tr></thead><tbody>'+['no2','pm25','pm10','o3','co'].map(p=>`<tr><td>${C[p]} · ${ViewUnits.unit(p)}</td><td>${fmt(S.hour.pollution[p].baseline[i],1)}</td><td>${fmt(forPoll(p,i),1)}</td></tr>`).join('')+'</tbody>';}
  if(!special()||S.roads.elevation[i]<0)return;
  const el=document.createElement('section');el.className='calibration-applicability';
  const mMeta=method?.model?.[S.metric];
  const fit=mMeta?.affine;
  if(S.metric==='co'){
   el.innerHTML=`<strong>CO reference field</strong><p>${escapeHTML(mMeta?.calibration_note||'General-station EPD 12 km IDW reference field; de-drifted mobile CO is kept separately for relative plume screening.')}</p>`;
   $('road-detail').append(el);return;
  }
  const supportLabel=isMobile(i)?'Direct mobile observation adjusted with the selected EPD reference calibration.':S.model==='fusion'?support(i)>0?`Nearby mobile correction: ${support(i)} source road links within 1.5 km (power-law station base).`:'Power-law station background; no nearby mobile correction.':S.model==='revised'?(mMeta?.calibration_note||'Two-stage general-station EPD + local road-environment model.'):'Power-law general-station background.';
  el.innerHTML=`<strong>${escapeHTML(labels[S.model])}</strong><p>${escapeHTML(supportLabel)}</p><p>${escapeHTML(flagText(flag(i)))}${fit?` (${fmt(fit.reference_fit_raw_min,2)}-${fmt(fit.reference_fit_raw_max,2)} µg/m³ sensor scale; n=${fit.pairs})`:''}. Raw model/sensor input: ${fmt(rawInput(i),2)} µg/m³.</p>`;
  $('road-detail').append(el);
 };
 window.update=function(){
  const mVal=$('metric').value,isPM=['pm25','pm10'].includes(mVal),isUpg=['pm25','pm10','no2','o3','co'].includes(mVal),select=$('model');
  for(const option of select.options){
   if(option.value==='revised')option.disabled=!isUpg;
   if(['background','fusion'].includes(option.value))option.disabled=!isPM;
  }
  if(!isUpg&&['revised','background','fusion'].includes(select.value))select.value='baseline';
  else if(!isPM&&['background','fusion'].includes(select.value))select.value='revised';
  const mobileMode=isPM&&select.value==='fusion';
  for(const option of $('filter').options)if(['mobile-correction','background-only'].includes(option.value))option.disabled=!mobileMode;
  if(!mobileMode&&['mobile-correction','background-only'].includes($('filter').value))$('filter').value='all';
  previous.update();if(!S.hour)return;
  $('mobile-correction-row').hidden=!mobileMode;
  $('correction-count').textContent=fmt(S.visible.filter(i=>!isMobile(i)&&support(i)>0).length,0);
  if(S.metric==='co'&&S.model==='revised'){
   $('calibration-summary').hidden=false;
   $('calibration-summary').textContent='General-station EPD 12 km IDW CO reference field (de-drifted mobile CO retained separately for relative plume screening).';
  } else {
   $('calibration-summary').hidden=!special()||!S.visible.some(i=>[-1,0,1].includes(flag(i)));
   if(special()){
    const outside=S.visible.filter(i=>[-1,1].includes(flag(i))).length;
    $('calibration-summary').textContent=`${fmt(outside,0)} selected roads use raw inputs outside the calibration domain.`;
   }
  }
  $('estimate-mode').textContent=['traffic','section'].includes(S.metric)?'Transport estimates · independent of the selected pollution model':S.metric==='co'&&S.model==='revised'?'CO reference field · general-station EPD 12 km IDW':S.model==='revised'?`Two-stage ${C[S.metric]} model · general EPD stations + local road environment`:S.model==='fusion'?'Mobile-assisted PM fusion · power-law base + same-hour nearby mobile support':S.model==='background'?'PM power-law station background · direct observations shown where available':labels[S.model];
  const v7v=S.manifest.v7Validation?.[S.metric];
  const score=S.manifest.pmRoadValidation?.[S.metric]?.[S.model];
  if(S.model==='revised'&&v7v){
   if(S.metric==='co'){
    $('road-pattern-validation').textContent=`Held-out EPD CO RMSE: ${fmt(v7v.rs3_epd_RMSE_ugm3,0)} µg/m³ roadside (R² ${fmt(v7v.rs3_epd_R2,2)}) · ${fmt(v7v.all16_epd_RMSE_ugm3,0)} µg/m³ all-station LSO (R² ${fmt(v7v.all16_epd_R2,2)}).`;
   } else {
    $('road-pattern-validation').textContent=`Held-out dates R² ${fmt(v7v.date_R2,2)} (within-hour ${fmt(v7v.date_whR2,2)}) · 3 km spatial blocks R² ${fmt(v7v.spatial_R2,2)} (within-hour ${fmt(v7v.spatial_whR2,2)}).`;
   }
  } else if(finite(score)){
   const spatial=S.manifest.pmSpatialValidation?.[S.metric]?.[S.model];
   $('road-pattern-validation').textContent=S.model==='fusion'?`Other-road holdout with same-hour mobile support: within-hour R² ${fmt(score,2)}.`:finite(spatial)?`Within-hour R²: held-out dates ${fmt(score,2)} · held-out regions ${fmt(spatial,2)}.`:`Within-hour road-pattern test across held-out dates: R² ${fmt(score,2)}.`;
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
