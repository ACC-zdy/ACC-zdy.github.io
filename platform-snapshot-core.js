/* Generated from original platform pure query functions. */
const METRICS=["pm1p0","pm2p5","pm4p0","pm10p0","co2","voc_index","nox_index","spec_co_ppb","spec_no2_ppb","spec_o3_ppb","sen66_temperature","sen66_humidity","fan1_rpm","fan2_rpm"];
const core=(()=>{const matchedSegmentCache=new Map();
function round(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
}

function summarize(values) {
  const valid = values.filter((value) => Number.isFinite(value));
  if (!valid.length) return { count: 0, avg: null, min: null, max: null, p95: null };
  const sorted = [...valid].sort((a, b) => a - b);
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  const sum = valid.reduce((total, value) => total + value, 0);
  return {
    count: valid.length,
    avg: round(sum / valid.length),
    min: round(sorted[0]),
    max: round(sorted[sorted.length - 1]),
    p95: round(sorted[p95Index])
  };
}

function getDateRange(params) {
  return { startDate: params.get("startDate") || "", endDate: params.get("endDate") || "" };
}

function inDateRange(value, range) {
  const date = value ? value.slice(0, 10) : "";
  if (range.startDate && date < range.startDate) return false;
  if (range.endDate && date > range.endDate) return false;
  return true;
}

function filterObservations(data, range) {
  return data.observations.filter((row) => inDateRange(row.timestamp, range));
}

function filterSegments(data, range) {
  return data.roadSegments.filter((segment) => inDateRange(segment.startTime, range) || inDateRange(segment.endTime, range));
}

function filterSessions(data, range) {
  return data.sessions.filter((session) => inDateRange(session.startTime, range) || inDateRange(session.endTime, range));
}

function boundsForRows(rows) {
  const located = rows.filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon));
  if (!located.length) return null;
  return {
    minLat: Math.min(...located.map((row) => row.lat)),
    maxLat: Math.max(...located.map((row) => row.lat)),
    minLon: Math.min(...located.map((row) => row.lon)),
    maxLon: Math.max(...located.map((row) => row.lon))
  };
}

function buildOverview(data, range) {
  const rows = filterObservations(data, range);
  return {
    generatedAt: data.overview.generatedAt,
    sourceFiles: data.overview.sourceFiles,
    totalRows: rows.length,
    locatedRows: rows.filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon)).length,
    bounds: boundsForRows(rows),
    metrics: Object.fromEntries(METRICS.map((metric) => [metric, summarize(rows.map((row) => row[metric]))])),
    filters: range
  };
}

const referenceBands = {
  pm2p5: [9, 35.4, 55.4, 125.4, 225.4],
  pm10p0: [54, 154, 254, 354, 424],
  spec_no2_ppb: [53, 100, 360, 649, 1249],
  spec_o3_ppb: [54, 70, 85, 105, 200]
};
const bandKeys = ["good", "moderate", "unhealthy-sensitive", "unhealthy", "very-unhealthy", "hazardous"];
function qualityForMetric(metric, value) {
  if (!Number.isFinite(value)) return "unknown";
  const thresholds = referenceBands[metric];
  if (!thresholds) return "numeric";
  if (value < 0) return "unknown";
  const precision = metric === "pm2p5" ? 10 : 1;
  const concentration = Math.floor(value * precision) / precision;
  const index = thresholds.findIndex((limit) => concentration <= limit);
  return bandKeys[index < 0 ? 5 : index];
}

function roadLevelForSegment(segment) {
  const points = segment.pointCount || segment.path?.length || 0;
  const pm25 = segment.metrics?.pm2p5;
  if (points >= 18 || (Number.isFinite(pm25) && pm25 > 35.4)) return "arterial";
  if (points >= 10) return "collector";
  return "local";
}

