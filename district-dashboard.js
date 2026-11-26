/* District explorer: MapLibre geography with local statistical charts. */
window.DistrictDashboard = (() => {
  let data = null, geometry = null, requestVersion = 0;
  let selected = "all", metric = "pm2p5", granularity = "hour";
  let districtMap = null, mapReady = false, mapFailed = false, cameraDistrict = null, mapPopup = null;
  let mapSizeObserver = null;
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const number = (v) => Number.isFinite(v) ? v.toLocaleString("en-US", {maximumFractionDigits:2}) : "—";
  const meta = () => data?.metrics.find(m=>m.id===metric);
  const value = d => d.metrics[metric].avg;
  function extent(id=metric) { const values=data.districts.map(d=>d.metrics[id].avg).filter(Number.isFinite);return values.length?[Math.min(...values),Math.max(...values)]:[0,0]; }
  function colour(v,id=metric) {
    if(!Number.isFinite(v))return "#e5e9ed";
    const [min,max]=extent(id); const t = max === min ? 0.5 : (v-min)/(max-min);
    const light = [192,222,217], dark = [51,112,109];
    return "#" + light.map((channel, i) => Math.round(channel + (dark[i] - channel) * t)
      .toString(16).padStart(2,"0")).join("");
  }
  async function load(range) {
    const version=++requestVersion;$("district-status").textContent="Updating district statistics…";
    $("dashboard-view").setAttribute("aria-busy","true");
    try {
      const query=new URLSearchParams({...range,district:selected,granularity});
      const [response,geo]=await Promise.all([fetch(`/api/district-statistics?${query}`),geometry?Promise.resolve(geometry):fetch("/assets/hk-districts.geojson").then(r=>{if(!r.ok)throw Error("Boundary map unavailable");return r.json()})]);
      const result=await response.json();if(version!==requestVersion)return;
      if(!response.ok)throw Error(result.error||"Unable to load statistics");
      data=result;geometry=geo;
      $("dashboard-district").innerHTML='<option value="all">All Hong Kong</option>'+data.districts.map(d=>`<option value="${d.id}">${esc(d.name)}</option>`).join("");$("dashboard-district").value=selected;
      $("dashboard-metric").innerHTML=data.metrics.map(m=>`<option value="${m.id}">${esc(m.label)}${m.unit?` (${esc(m.unit)})`:""}</option>`).join("");$("dashboard-metric").value=metric;
      $("district-status").textContent="";
      render();
    } catch(error) {if(version===requestVersion)$("district-status").textContent=`Update failed: ${error.message}. Previously loaded charts may be stale.`;}
    finally {if(version===requestVersion)$("dashboard-view").setAttribute("aria-busy","false");}
  }
  function chooseDistrict(id) { selected=id;$("dashboard-district").value=id;load({startDate:$("dashboard-start-date").value,endDate:$("dashboard-end-date").value}); }
  function init() {
    $("district-map-overview").addEventListener("click",()=>{ cameraDistrict = null; if(districtMap && mapReady) fitDistrictMap("all"); });
    $("dashboard-district").addEventListener("change",e=>chooseDistrict(e.target.value));
    $("dashboard-granularity").addEventListener("change",e=>{granularity=e.target.value;chooseDistrict(selected)});
    $("dashboard-metric").addEventListener("change",e=>{metric=e.target.value;render()});
    $("dashboard-reset").addEventListener("click",()=>chooseDistrict("all"));
    $("district-metric-cards").addEventListener("click",e=>{const b=e.target.closest("[data-metric]");if(b){metric=b.dataset.metric;$("dashboard-metric").value=metric;render()}});
    for(const id of ["district-ranking","district-map","district-matrix"]){
      $(id).addEventListener("click",e=>{const target=e.target.closest("[data-district]");if(target)chooseDistrict(target.dataset.district)});
      $(id).addEventListener("keydown",e=>{if(e.key!=="Enter"&&e.key!==" ")return;const target=e.target.closest("[data-district]");if(target){e.preventDefault();chooseDistrict(target.dataset.district)}});
    }
  }
  function render() {
    if(!data)return;
    const m=meta(),s=data.summary,scope=selected==="all"?"All Hong Kong":data.districts.find(d=>d.id===selected)?.name;
    $("district-kpis").innerHTML=[
      ["OBSERVED DISTRICTS",`${s.coveredDistricts}<small>/ 18</small>`,"Coverage across Hong Kong"],
      ["SAMPLES IN SCOPE",number(s.records),scope],
      ["IDENTIFIED DEVICES",number(s.devices),"Distinct device IDs in scope"],
      [esc(m.label).toUpperCase()+" MEAN",`${number(s.metrics[metric].avg)}<small>${esc(m.unit)}</small>`,`${number(s.metrics[metric].count)} valid samples`]
    ].map(([label,v,note])=>`<article><span>${label}</span><strong>${v}</strong><small>${esc(note)}</small></article>`).join("");
    $("district-map-unit").textContent=`${m.label} · ${m.unit||"index"}`;
    $("district-ranking-title").textContent=m.label;
    $("district-scope").textContent=scope;
    $("district-trend-title").textContent=`${{hour:"Hourly",day:"Daily",month:"Monthly"}[granularity]} ${m.label} (${m.unit||"index"})`;
    renderMap();renderRanking();renderTrend();renderCards();renderMatrix();
  }
  function districtFeatures() {
    return {type:"FeatureCollection",features:geometry.features.map(f=>{
      const id=f.properties["地區號碼"],d=data.districts.find(d=>d.id===id),v=value(d);
      return {...f,id,properties:{id,name:d.name,nameZH:d.nameZH,value:v,display:Number.isFinite(v)?number(v):"No data",count:d.metrics[metric].count,colour:colour(v),hasData:Number.isFinite(v)}};
    })};
  }
  function fitDistrictMap(id) {
    if(!districtMap || !mapReady)return;
    const features=id==="all"?geometry.features:geometry.features.filter(f=>f.properties["地區號碼"]===id);
    const bounds=new maplibregl.LngLatBounds();
    for(const f of features)for(const polygon of f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates)for(const ring of polygon)for(const point of ring)bounds.extend(point);
    districtMap.fitBounds(bounds,{padding:id==="all"?24:50,maxZoom:id==="all"?10.5:12,duration:450});cameraDistrict=id;
  }
  function updateDistrictLayers() {
    if(!mapReady)return;
    districtMap.getSource("district-statistics").setData(districtFeatures());
    districtMap.setFilter("district-selection",["==",["get","id"],selected]);
    mapPopup?.remove();
    if(cameraDistrict!==selected)fitDistrictMap(selected);
  }
  function renderMap() {
    const [min,max]=extent();$("district-color-key").innerHTML=`<span>${number(min)}</span><i></i><span>${number(max)} ${esc(meta().unit)}</span><span class="no-data-key">No data</span>`;
    if(mapFailed || !window.maplibregl){renderFallbackMap();$("district-map-message").textContent="Basemap unavailable · boundary view";return;}
    if(districtMap){districtMap.resize();updateDistrictLayers();return;}
    if(!$("dashboard-view").classList.contains("active"))return;
    $("district-map-message").textContent="Loading basemap…";
    try {
      districtMap=new maplibregl.Map({container:"district-map",style:"https://tiles.openfreemap.org/styles/dark",center:[114.16,22.35],zoom:9.5,minZoom:8,maxZoom:15,pitch:0,attributionControl:false});
      districtMap.addControl(new maplibregl.NavigationControl({showCompass:false}),"top-right");
      districtMap.addControl(new maplibregl.AttributionControl({compact:true}),"bottom-right");
      districtMap.scrollZoom.disable();
      districtMap.on("load",()=>{
        tintBasemapWater(districtMap);
        mapReady=true;$("district-map-message").textContent="";
        districtMap.addSource("district-statistics",{type:"geojson",data:districtFeatures()});
        const labels= districtMap.getStyle().layers.find(layer=>layer.type==="symbol"&&layer.layout?.["text-field"])?.id;
        districtMap.addLayer({id:"district-fill",type:"fill",source:"district-statistics",paint:{"fill-color":["get","colour"],"fill-opacity":["case",["get","hasData"],.58,.04]}},labels);
        districtMap.addLayer({id:"district-boundary",type:"line",source:"district-statistics",paint:{"line-color":"#5d789e","line-width":1.1,"line-opacity":.7}},labels);
        districtMap.addLayer({id:"district-selection",type:"line",source:"district-statistics",filter:["==",["get","id"],selected],paint:{"line-color":"#a5e0cf","line-width":3,"line-opacity":1}});
        const labelPositions={A:[114.14,22.28],B:[114.182,22.276],C:[114.224,22.28],D:[114.18,22.235],E:[114.166,22.308],F:[114.155,22.333],G:[114.19,22.325],H:[114.205,22.35],J:[114.235,22.31],K:[114.09,22.37],L:[113.97,22.393],M:[114.025,22.45],N:[114.15,22.51],P:[114.20,22.455],Q:[114.28,22.385],R:[114.20,22.383],S:[114.107,22.35],T:[113.975,22.255]};
        districtMap.addSource("district-name-labels",{type:"geojson",data:{type:"FeatureCollection",features:data.districts.map(d=>({type:"Feature",properties:{id:d.id,name:d.name},geometry:{type:"Point",coordinates:labelPositions[d.id]}}))}});
        districtMap.addLayer({id:"district-names",type:"symbol",source:"district-name-labels",minzoom:8,layout:{"text-field":["get","name"],"text-size":["interpolate",["linear"],["zoom"],8,11,12,14],"text-font":["Noto Sans Regular"],"text-max-width":8,"text-padding":5},paint:{"text-color":"#e3f1ec","text-halo-color":"#15252b","text-halo-width":1.5}});

        districtMap.on("click","district-fill",event=>{const id=event.features?.[0]?.properties.id;if(id)chooseDistrict(id)});
        districtMap.on("mouseenter","district-fill",()=>{districtMap.getCanvas().style.cursor="pointer"});
        districtMap.on("mousemove","district-fill",event=>{
          const props=event.features?.[0]?.properties;if(!props)return;
          const d=data.districts.find(d=>d.id===props.id),v=value(d);
          const content=document.createElement("div");content.className="district-map-tooltip";
          const title=document.createElement("strong");title.textContent=d.name;
          const reading=document.createElement("span");reading.textContent=Number.isFinite(v)?`${meta().label}: ${number(v)} ${meta().unit}`:"No valid metric data";
          const samples=document.createElement("small");samples.textContent=`${number(d.metrics[metric].count)} valid samples · click to explore`;
          content.append(title,reading,samples);
          if(!mapPopup)mapPopup=new maplibregl.Popup({closeButton:false,closeOnClick:false,className:"district-hover-popup",offset:12});
          mapPopup.setLngLat(event.lngLat).setDOMContent(content).addTo(districtMap);
        });
        districtMap.on("mouseleave","district-fill",()=>{districtMap.getCanvas().style.cursor="";mapPopup?.remove()});
        updateDistrictLayers();
      });
      districtMap.on("error",()=>{ $("district-map-message").textContent=mapReady?"Some basemap tiles are unavailable. Try again later.":"Basemap is loading slowly. Check your network."; });
      districtMap.on("idle",()=>{ if(mapReady)$("district-map-message").textContent=""; });
      mapSizeObserver=new ResizeObserver(()=>{if(districtMap && $("district-map").clientWidth){districtMap.resize();if(mapReady)fitDistrictMap(selected)}});mapSizeObserver.observe($("district-map"));
    }catch(error){districtMap?.remove();districtMap=null;mapFailed=true;renderFallbackMap();$("district-map-message").textContent="Basemap unavailable · boundary view";}
  }
  function renderFallbackMap() {
    const coords=geometry.features.flatMap(f=>(f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates).flat(2));
    const xs=coords.map(p=>p[0]),ys=coords.map(p=>p[1]),minX=Math.min(...xs),maxY=Math.max(...ys),maxX=Math.max(...xs),minY=Math.min(...ys);
    const scale=Math.min(590/((maxX-minX)*Math.cos(22.3*Math.PI/180)),310/(maxY-minY));
    const project=p=>[25+(p[0]-minX)*Math.cos(22.3*Math.PI/180)*scale,20+(maxY-p[1])*scale];
    $("district-map").innerHTML=`<svg viewBox="0 0 640 350" aria-label="Interactive Hong Kong district map">${geometry.features.map(f=>{
      const id=f.properties["地區號碼"],d=data.districts.find(d=>d.id===id),polygons=f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
      const path=polygons.map(poly=>poly.map(ring=>ring.map((p,i)=>{const [x,y]=project(p);return `${i?"L":"M"}${x.toFixed(2)},${y.toFixed(2)}`}).join("")+"Z").join("")).join("");
      const label=`${d.name}: ${number(value(d))} ${meta().unit}; ${d.records} samples`;
      return `<path d="${path}" fill="${colour(value(d))}" fill-rule="evenodd" stroke="${selected===id?"#a5e0cf":"#fff"}" stroke-width="${selected===id?2.5:.8}" data-district="${id}" tabindex="0" role="button" aria-label="${esc(label)}"><title>${esc(label)}</title></path>`;
    }).join("")}</svg>`;
    const [min,max]=extent();$("district-color-key").innerHTML=`<span>${number(min)}</span><i></i><span>${number(max)} ${esc(meta().unit)}</span><span class="no-data-key">No data</span>`;
  }
  function renderRanking() {
    const sorted=[...data.districts].sort((a,b)=>(value(b)??-Infinity)-(value(a)??-Infinity));
    const [min,max]=extent();const baseline=Math.min(0,min),span=Math.max(1,max-baseline);
    $("district-ranking").innerHTML=sorted.map(d=>`<button class="district-bar-row ${d.id===selected?"is-selected":""}" data-district="${d.id}" type="button" title="${esc(d.name)}: ${number(value(d))} ${esc(meta().unit)}, ${d.metrics[metric].count} valid samples"><span>${esc(d.name)}</span><i><b style="width:${Number.isFinite(value(d))?Math.max(2,100*(value(d)-baseline)/span):0}%;background:${colour(value(d))}"></b></i><strong>${number(value(d))}</strong></button>`).join("");
  }
  function renderTrend() {
    const points=data.trend.map(p=>({time:p.time,value:p.metrics[metric].avg,count:p.metrics[metric].count}));const valid=points.filter(p=>Number.isFinite(p.value));
    if(!valid.length){$("district-trend").innerHTML='<div class="district-empty">No valid observations for this district, metric and date range.</div>';return;}
    const timestamp=t=>Date.parse(t+(granularity==="hour"?":00:00Z":granularity==="month"?"-01T00:00:00Z":"T00:00:00Z"));
    const values=valid.map(p=>p.value),min=Math.min(...values),max=Math.max(...values),span=Math.max(1,max-min),low=min-span*.12,high=max+span*.12;
    const first=timestamp(points[0].time),last=timestamp(points.at(-1).time),timeSpan=Math.max(1,last-first);
    const chartWidth=Math.max(300, $("district-trend").clientWidth||1040),plotWidth=chartWidth-88,right=chartWidth-24;
    const x=t=>64+(last===first?plotWidth/2:(timestamp(t)-first)/timeSpan*plotWidth),y=v=>210-(v-low)/(high-low)*175;
    let path="",previous=null;
    for(const p of points){if(!Number.isFinite(p.value)){previous=null;continue}const next=previous?new Date(timestamp(previous.time)):null;if(next){if(granularity==="hour")next.setUTCHours(next.getUTCHours()+1);else if(granularity==="day")next.setUTCDate(next.getUTCDate()+1);else next.setUTCMonth(next.getUTCMonth()+1)}
      path+=`${previous&&timestamp(p.time)===next.getTime()?"L":"M"}${x(p.time)},${y(p.value)} `;previous=p;
    }
    $("district-trend").innerHTML=`<svg viewBox="0 0 ${chartWidth} 260" role="img" aria-label="${esc(meta().label)} trend with ${valid.length} observed time buckets">${[0,1,2,3,4].map(i=>{const v=low+(high-low)*i/4;return `<line x1="64" x2="${right}" y1="${y(v)}" y2="${y(v)}" stroke="#40545c"/><text x="55" y="${y(v)+4}" text-anchor="end">${number(v)}</text>`}).join("")}<path d="${path}" fill="none" stroke="#a5e0cf" stroke-width="2.5"/>${valid.map(p=>`<circle cx="${x(p.time)}" cy="${y(p.value)}" r="3.5" fill="#a5e0cf"><title>${esc(p.time.replace("T"," "))}: ${number(p.value)} ${esc(meta().unit)} · n=${p.count}</title></circle>`).join("")}${[points[0],...(points.length>1?[points.at(-1)]:[])].map((p,i)=>`<text x="${i?right:64}" y="245" text-anchor="${i?"end":"start"}">${esc(p.time.replace("T"," "))}</text>`).join("")}</svg>`;
  }
  function miniBars(indicator) {
    const points = data.trend.map(bucket => {
      const time = bucket.time;
      const start = Date.parse(time + (granularity === "hour" ? ":00:00Z" : granularity === "month" ? "-01T00:00:00Z" : "T00:00:00Z"));
      const end = new Date(start);
      if (granularity === "hour") end.setUTCHours(end.getUTCHours()+1);
      else if (granularity === "day") end.setUTCDate(end.getUTCDate()+1);
      else end.setUTCMonth(end.getUTCMonth()+1);
      return {time,start,end:+end,...bucket.metrics[indicator.id]};
    });
    const valid = points.filter(point => Number.isFinite(point.avg));
    if (!valid.length) return '<span class="spark-empty">No observations</span>';

    const first = points[0].start;
    const duration = points.at(-1).end - first;
    const min = valid.reduce((v,p) => Math.min(v,p.avg),0);
    const max = valid.reduce((v,p) => Math.max(v,p.avg),0);
    const x = time => 2 + 176 * (time-first)/duration;
    const y = value => 39 - 35 * (value-min)/(max-min || 1);
    const baseline = y(0);
    const bars = valid.map(point => {
      const left = x(point.start), right = x(point.end);
      const width = Math.max(1.2, Math.min(18,(right-left)*.78));
      const top = Math.min(y(point.avg),baseline);
      const height = Math.max(1.3,Math.abs(y(point.avg)-baseline));
      const time = point.time.replace("T"," ") + (granularity === "hour" ? ":00" : "");
      const tooltip = `${time} · ${number(point.avg)}${indicator.unit ? " " + indicator.unit : ""}`;
      return `<rect class="metric-mini-bar" x="${(left+right-width)/2}" y="${top}" width="${width}" height="${height}" rx="0.6"><title>${esc(tooltip)}</title></rect>`;
    }).join("");
    return `<svg viewBox="0 0 180 42" preserveAspectRatio="none" role="img" aria-label="${esc(indicator.label)} time bucket means, missing buckets are blank"><path d="M2 ${baseline}H178" stroke="#dbe6f5" stroke-width="1"/>${bars}</svg>`;
  }
  function renderCards() {
    $("district-metric-cards").innerHTML=data.metrics.map(m=>{
      const v=data.summary.metrics[m.id];
      return `<button type="button" class="district-metric-card ${m.id===metric?"is-active":""}" data-metric="${m.id}" aria-pressed="${m.id===metric}">
        <span class="metric-group">${esc(m.group)}</span>
        <h3>${esc(m.label)}<small>${esc(m.unit)}</small></h3>
        <strong>${number(v.avg)}</strong>
        <span class="metric-mini-chart">${miniBars(m)}</span>
        <span class="metric-range">Min ${number(v.min)} <b>·</b> P95 ${number(v.p95)} <b>·</b> Max ${number(v.max)}</span>
      </button>`;
    }).join("");
  }
  function renderMatrix() {
    const rows = data.districts.map(d => {
      const isSelected = selected !== "all" && d.id === selected;
      const cells = data.metrics.map(m => {
        const v = d.metrics[m.id];
        const [min, max] = extent(m.id);
        const ink = Number.isFinite(v.avg) && max !== min && (v.avg - min) / (max - min) > .6 ? "#fff" : "#183457";
        const current = isSelected && m.id === metric ? ' class="matrix-current" aria-current="true"' : "";
        return `<td${current} style="background:${colour(v.avg,m.id)};color:${ink}" title="${esc(d.name)} · ${esc(m.label)}: ${number(v.avg)} ${esc(m.unit)}; ${v.count} valid samples">${number(v.avg)}</td>`;
      }).join("");
      return `<tr class="${isSelected ? "matrix-selected" : ""}"><th scope="row"><button type="button" data-district="${d.id}" aria-pressed="${isSelected}">${esc(d.name)}</button></th>${cells}</tr>`;
    }).join("");
    $("district-matrix").innerHTML = `<table><thead><tr><th scope="col">District</th>${data.metrics.map(m => `<th scope="col">${esc(m.label)}<small>${esc(m.unit)}</small></th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
  }
  return {init,load,render};
})();
