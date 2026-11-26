/* Additional views of the existing estimates. Concentrations are unchanged. */
(() => {
  const oldUpdate = window.update, oldRange = window.range, oldPalette = window.palette, oldShade = window.shade, oldDraw = window.draw, oldDetail = window.detail;
  let context = null, pendingMarkers = false;
  const control = document.getElementById('colour-view');
  const selectedUnit = () => ViewUnits.unit(S.metric);
  const percentile = (a, f) => {
    if (!a.length) return null;
    const p = (a.length - 1) * f, lo = Math.floor(p), hi = Math.ceil(p);
    const fraction = p - lo;
    return a[lo] * (1 - fraction) + a[hi] * fraction;
  };
  const signed = (v, digits = 2) => finite(v) ? (v > 0 ? '+' : '') + fmt(v, digits) : '—';
  function state() {
    const key = `${S.hour.key}/${S.metric}/${S.model}`;
    if (S.spatialView && S.spatialView.key === key) return S.spatialView;
    const all = S.paths.map((_, i) => i).filter(i => S.roads.elevation[i] >= 0).map(value).filter(finite).sort((a, b) => a - b);
    S.spatialView = { key, median: percentile(all, .5), p05: percentile(all, .05), p95: percentile(all, .95) };
    return S.spatialView;
  }
  function activeMode() {
    return S.model === 'difference' && !['traffic', 'section'].includes(S.metric) ? 'shared' : control.value;
  }
  function colourValue(v) {
    return finite(v) && activeMode() === 'deviation' ? v - state().median : v;
  }
  window.range = function () {
    if (!S.hour || !S.manifest) return oldRange();
    const mode = activeMode(), info = state();
    if (mode === 'focused' && finite(info.p05) && finite(info.p95)) return [info.p05, info.p95];
    if (mode === 'deviation' && context) {
      const half = context.deviationHalfRanges[S.metric];
      if (finite(half) && half > 0) return [-half, half];
    }
    return oldRange();
  };
  window.palette = function () { return activeMode() === 'deviation' ? differenceColors : oldPalette(); };
  window.shade = function (v) {
    if (!finite(v)) return oldShade(v);
    const [lo, hi] = window.range();
    if (Math.abs(hi - lo) < 1e-9) {
      const c = window.palette()[2];
      return `rgb(${c.join(',')})`;
    }
    return oldShade(colourValue(v));
  };
  function updateSummary() {
    if (!S.hour) return;
    const mode = activeMode(), info = state(), unit = selectedUnit();
    const selected = S.visible.map(value).filter(finite).sort((a, b) => a - b);
    const p05 = percentile(selected, .05), p95 = percentile(selected, .95);
    $('road-spread').textContent = selected.length ? `${fmt(p05, 2)} – ${fmt(p95, 2)} ${unit}` : 'No values in this selection';
    const modelDelta = S.model === 'difference' && !['traffic', 'section'].includes(S.metric);
    $('colour-reference').textContent = modelDelta
      ? 'Colors compare traffic-extension minus v6 predictions on one shared scale.'
      : mode === 'focused'
      ? "Colors span this hour’s full-network P5–P95. The scale changes when the hour changes."
      : mode === 'deviation'
      ? `Colors show differences from this hour’s surface-network median estimate (${fmt(info.median, 2)} ${unit}).`
      : 'One color scale compares absolute levels across all surveyed hours.';
    const validation = context?.dateContrastR2?.[S.metric]?.[S.model];
    $('road-pattern-validation').textContent = finite(validation)
      ? `Same-hour road-pattern date test: R² ${fmt(validation, 2)} (mobile reconstruction).`
      : '';
    $('map-title').textContent = mode === 'focused'
      ? `${C[S.metric]} · same-hour road contrast`
      : mode === 'deviation'
      ? `${C[S.metric]} · difference from hour median`
      : C[S.metric] + (['traffic', 'section'].includes(S.metric) ? '' : S.model === 'difference' ? ' · model difference' : ' concentration');
    $('legend-unit').textContent = (mode === 'deviation' ? 'Δ ' : '') + unit;
    $('legend-scope').textContent = mode === 'focused' ? 'This hour · P5–P95' : mode === 'deviation' ? 'Shared deviation scale · 97 hours' : S.model === 'difference' && !['traffic', 'section'].includes(S.metric) ? 'Extended − baseline' : 'Fixed scale across surveyed hours';
    const [lo, hi] = window.range(), diverging = mode === 'deviation' || S.model === 'difference' && !['traffic', 'section'].includes(S.metric);
    $('legend-gradient').style.background = `linear-gradient(to right,${window.palette().map(c => `rgb(${c.join(',')})`).join(',')})`;
    $('legend-ticks').replaceChildren(...[lo, (lo + hi) / 2, hi].map((v, i) => {
      const el = document.createElement('span');
      const prefix = i === 2 ? '≥ ' : i === 0 && (mode === 'focused' || diverging) ? '≤ ' : '';
      el.textContent = prefix + (diverging ? signed(v, Math.abs(hi) < 10 ? 2 : 1) : fmt(v, mode === 'focused' ? 2 : 0));
      return el;
    }));
    $('mobile-symbol-key').hidden = !$('mark-mobile').checked;
  }
  window.detail = function () {
    oldDetail();
    if (S.selected === null || !S.hour || !finite(value(S.selected))) return;
    const info = state(), el = document.createElement('p');
    el.className = 'road-contrast-detail';
    el.textContent = S.model === 'difference' && !['traffic', 'section'].includes(S.metric)
      ? `${C[S.metric]} model change: ${signed(value(S.selected))} ${selectedUnit()} (traffic extension minus v6).`
      : `${C[S.metric]}: ${fmt(value(S.selected), 2)} ${selectedUnit()} · ${signed(value(S.selected) - info.median)} from this hour’s network median.`;
    $('road-detail').append(el);
  };
  window.update = function () {
    const modelDelta = $('model').value === 'difference' && !['traffic', 'section'].includes($('metric').value);
    control.disabled = modelDelta;
    if (modelDelta) control.value = 'shared';
    oldUpdate();
    updateSummary();
    window.draw();
  };
  const oldLoadHour = window.loadHour;
  window.loadHour = async function (...args) {
    await oldLoadHour(...args);
    if (!S.hour) {
      $('road-spread').textContent = 'Data unavailable';
      $('colour-reference').textContent = '';
      $('road-pattern-validation').textContent = '';
    }
  };
  window.draw = function () {
    oldDraw();
    if (pendingMarkers) return;
    pendingMarkers = true;
    requestAnimationFrame(() => {
      pendingMarkers = false;
      if (!S.hour || !$('mark-mobile').checked) return;
      for (const i of S.visible) {
        if (!isMobile(i) || !finite(value(i)) || !inBounds(i)) continue;
        const path = S.paths[i], a = path[Math.floor((path.length - 1) / 2)], b = path[Math.ceil((path.length - 1) / 2)];
        const [x, y] = screen([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        ctx.beginPath();ctx.arc(x, y, 3.2, 0, Math.PI * 2);ctx.fillStyle = '#fff';ctx.fill();
        ctx.beginPath();ctx.arc(x, y, 2.2, 0, Math.PI * 2);ctx.fillStyle = window.shade(value(i));ctx.fill();ctx.strokeStyle = '#173e58';ctx.lineWidth = .8;ctx.stroke();
      }
    });
  };
  for (const id of ['metric', 'model', 'filter']) $(id).onchange = () => window.update();
  control.onchange = () => window.update();
  $('mark-mobile').onchange = () => { updateSummary(); window.draw(); };
  const sourceColumns = ['link_id','road_name','hour_start_HKT','measure','unit','model','pollution_source','display_value','traffic_flow_veh_min','traffic_estimate_veh_min','typical_section_flow_veh_min','detector_context','observed_minutes','annual_aadt','annual_source','distance_to_mobile_m'];
  $('export').onclick = () => {
    if (!S.hour) return;
    const mode = activeMode(), info = state(), [lo, hi] = window.range();
    const fields = [...sourceColumns, 'colour_view', 'colour_value', 'colour_min', 'colour_max', 'hour_surface_network_median'];
    const rows = S.visible.map(i => [S.roads.id[i],S.roads.name[i],S.manifest.hours[S.index].date+' '+S.manifest.hours[S.index].hour+':00',C[S.metric],selectedUnit(),S.metric==='traffic'?(S.hour.detector_context[i]?'same_road_detector_context':'crossfit_traffic_estimate'):S.metric==='section'?'ATC2024_typical_section':S.model,['traffic','section'].includes(S.metric)?'':S.roads.elevation[i]<0?'underground_separate':S.hour.pollution[S.metric].observed[i]!==null?'calibrated_mobile':'road_model',value(i),S.hour.traffic_flow[i],S.hour.traffic_estimate[i],S.hour.section_flow[i],S.hour.detector_context[i],S.hour.observed_minutes[i],S.roads.aadt[i],S.roads.annual_source[i]?'ATC2024':'model',S.roads.mobile_distance[i],mode,colourValue(value(i)),lo,hi,info.median]);
    const blob = new Blob(['\ufeff'+[fields,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`citywide_${S.hour.key}_${S.metric}_${S.model}_${mode}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  if (S.hour) window.update();
  fetch('./citywide/data/spatial_display_context.json').then(r=>{if(!r.ok)throw new Error('Spatial context unavailable');return r.json();}).then(data=>{
    context=ViewUnits.context(data);control.querySelector('[value="deviation"]').disabled=false;
    $('spatial-validation-definition').textContent=data.validationScope;
    if(S.hour)window.update();
  }).catch(()=>{control.querySelector('[value="deviation"]').disabled=true;});
})();