function enrichSegment(segment, metric) {
  const displayValue = segment.metrics?.[metric];
  const suffix = segment.id.split("-seg-").at(-1) || segment.id;
  return {
    ...segment,
    displayValue,
    quality: qualityForMetric(metric, displayValue),
    roadLevel: segment.roadLevel || roadLevelForSegment(segment),
    roadName: segment.roadName || `Road Segment ${suffix}`,
    matchMethod: segment.matchMethod || "chunked-gnss-v0",
    mapMatchingStatus: segment.mapMatchingStatus || "fallback"
  };
}

function roadSegmentsForApi(data, range, metric, filters = {}) {
  return filterSegments(data, range)
    .map((segment) => matchedSegmentCache.get(segment.id) || segment)
    .map((segment) => enrichSegment(segment, metric))
    .filter((segment) => !filters.level || filters.level === "all" || segment.roadLevel === filters.level)
    .filter((segment) => !filters.quality || filters.quality === "all" || segment.quality === filters.quality);
}

function segmentBounds(segment) {
  const lats = segment.path.map((point) => point[0]);
  const lons = segment.path.map((point) => point[1]);
  return { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLon: Math.min(...lons), maxLon: Math.max(...lons) };
}

function buildSensorStatus(rows, metric, label, unit) {
  const validRows = rows.filter((row) => Number.isFinite(row[metric]));
  const latest = validRows.at(-1);
  const coverage = rows.length ? validRows.length / rows.length : 0;
  return {
    id: metric,
    label,
    unit,
    status: !latest ? "offline" : coverage < 0.3 ? "warning" : "online",
    latest: latest ? round(latest[metric]) : null,
    latestAt: latest?.timestamp ?? null,
    coverage: round(coverage * 100, 1),
    summary: summarize(validRows.map((row) => row[metric]))
  };
}

function buildSensors(data, range) {
  const rows = filterObservations(data, range);
  return [
    buildSensorStatus(rows, "pm2p5", "PM2.5", "ug/m3"),
    buildSensorStatus(rows, "pm10p0", "PM10", "ug/m3"),
    buildSensorStatus(rows, "co2", "CO2", "ppm"),
    buildSensorStatus(rows, "voc_index", "VOC Index", ""),
    buildSensorStatus(rows, "nox_index", "NOx Index", ""),
    buildSensorStatus(rows, "spec_co_ppb", "CO", "ppb"),
    buildSensorStatus(rows, "spec_no2_ppb", "NO2", "ppb"),
    buildSensorStatus(rows, "spec_o3_ppb", "O3", "ppb"),
    buildSensorStatus(rows, "fan1_rpm", "Fan 1", "rpm"),
    buildSensorStatus(rows, "fan2_rpm", "Fan 2", "rpm")
  ];
}

function toLineGeoJson(segments, metric) {
  return {
    type: "FeatureCollection",
    features: segments.map((segment) => ({
      type: "Feature",
      id: segment.id,
      properties: {
        id: segment.id,
        sourceFile: segment.sourceFile,
        pointCount: segment.pointCount,
        startTime: segment.startTime,
        endTime: segment.endTime,
        value: segment.metrics[metric],
        displayValue: segment.displayValue,
        pm2p5: segment.metrics.pm2p5,
        pm10p0: segment.metrics.pm10p0,
        co2: segment.metrics.co2,
        no2: segment.metrics.spec_no2_ppb,
        o3: segment.metrics.spec_o3_ppb,
        quality: segment.quality,
        roadLevel: segment.roadLevel,
        roadName: segment.roadName,
        matchMethod: segment.matchMethod,
        matchedRoadId: segment.matchedRoadId || segment.id,
        mapMatchingStatus: segment.mapMatchingStatus || "fallback",
        meanMatchDistanceMetres: segment.meanMatchDistanceMetres ?? null,
        ambiguousPoints: segment.ambiguousPoints ?? 0
      },
      geometry: segment.geometry || { type: "LineString", coordinates: segment.path.map((point) => [point[1], point[0]]) }
    }))
  };
}

function buildGrid(data, range, metric, resolution = 18) {
  const rows = filterObservations(data, range).filter(
    (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon) && row.lat >= 22.13 && row.lat <= 22.57 && row.lon >= 113.82 && row.lon <= 114.48 && Number.isFinite(row[metric])
  );
  const bounds = boundsForRows(rows);
  if (!bounds) return { type: "FeatureCollection", features: [], interpolation: { method: "idw-v0", metric, resolution } };

  const latStep = Math.max(0.000001, (bounds.maxLat - bounds.minLat) / resolution);
  const lonStep = Math.max(0.000001, (bounds.maxLon - bounds.minLon) / resolution);
  const features = [];
  for (let rowIndex = 0; rowIndex < resolution; rowIndex += 1) {
    for (let colIndex = 0; colIndex < resolution; colIndex += 1) {
      const minLat = bounds.minLat + latStep * rowIndex;
      const maxLat = minLat + latStep;
      const minLon = bounds.minLon + lonStep * colIndex;
      const maxLon = minLon + lonStep;
      const value = inverseDistance(rows, (minLat + maxLat) / 2, (minLon + maxLon) / 2, metric);
      if (value === null) continue;
      features.push({
        type: "Feature",
        properties: { value: round(value), metric, quality: qualityForMetric(metric, value), interpolationMethod: "idw-v0" },
        geometry: { type: "Polygon", coordinates: [[[minLon, minLat], [maxLon, minLat], [maxLon, maxLat], [minLon, maxLat], [minLon, minLat]]] }
      });
    }
  }
  return { type: "FeatureCollection", features, interpolation: { method: "idw-v0", metric, resolution }, bounds };
}

function inverseDistance(rows, lat, lon, metric) {
  const nearest = rows
    .map((row) => {
      const dLat = (row.lat - lat) * 111000;
      const dLon = (row.lon - lon) * 111000 * Math.cos((lat * Math.PI) / 180);
      return { value: row[metric], distance: Math.max(1, Math.hypot(dLat, dLon)) };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 12);
  if (!nearest.length || nearest[0].distance > 300) return null;
  const weighted = nearest.reduce(
    (acc, item) => {
      const weight = 1 / (item.distance * item.distance);
      acc.sum += item.value * weight;
      acc.weight += weight;
      return acc;
    },
    { sum: 0, weight: 0 }
  );
  return weighted.weight ? weighted.sum / weighted.weight : null;
}


return {getDateRange,filterObservations,filterSessions,buildOverview,qualityForMetric,roadSegmentsForApi,toLineGeoJson,buildGrid};})();
const makeDistrict=(geo)=>{const metrics = [
  ["pm1p0","PM1","µg/m³","Particles"], ["pm2p5","PM2.5","µg/m³","Particles"], ["pm4p0","PM4","µg/m³","Particles"], ["pm10p0","PM10","µg/m³","Particles"],
  ["co2","CO₂","ppm","Gases"], ["voc_index","VOC index","","Gases"], ["nox_index","NOx index","","Gases"], ["spec_co_ppb","CO","ppb","Gases"], ["spec_no2_ppb","NO₂","ppb","Gases"], ["spec_o3_ppb","O₃","ppb","Gases"],
  ["sen66_temperature","Temperature","°C","Environment"], ["sen66_humidity","Humidity","%","Environment"]
].map(([id,label,unit,group]) => ({id,label,unit,group}));
function ringContains(ring, x, y) {
  let inside = false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [a,b]=ring[i], [c,d]=ring[j];
    if (Math.abs((x-a)*(d-b)-(y-b)*(c-a))<1e-12 && x>=Math.min(a,c)&&x<=Math.max(a,c)&&y>=Math.min(b,d)&&y<=Math.max(b,d)) return true;
    if ((b>y)!==(d>y) && x < (c-a)*(y-b)/(d-b)+a) inside=!inside;
  }
  return inside;
}
function polygonContains(rings,x,y) { return ringContains(rings[0],x,y) && !rings.slice(1).some((ring)=>ringContains(ring,x,y)); }
const districts = geo.features.map((f)=>{
  const polygons=f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
  const points=polygons.flat(2);
  return { id:f.properties["地區號碼"], name:f.properties.District.replace(/ District$/,""), nameZH:f.properties["地區"], polygons, bounds: [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))] };
}).sort((a,b)=>a.id.localeCompare(b.id));
const locations=new Map();
function locate(lon,lat) {
  if(!Number.isFinite(lon)||!Number.isFinite(lat)) return null;
  const key=lon+","+lat;if(locations.has(key))return locations.get(key);
  const match=districts.find(d=>lon>=d.bounds[0]&&lon<=d.bounds[2]&&lat>=d.bounds[1]&&lat<=d.bounds[3]&&d.polygons.some(p=>polygonContains(p,lon,lat)));
  if(locations.size>100000)locations.clear();locations.set(key,match?.id||null);return match?.id||null;
}
function summarize(rows) {
  return Object.fromEntries(metrics.map(m=>{
    const values=rows.map(r=>r[m.id]).filter(Number.isFinite).sort((a,b)=>a-b);
    return [m.id,{count:values.length,avg:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,min:values[0]??null,max:values.at(-1)??null,p95:values.length?values[Math.ceil(values.length*.95)-1]:null,coverage:rows.length?values.length/rows.length*100:0}];
  }));
}
function buildDistrictStats(data, params) {
  const start=params.get("startDate")||"",end=params.get("endDate")||"",selected=params.get("district")||"all",granularity=params.get("granularity")||"day";
  if(!["hour","day","month"].includes(granularity))throw new Error("Invalid granularity");
  if(selected!=="all"&&!districts.some(d=>d.id===selected))throw new Error("Invalid district");
  function hourBound(value, isEnd) {
    if (!value) return "";
    if (!/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):00)?$/.test(value)) throw new Error("Select a date and a whole hour");
    const date = value.slice(0,10), parsed = new Date(date + "T00:00:00Z");
    if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0,10) !== date) throw new Error("Invalid date");
    return value.length === 10 ? date + (isEnd ? "T23" : "T00") : value.slice(0,13);
  }
  const firstHour=hourBound(start,false), lastHour=hourBound(end,true);
  if (firstHour && lastHour && firstHour > lastHour) throw new Error("Start hour must not be later than end hour");
  const rows=data.observations.filter(r=>{const hour=(r.timestamp||"").slice(0,13);return (!firstHour||hour>=firstHour)&&(!lastHour||hour<=lastHour)});
  const groups=new Map(districts.map(d=>[d.id,[]]));let missingLocation=0,outsideBoundary=0;
  for(const r of rows){if(!Number.isFinite(r.lat)||!Number.isFinite(r.lon)){missingLocation++;continue}const id=locate(r.lon,r.lat);if(id)groups.get(id).push(r);else outsideBoundary++;}
  const result=districts.map(d=>{const records=groups.get(d.id);return {id:d.id,name:d.name,nameZH:d.nameZH,records:records.length,devices:new Set(records.map(r=>r.deviceId).filter(id=>id&&id!=="unassigned")).size,metrics:summarize(records)}});
  const included=[...groups.values()].flat();const scoped=selected==="all"?included:groups.get(selected);
  const buckets=new Map();for(const r of scoped){if(!r.timestamp)continue;const key=r.timestamp.slice(0,{hour:13,day:10,month:7}[granularity]);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(r)}
  return {metrics,districts:result,selected,granularity,summary:{records:scoped.length,hongKongRecords:included.length,totalRecords:rows.length,missingLocation,outsideBoundary,coveredDistricts:result.filter(d=>d.records>0).length,devices:new Set(scoped.map(r=>r.deviceId).filter(id=>id&&id!=="unassigned")).size,metrics:summarize(scoped)},trend:[...buckets.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([time,records])=>({time,records:records.length,metrics:summarize(records)})),source:"Hong Kong Home Affairs Department district boundaries", filters:{startDate:start,endDate:end}};
}
return {buildDistrictStats,locate,ringContains,polygonContains};};
const makeDevices=()=>{const definitions = [
  ["pm1p0", "PM1", "µg/m³"], ["pm2p5", "PM2.5", "µg/m³"], ["pm4p0", "PM4", "µg/m³"], ["pm10p0", "PM10", "µg/m³"],
  ["co2", "CO₂", "ppm"], ["voc_index", "VOC index", ""], ["nox_index", "NOx index", ""],
  ["spec_co_ppb", "CO", "ppb"], ["spec_no2_ppb", "NO₂", "ppb"], ["spec_o3_ppb", "O₃", "ppb"],
  ["sen66_temperature", "Temperature", "°C"], ["sen66_humidity", "Humidity", "%"], ["fan1_rpm", "Fan 1", "rpm"], ["fan2_rpm", "Fan 2", "rpm"]
];
function createDeviceStore(database, timeoutMs = 300000) {
  function sync(payload, now = Date.now()) {
    if (!payload || !Array.isArray(payload.devices) || !payload.devices.length || payload.devices.length > 100) throw new Error("devices must contain 1–100 entries");
    const seen = new Set();
    const validated = payload.devices.map((d) => {
      if (!d || typeof d.deviceId !== "string" || !/^[A-Za-z0-9_.:-]{1,100}$/.test(d.deviceId) || d.deviceId === "unassigned" || ["__proto__", "constructor", "prototype"].includes(d.deviceId) || seen.has(d.deviceId)) throw new Error("Invalid or duplicate deviceId");
      seen.add(d.deviceId);
      if (typeof d.observedAt !== "string" || !/(Z|[+-]\d{2}:\d{2})$/.test(d.observedAt) || !Number.isFinite(Date.parse(d.observedAt)) || Date.parse(d.observedAt) > now + 60000) throw new Error("observedAt must be ISO time with timezone, no more than 60 seconds in the future");
      if (!["online", "warning", "offline"].includes(d.status)) throw new Error("Invalid status");
      if (d.batteryPercent !== undefined && (typeof d.batteryPercent !== "number" || !Number.isFinite(d.batteryPercent) || d.batteryPercent < 0 || d.batteryPercent > 100)) throw new Error("batteryPercent must be 0–100");
      if (d.message !== undefined && (typeof d.message !== "string" || d.message.length > 300)) throw new Error("message must be up to 300 characters");
      return { deviceId: d.deviceId, observedAt: new Date(d.observedAt).toISOString(), status: d.status, batteryPercent: d.batteryPercent ?? null, message: d.message || "", receivedAt: new Date(now).toISOString() };
    });
    return database.saveStatuses(validated);
  }
  function devices(data, range = {}, now = Date.now()) {
    const states = new Map(database.readStatuses().map(status => [status.deviceId, status]));
    const groups = new Map();
    for (const row of data.observations) {
      const id = row.deviceId || "unassigned";
      if (!groups.has(id)) groups.set(id, []);
      const date = (row.timestamp || "").slice(0, 10);
      if ((!range.startDate || date >= range.startDate) && (!range.endDate || date <= range.endDate)) groups.get(id).push(row);
    }
    for (const id of states.keys()) if (!groups.has(id)) groups.set(id, []);
    return [...groups.entries()].map(([id, rows]) => {
      rows.sort((a,b) => (a.timestamp || "").localeCompare(b.timestamp || ""));
      const live = states.get(id);
      const stale = live && now - Date.parse(live.observedAt) > timeoutMs;
      const status = !live ? "unknown" : stale ? "offline" : live.status;
      return { id, name: id === "unassigned" ? "Unassigned device" : id, status, sync: live || null, stale: Boolean(stale), recordCount: rows.length, fileCount: new Set(rows.map(r => r.sourceFile).filter(name => !name.startsWith("device:"))).size, latestAt: rows.at(-1)?.timestamp || null,
        metrics: definitions.map(([key, label, unit]) => {
          const valid = rows.filter((r) => Number.isFinite(r[key])); const values = valid.map((r) => r[key]);
          return { id: key, label, unit, count: values.length, coverage: rows.length ? 100 * values.length / rows.length : 0, latest: valid.at(-1)?.[key] ?? null, latestAt: valid.at(-1)?.timestamp || null, avg: values.length ? values.reduce((a,b) => a+b,0)/values.length : null, min: values.length ? values.reduce((a,b) => Math.min(a,b),Infinity) : null, max: values.length ? values.reduce((a,b) => Math.max(a,b),-Infinity) : null };
        }) };
    }).sort((a,b) => a.id.localeCompare(b.id));
  }
  return { sync, devices, timeoutMs };
}
return {createDeviceStore};};
const viewport=(()=>{const WEST = 113.82, SOUTH = 22.13, EAST = 114.48, NORTH = 22.57;
const X = 111320 * Math.cos(22.3 * Math.PI / 180), Y = 111320;
const RADIUS = 300, MAX_CELLS = 6000;
const LEVELS = [1000, 250, 62.5, 31.25];
const project = (lon, lat) => [(lon - WEST) * X, (lat - SOUTH) * Y];

function buildViewportGrid(rows, metric, zoom, bbox, classify) {
  const [west, south, east, north] = bbox;
  let level = zoom >= 16 ? 3 : zoom >= 14 ? 2 : zoom >= 12 ? 1 : 0;
  const [left, bottom] = project(Math.max(WEST, west), Math.max(SOUTH, south));
  const [right, top] = project(Math.min(EAST, east), Math.min(NORTH, north));
  const limits = size => [Math.floor(left/size), Math.floor(bottom/size), Math.ceil(right/size), Math.ceil(top/size)];
  let bounds = limits(LEVELS[level]);
  while (level && (bounds[2]-bounds[0])*(bounds[3]-bounds[1]) > MAX_CELLS) bounds = limits(LEVELS[--level]);
  const size = LEVELS[level], features = [];
  const result = {type:"FeatureCollection", features, interpolation:{method:"idw-viewport-v1", metric, cellMetres:size, radiusMetres:RADIUS}};
  if (left >= right || bottom >= top) return result;

  const buckets = new Map();
  const key = (x,y) => x + "," + y;
  for (const row of rows) {
    const value = row[metric];
    if (!Number.isFinite(value) || !Number.isFinite(row.lon) || !Number.isFinite(row.lat) ||
        row.lon < WEST || row.lon > EAST || row.lat < SOUTH || row.lat > NORTH) continue;
    const [x,y] = project(row.lon,row.lat);
    if (x < bounds[0]*size-RADIUS || x > bounds[2]*size+RADIUS ||
        y < bounds[1]*size-RADIUS || y > bounds[3]*size+RADIUS) continue;
    const bucket = key(Math.floor(x/RADIUS), Math.floor(y/RADIUS));
    if (!buckets.has(bucket)) buckets.set(bucket, []);
    buckets.get(bucket).push({x,y,value});
  }
  if (!buckets.size) return result;

  const [maxX,maxY] = project(EAST,NORTH);
  for (let j=bounds[1]; j<bounds[3]; j++) for (let i=bounds[0]; i<bounds[2]; i++) {
    const x0=i*size, y0=j*size, x1=Math.min(x0+size,maxX), y1=Math.min(y0+size,maxY);
    const x=(x0+x1)/2, y=(y0+y1)/2, nearest=[];
    const bx=Math.floor(x/RADIUS), by=Math.floor(y/RADIUS);
    for (let a=bx-1;a<=bx+1;a++) for (let b=by-1;b<=by+1;b++) {
      for (const point of buckets.get(key(a,b)) || []) {
        const d=(point.x-x)**2+(point.y-y)**2;
        if (d>RADIUS**2 || (nearest.length===12 && d>=nearest[11].d)) continue;
        let n=nearest.length;
        while (n && nearest[n-1].d>d) n--;
        nearest.splice(n,0,{d,value:point.value});
        if (nearest.length>12) nearest.pop();
      }
    }
    if (!nearest.length) continue;
    let sum=0, weights=0;
    for (const point of nearest) {
      const weight=1/Math.max(1,point.d);
      sum+=point.value*weight; weights+=weight;
    }
    const value=sum/weights, w=WEST+x0/X, e=WEST+x1/X, s=SOUTH+y0/Y, n=SOUTH+y1/Y;
    features.push({type:"Feature", id:level+":"+i+":"+j,
      properties:{value:Number(value.toFixed(2)),metric,quality:classify(metric,value),interpolationMethod:"idw-viewport-v1"},
      geometry:{type:"Polygon",coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]}});
  }
  return result;
}
return {buildViewportGrid};})();
const makeMatching=(snapshot)=>{
 const assignments=()=>snapshot.matching;
 const roads=new Map(snapshot.matchingFeatures.map(feature=>[feature.properties.id,feature]));
 const getMatcher=()=>({roads});
 const strategic=new Set(snapshot.strategicRoadIds);
 const getStrategicRoads=()=>strategic;
 function statistics(data,range,metric,filters,metricIds,classify){
 const cached=assignments(data),engine=getMatcher(),groups=new Map();let total=0,matched=0,ambiguous=0,distanceSum=0,maxDistance=0;
 data.observations.forEach((row,i)=>{const date=(row.timestamp||"").slice(0,10);if(range.startDate&&date<range.startDate||range.endDate&&date>range.endDate)return;total++;const hit=cached.hits[i];if(!hit)return;matched++;ambiguous+=Number(hit.ambiguous);distanceSum+=hit.distanceMetres;maxDistance=Math.max(maxDistance,hit.distanceMetres);if(!groups.has(hit.roadId))groups.set(hit.roadId,[]);groups.get(hit.roadId).push({row,hit,index:i})});
 const segments=[], strategic=getStrategicRoads();
 for(const [id,records] of groups){const feature=engine.roads.get(id),metrics=Object.fromEntries(metricIds.map(key=>{const values=records.map(r=>r.row[key]).filter(Number.isFinite);return [key,values.length?values.reduce((a,b)=>a+b,0)/values.length:null]}));const quality=classify(metric,metrics[metric]);
 const roadLevel=strategic.has(id)?"strategic":"other";
 if(filters.level&&filters.level!=="all"&&filters.level!==roadLevel)continue;if(filters.quality&&filters.quality!=="all"&&filters.quality!==quality)continue;
 const times=records.map(r=>r.row.timestamp).filter(Boolean).sort();const geometry=feature.geometry;
 segments.push({id,matchedRoadId:id,roadName:feature.properties.roadName,routeId:feature.properties.routeId,roadLevel,directionCode:feature.properties.directionCode,elevationCode:feature.properties.elevationCode,path:(geometry.type==="LineString"?geometry.coordinates:geometry.coordinates.flat()).map(p=>[p[1],p[0]]),geometry,sourceFile:[...new Set(records.map(r=>r.row.sourceFile))].length+" source files",pointCount:records.length,startTime:times[0],endTime:times.at(-1),metrics,displayValue:metrics[metric],quality,matchMethod:cached.algorithm,mapMatchingStatus:"matched",meanMatchDistanceMetres:records.reduce((s,r)=>s+r.hit.distanceMetres,0)/records.length,ambiguousPoints:records.filter(r=>r.hit.ambiguous).length});
 }
 return {segments,matching:{algorithm:cached.algorithm,radiusMetres:40,totalPoints:total,matchedPoints:matched,unmatchedPoints:total-matched,ambiguousPoints:ambiguous,meanDistanceMetres:matched?distanceSum/matched:null,maxDistanceMetres:maxDistance,matchedRoads:groups.size,networkRoads:engine.roads.size,networkVersion:cached.networkVersion,elapsedMs:cached.elapsedMs}};
}

 return {statistics};};
