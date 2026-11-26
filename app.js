
const state = {
  overview: null,
  sessions: [],
  observations: [],
  sensors: [],
  devices: [],
  selectedDeviceId: null,
  sensorRange: { startDate: "", endDate: "" },
  roadSegments: [],
  roadGeoJson: { type: "FeatureCollection", features: [] },
  selectedGeoJson: { type: "FeatureCollection", features: [] },
  gridGeoJson: { type: "FeatureCollection", features: [] },
  selectedSegment: null,
  selectedAreaIds: null,
  view: "map",
  sensorFilter: "all",
  mapMetric: "pm2p5",
  matching: "nearest",
  showOfficialRoads: true,
  matchingSummary: null,
  roadLevel: "all",
  quality: "all",
  showGrid: false,
  gridOpacity: 0.3,
  trendGranularity: "hour",
  clickPopup: null,
  hoverPopup: null,
  suppressNextMapClick: false,
  map: null,
  mapLoaded: false,
  satelliteBasemap: true,
  mapRange: { startDate: "", endDate: "" },
  dashboardRange: { startDate: "", endDate: "" }
};

const viewCopy = {
  citywide: ["Citywide estimates", "Project road estimates · Jan–Apr 2026"],
  map: ["Road Map", "Road-level air quality and trajectory overview"],
  sensors: ["Sensor Fleet", "Archived device status and per-device sample statistics"],
  dashboard: ["District Dashboard", "Regional patterns across Hong Kong’s 18 administrative districts"]
};

const qualityColors = {
  good: "#1a9850",
  moderate: "#d8a31a",
  "unhealthy-sensitive": "#ea7d24",
  unhealthy: "#c2413b",
  "very-unhealthy": "#8f3f97",
  hazardous: "#7e0023",
  numeric: "#3388aa",
  unknown: "#8a96a3",
  network: "#73888e",
  selected: "#254846",
  trend: "#a5e0cf"
};

const qualityText = {
  good: "Good",
  moderate: "Moderate",
  "unhealthy-sensitive": "Sensitive",
  unhealthy: "Unhealthy (reference)",
  "very-unhealthy": "Very unhealthy (reference)",
  hazardous: "Hazardous (reference)",
  numeric: "Numeric scale",
  unknown: "No data"
};

const levelText = {
  strategic: "Strategic route",
  other: "Other official road",
  arterial: "Arterial",
  collector: "Collector",
  local: "Local"
};

const metricMeta = {
  pm1p0: { label: "PM1", unit: "µg/m³", gaugeLabel: "avg. in µg/m³" },
  pm4p0: { label: "PM4", unit: "µg/m³", gaugeLabel: "avg. in µg/m³" },
  voc_index: { label: "VOC", unit: "index", gaugeLabel: "avg. index" },
  nox_index: { label: "NOx", unit: "index", gaugeLabel: "avg. index" },
  spec_co_ppb: { label: "CO", unit: "ppb", gaugeLabel: "avg. in ppb" },
  pm2p5: { label: "PM2.5", unit: "ug/m3", gaugeLabel: "avg. in ug/m3" },
  pm10p0: { label: "PM10", unit: "ug/m3", gaugeLabel: "avg. in ug/m3" },
  sen66_temperature: { label: "TEMP", unit: "C", gaugeLabel: "avg. in C" },
  sen66_humidity: { label: "HUM", unit: "%", gaugeLabel: "avg. in %" },
  spec_no2_ppb: { label: "NO2", unit: "ppb", gaugeLabel: "avg. in ppb" },
  spec_o3_ppb: { label: "O3", unit: "ppb", gaugeLabel: "avg. in ppb" },
  co2: { label: "CO2", unit: "ppm", gaugeLabel: "avg. in ppm" }
};

function fmt(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: digits });
}

function timeRange(start, end) {
  if (!start || !end) return "-";
  return `${start.replace("T", " ").slice(0, 16)} - ${end.replace("T", " ").slice(0, 16)}`;
}

function queryString(params) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== "" && value !== null && value !== undefined) search.set(key, value);
  });
  return search.toString();
}

async function api(path, params = {}) {
  const suffix = queryString(params);
  const response = await fetch(`${path}${suffix ? `?${suffix}` : ""}`);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

function mapParams() {
  const params = { ...state.mapRange, metric: state.mapMetric, level: state.roadLevel, quality: state.quality, matching: state.matching };
  const stops = numericStops[state.mapMetric];
  if (stops && state.quality.startsWith("range-")) {
    const index = Number(state.quality.slice(6));
    params.quality = "all";
    if (index > 0) params.valueMin = stops[index - 1];
    if (index < stops.length) params.valueMax = stops[index];
  }
  return params;
}

async function boot() {
  wireEvents();
  renderValueFilter();
  await loadInitialData();
  renderShell();
  renderSensors();
  renderDashboard();
  renderAverageGauge();
  renderMapTrend();
  renderLegend();
  if(state.view!=="citywide")initMap();
}

async function loadInitialData() {
  state.overview = await api("/api/overview");
  const sessionResult = await api("/api/air-quality/sessions");
  state.sessions = sessionResult.sessions;
  const startDates = state.sessions.map((item) => item.startTime?.slice(0, 10)).filter(Boolean).sort();
  const endDates = state.sessions.map((item) => item.endTime?.slice(0, 10)).filter(Boolean).sort();
  const firstDate = startDates[0] || "";
  const lastDate = endDates.at(-1) || "";
  state.mapRange = { startDate: firstDate, endDate: lastDate };
  state.dashboardRange = { startDate: firstDate ? firstDate + "T00:00" : "", endDate: lastDate ? lastDate + "T23:00" : "" };
  setDateInputs("map", state.mapRange);
  setDateInputs("dashboard", state.dashboardRange);
  await Promise.all([loadMapData(), loadSensorData(), loadDashboardData()]);
}

function wireEvents() {
  document.getElementById("matching-mode").addEventListener("change",async(event)=>{
    state.matching=event.target.value;state.roadLevel="all";document.getElementById("road-level-filter").value="all";
    try { await refreshMapData(); } catch(error) { document.getElementById("map-match-status").textContent=error.message; }
  });
  document.getElementById("official-roads-toggle").addEventListener("change",event=>{state.showOfficialRoads=event.target.checked;updateMapLayers();renderLegend()});
  DistrictDashboard.init();
  document.getElementById("device-table").addEventListener("click", (event) => {
    const button = event.target.closest("[data-device-id]"); if (!button) return;
    state.selectedDeviceId = button.dataset.deviceId; renderSensors();
  });
  document.getElementById("sensor-refresh").addEventListener("click", refreshDevices);
  for (const id of ["sensor-start-date", "sensor-end-date"]) document.getElementById(id).addEventListener("change", () => {
    const range = readDateInputs("sensor");
    if (range.startDate && range.endDate && range.startDate > range.endDate) { document.getElementById("device-sync-note").textContent = "Start date must not be later than end date."; return; }
    state.sensorRange = range; refreshDevices();
  });

  const settings = document.getElementById("map-settings");
  document.getElementById("map-settings-button").addEventListener("click", () => settings.showModal());
  settings.addEventListener("click", (event) => { if (event.target === settings) { const box = settings.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) settings.close(); } });
  document.getElementById("sidebar-toggle").addEventListener("click", (event) => {
    const collapsed = document.body.classList.toggle("sidebar-collapsed");
    event.currentTarget.setAttribute("aria-expanded", String(!collapsed));
    event.currentTarget.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
    requestAnimationFrame(() => { state.map?.resize(); renderMapTrend(); renderSessionChart(); });
  });
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      if(location.hash!==`#${state.view}`)history.pushState(null,"",`#${state.view}`);
      renderShell();
      if (state.view === "sensors") refreshDevices();
      if (state.view === "dashboard") requestAnimationFrame(renderSessionChart);
      if(state.view==="map"&&!state.map)initMap();
      if (state.view === "map" && state.map) {
        state.map.resize();
        requestAnimationFrame(renderMapTrend);
      }
    });
  });

  document.getElementById("sensor-filter").addEventListener("change", (event) => {
    state.sensorFilter = event.target.value;
    renderSensors();
  });

  document.getElementById("map-metric").addEventListener("change", async (event) => {
    state.mapMetric = event.target.value;
    state.quality = "all";
    renderValueFilter();
    await refreshMapData();
  });

  document.getElementById("road-level-filter").addEventListener("change", async (event) => {
    state.roadLevel = event.target.value;
    await refreshMapData();
  });

  document.getElementById("quality-filter").addEventListener("change", async (event) => {
    state.quality = event.target.value;
    await refreshMapData();
  });

  document.getElementById("grid-toggle").addEventListener("change", async (event) => {
    state.showGrid = event.target.checked;
    if (state.showGrid) await loadGridData();
    else {
      gridRequest?.abort();
      document.getElementById("grid-detail").textContent = "";
    }
    updateMapLayers();
  });

  document.getElementById("grid-opacity").addEventListener("input", (event) => {
    state.gridOpacity = Number(event.target.value) / 100;
    document.getElementById("grid-opacity-value").textContent = `${event.target.value}%`;
    if (state.mapLoaded) state.map.setPaintProperty("pollution-grid-fill", "fill-opacity", state.gridOpacity);
  });

  ["map-start-date", "map-end-date"].forEach((id) => {
    document.getElementById(id).addEventListener("change", async () => {
      state.mapRange = readDateInputs("map");
      await refreshMapData();
    });
  });

  ["dashboard-start-date", "dashboard-end-date"].forEach((id) => {
    document.getElementById(id).addEventListener("change", async () => {
      const input = document.getElementById(id);
      if (input.value) input.value = input.value.slice(0, 13) + ":00";
      state.dashboardRange = readDateInputs("dashboard");
      await loadDashboardData();
      renderShell();
      renderDashboard();
    });
  });

  document.getElementById("map-search-input").addEventListener("keydown", async (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    await searchRoad();
  });

  document.getElementById("map-search-button").addEventListener("click", searchRoad);
  document.getElementById("map-search-input").addEventListener("input", () => { searchVersion++; document.getElementById("search-message").hidden = true; });
  document.getElementById("map-search-input").addEventListener("keydown", (event) => { if (event.key === "Escape") { searchVersion++; document.getElementById("search-message").hidden = true; } });
  document.getElementById("map-match-button").addEventListener("click", runMapMatching);
  document.querySelectorAll(".time-tabs button").forEach((button) => {
    button.addEventListener("click", () => {
      state.trendGranularity = button.dataset.granularity;
      renderTimeTabs();
      renderMapTrend();
    });
  });

  window.addEventListener("resize", () => {
    if (state.map) state.map.resize();
    renderSessionChart();
    renderMapTrend();
  });
}

function setDateInputs(scope, range) {
  document.getElementById(`${scope}-start-date`).value = range.startDate;
  document.getElementById(`${scope}-end-date`).value = range.endDate;
}

function readDateInputs(scope) {
  return { startDate: document.getElementById(`${scope}-start-date`).value, endDate: document.getElementById(`${scope}-end-date`).value };
}

async function refreshMapData() {
  await loadMapData();
  if (state.showGrid) await loadGridData();
  renderShell();
  updateMapLayers();
  renderMapTrend();
  renderAverageGauge();
  renderLegend();
  mapLens?.refresh();
}

async function loadMapData() {
  const [overview, roads] = await Promise.all([api("/api/overview", state.mapRange), api("/api/road-segments", mapParams())]);
  state.overview = overview;
  state.roadSegments = roads.segments;
  state.roadGeoJson = roads.geojson;
  state.observations = (await api("/api/map-observations", {...state.mapRange, matching:state.matching})).observations;
  state.matchingSummary = roads.matching || null;
  const stats=state.matchingSummary;
  document.getElementById("map-match-status").textContent = stats ? `${stats.matchedPoints.toLocaleString()} / ${stats.totalPoints.toLocaleString()} points matched · ${stats.matchedRoads.toLocaleString()} official roads · ${stats.unmatchedPoints.toLocaleString()} unmatched · ${stats.ambiguousPoints.toLocaleString()} ambiguous (review needed)` : "Raw GPS segments · no road matching";
  document.getElementById("road-level-field").hidden = state.matching !== "nearest";
  clearRoadSelection();
  closeSegmentPopups();
}

let gridRequest;
async function loadGridData() {
  if (!state.map || !state.showGrid) return;
  gridRequest?.abort();
  const request = new AbortController();
  gridRequest = request;
  const detail = document.getElementById("grid-detail");
  const bounds = state.map.getBounds();
  const params = new URLSearchParams({...state.mapRange, metric:state.mapMetric,
    zoom:state.map.getZoom(), bbox:[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()].join(",")});
  // Do not show an earlier metric or date range while the replacement loads.
  const scope = JSON.stringify([state.mapRange,state.mapMetric]);
  if (scope !== state.gridScope) {
    state.gridGeoJson = {type:"FeatureCollection",features:[]};
    state.map.getSource("pollution-grid")?.setData(state.gridGeoJson);
    state.gridScope = scope;
  }
  detail.textContent = "Updating interpolation…";
  try {
    const response = await fetch("/api/pollution-grid?" + params, {signal:request.signal});
    if (!response.ok) throw new Error("Grid request failed");
    const result = await response.json();
    if (request.signal.aborted || !state.showGrid) return;
    state.gridGeoJson = result;
    state.map.getSource("pollution-grid")?.setData(result);
    detail.textContent = result.features.length ? "" : "No estimates in this view";
  } catch (error) {
    if (!request.signal.aborted) detail.textContent = "Unable to load interpolation";
  }
}

async function loadSensorData() {
  const result = await api("/api/sensors/status", state.sensorRange);
  state.devices = result.devices;
  document.getElementById("device-sync-note").textContent = `Status snapshot · ${new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(result.snapshotAt))} HKT`;

}

async function loadDashboardData() {
  await DistrictDashboard.load(state.dashboardRange);
}

function toFeatureFromSegment(segment) {
  return {
    type: "Feature",
    id: segment.id,
    properties: {
      id: segment.id,
      roadName: segment.roadName,
      sourceFile: segment.sourceFile,
      quality: segment.quality,
      roadLevel: segment.roadLevel,
      value: segment.metrics?.[state.mapMetric],
      displayValue: segment.displayValue ?? segment.metrics?.[state.mapMetric],
      pm2p5: segment.metrics?.pm2p5,
      pm10p0: segment.metrics?.pm10p0,
      co2: segment.metrics?.co2,
      no2: segment.metrics?.spec_no2_ppb,
      o3: segment.metrics?.spec_o3_ppb,
      pointCount: segment.pointCount,
      startTime: segment.startTime,
      endTime: segment.endTime,
      matchMethod: segment.matchMethod,
      matchedRoadId: segment.matchedRoadId || segment.id,
      mapMatchingStatus: segment.mapMatchingStatus || "fallback"
    },
    geometry: segment.geometry || { type: "LineString", coordinates: segment.path.map((point) => [point[1], point[0]]) }
  };
}

function renderShell() {
  document.body.classList.toggle("map-active", state.view === "map");
  document.body.classList.toggle("citywide-active",state.view === "citywide");
  const frame=document.getElementById("citywide-frame");
  if(state.view==="citywide" && !frame.getAttribute("src"))frame.src="./citywide.html?embedded=1";
  document.querySelectorAll(".nav-item").forEach((button) => {
    const active = button.dataset.view === state.view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === `${state.view}-view`));
  if(matchMedia("(max-width:760px)").matches)compactNavigation();
  const [title, subtitle] = viewCopy[state.view];
  document.getElementById("view-title").textContent = title;
  document.getElementById("view-subtitle").textContent = subtitle;
  const updated = new Date(state.overview?.generatedAt || "");
  const updateLabel = Number.isFinite(updated.getTime())
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Hong_Kong", year: "numeric", month: "short", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).format(updated)
    : "";
  document.getElementById("source-count").textContent = updateLabel ? `Updated ${updateLabel} HKT` : "Update time unavailable";
  document.getElementById("total-rows").textContent = fmt(state.overview?.totalRows, 0);
  document.getElementById("located-rows").textContent = fmt(state.overview?.locatedRows, 0);
}

let mapLens;
function initMap() {
  const status = document.getElementById("map-status");
  if (!window.maplibregl) {
    status.textContent = "MapLibre GL JS is not loaded. Check the network or CDN access.";
    return;
  }
  const basemaps = {
    satellite: "./assets/basemap-imagery.json",
    light: "https://tiles.openfreemap.org/styles/positron"
  };
  let satellite = true;
  state.map = new maplibregl.Map({
    container: "mapbox-map",
    style: basemaps.satellite,
    center: [114.1694, 22.3193],
    zoom: 10,
    pitch: 0,
    attributionControl: true
  });
  state.map.on("moveend", () => { if (state.mapLoaded && state.showGrid) void loadGridData(); });
  state.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  const basemapButton = document.createElement("button");
  basemapButton.type = "button";
  basemapButton.id = "basemap-toggle";
  basemapButton.setAttribute("aria-label", "Satellite basemap");
  basemapButton.setAttribute("aria-pressed", "true");
  basemapButton.title = "Switch to light map";
  basemapButton.disabled = true;
  basemapButton.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="m2 7 8-4 8 4-8 4zM2 10l8 4 8-4M2 13l8 4 8-4"/></svg>';
  basemapButton.addEventListener("click", () => {
    satellite = !satellite;
    state.mapLoaded = false;
    basemapButton.disabled = true;
    closeSegmentPopups();
    state.map.setStyle(satellite ? basemaps.satellite : basemaps.light, { diff: false });
  });
  state.map.on("style.load", () => {
    status.textContent = "";
    for (const layer of state.map.getStyle().layers) {
      if (layer.type !== "raster") continue;
      state.map.setPaintProperty(layer.id, "raster-saturation", -0.22);
      state.map.setPaintProperty(layer.id, "raster-brightness-max", 0.83);
    }
    softenBasemapRoads(satellite);
    addMapSourcesAndLayers(satellite);
    state.mapLoaded = true;
    state.satelliteBasemap = satellite;
    updateMapLayers();
    renderLegend();
    mapLens?.refresh();
    basemapButton.setAttribute("aria-pressed", String(satellite));
    basemapButton.title = satellite ? "Switch to light map" : "Switch to satellite map";
    basemapButton.disabled = false;
    if (state.showGrid) void loadGridData();
  });
  state.map.once("style.load", () => {
    setupRoadInteractions();
    setupRoadAreaSelection();
    mapLens = setupMapLens(state.map, () => ({
      style: state.satelliteBasemap ? basemaps.satellite : basemaps.light,
      satellite: state.satelliteBasemap,
      params: { ...state.mapRange, metric: state.mapMetric },
      color: metricColorExpression("value", state.satelliteBasemap)
    }));
    const control = document.createElement("div");
    control.className = "maplibregl-ctrl maplibregl-ctrl-group basemap-control";
    control.append(basemapButton);
    state.map.addControl({ onAdd: () => control, onRemove: () => control.remove() }, "top-right");
  });
}

function tintBasemapWater(map) {
  if (map.getLayer("water")?.type === "fill") map.setPaintProperty("water", "fill-color", "#142830");
}

function softenBasemapRoads(satellite) {
  for (const layer of state.map.getStyle().layers) {
    if (layer.type !== "line" || !/^(road|bridge|tunnel)-/.test(layer.id)) continue;
    const major = /motorway|trunk|primary|major/.test(layer.id);
    const casing = /case|casing/.test(layer.id);
    if (satellite) state.map.setPaintProperty(layer.id, "line-color", casing ? "#586167" : "#9ca4a8");
    const opacity = satellite ? .85 : 1;
    state.map.setPaintProperty(layer.id, "line-opacity",
      ["interpolate", ["linear"], ["zoom"], 9, (major ? .72 : .25) * opacity,
        12, (major ? .85 : .42) * opacity, 16, (casing ? .58 : .88) * opacity]);
  }
}

const numericStops = { pm1p0: [0,15,35,75], pm4p0: [0,25,50,100],
  spec_co_ppb: [0,500,1000,2000], voc_index: [0,100,200,400], nox_index: [0,50,100,200],
  co2: [400,800,1200,2000], sen66_temperature: [10,20,30,40], sen66_humidity: [20,40,60,80] };

function renderValueFilter() {
  const select = document.getElementById("quality-filter");
  const stops = numericStops[state.mapMetric];
  document.getElementById("quality-filter-label").textContent = stops ? "Value Range" : "Pollution Level";
  const choices = stops
    ? [["all", "All Values"], ...Array.from({ length: stops.length + 1 }, (_, index) => {
      const range = index === 0 ? `< ${stops[0]}` : index === stops.length
        ? `≥ ${stops.at(-1)}` : `${stops[index - 1]} – < ${stops[index]}`;
      const unit = state.mapMetric === "sen66_temperature" ? "°C" : metricMeta[state.mapMetric].unit;
      return [`range-${index}`, `${range} ${unit}`];
    })]
    : [["all", "All Levels"], ...["good", "moderate", "unhealthy-sensitive", "unhealthy", "very-unhealthy", "hazardous"]
      .map(key => [key, qualityText[key]])];
  select.replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
  select.value = state.quality;
}
const numericColors = ["#2166ac", "#67a9cf", "#ef8a62", "#b2182b"];
const satelliteQualityColors = {
  ...qualityColors,
  good: "#48ff8c",
  moderate: "#ffdf60",
  "unhealthy-sensitive": "#ffad58",
  unhealthy: "#ff7973",
  "very-unhealthy": "#e59af4",
  hazardous: "#ff4e80"
};
const satelliteNumericColors = ["#5eafff", "#a4ddff", "#ffbd96", "#ff5b70"];

function metricColorExpression(property, bright = false) {
  const stops = numericStops[state.mapMetric];
  const colors = bright ? satelliteQualityColors : qualityColors;
  const scale = bright ? satelliteNumericColors : numericColors;
  if (!stops) return ["match", ["get", "quality"], "good", colors.good, "moderate", colors.moderate, "unhealthy-sensitive", colors["unhealthy-sensitive"], "unhealthy", colors.unhealthy, "very-unhealthy", colors["very-unhealthy"], "hazardous", colors.hazardous, colors.unknown];
  return ["case", ["==", ["get", "quality"], "unknown"], colors.unknown, ["interpolate", ["linear"], ["get", property], ...stops.flatMap((stop, index) => [stop, scale[index]])]];
}
function addMapSourcesAndLayers(satellite) {
  state.map.addSource("official-roads", {type:"geojson", data:"/assets/official-roads.geojson"});
  const baseLabel=state.map.getStyle().layers.find(layer=>layer.type==="symbol")?.id;
  const zoomWidth = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];
  const roadOpacity = (...stops) => zoomWidth(...stops.map((value, index) =>
    satellite && index % 2 ? value * .85 : value));
  const roadColor = metricColorExpression("value", satellite);
  const rounded = { "line-cap": "round", "line-join": "round" };
  const coreWidth = zoomWidth(8, 1.6, 10, 2.5, 13, 4, 16, 6, 19, 8);
  const officialRoadStyle = [
    {
      id: "official-road-network", minzoom: 12, filter: ["!", ["has", "strategicRoute"]],
      edge: { "line-color": satellite ? "#626a6e" : "#a8b3b6", "line-width": zoomWidth(12, 1.05, 14, 2.2, 17, 4.75),
        "line-opacity": roadOpacity(12, 0, 14, .38, 17, .60) },
      surface: { "line-color": satellite ? "#9ca4a8" : "#f2f4f3", "line-width": zoomWidth(12, .57, 14, 1.45, 17, 3.6),
        "line-opacity": roadOpacity(12, 0, 14, .62, 17, .9) }
    },
    {
      id: "official-strategic-roads", minzoom: 8, filter: ["has", "strategicRoute"],
      edge: { "line-color": qualityColors.network, "line-width": zoomWidth(8, 1.32, 10, 2.46, 13, 3.87, 17, 7.4),
        "line-opacity": roadOpacity(8, .3, 10, .62, 13, .66, 17, .72) },
      surface: { "line-color": satellite ? "#a6adb1" : "#e9eeed", "line-width": zoomWidth(8, .57, 10, 1.36, 13, 2.55, 17, 5.72),
        "line-opacity": roadOpacity(8, .64, 10, .94, 13, .96) }
    }
  ];
  // Draw all edges first so joining segments share a continuous road surface.
  for (const pass of ["edge", "surface"]) {
    for (const road of officialRoadStyle) {
      state.map.addLayer({
        id: pass === "edge" ? `${road.id}-edge` : road.id,
        type: "line", source: "official-roads", minzoom: road.minzoom, filter: road.filter,
        layout: { ...rounded, visibility: state.showOfficialRoads ? "visible" : "none" },
        paint: road[pass]
      }, baseLabel);
    }
  }
  state.map.addSource("pollution-grid", { type: "geojson", data: state.gridGeoJson });
  state.map.addSource("road-segments", { type: "geojson", data: state.roadGeoJson });
  state.map.addSource("selected-road", { type: "geojson", data: state.selectedGeoJson });

  state.map.addLayer({
    id: "pollution-grid-fill", type: "fill", source: "pollution-grid",
    paint: { "fill-color": metricColorExpression("value"), "fill-opacity": state.gridOpacity },
    layout: { visibility: state.showGrid ? "visible" : "none" }
  }, "official-road-network-edge");

  state.map.addLayer({
    id: "road-segments-glow", type: "line", source: "road-segments", layout: {
      ...rounded, visibility: satellite ? "visible" : "none"
    },
    filter: ["!=", ["get", "quality"], "unknown"],
    paint: { "line-color": metricColorExpression("value"), "line-blur": 4, "line-opacity": .92,
      "line-width": zoomWidth(8, 7, 10, 9, 13, 13, 16, 17, 19, 21) }
  }, baseLabel);

  // A neutral casing separates the metric colour from the basemap and grid.
  state.map.addLayer({
    id: "road-segments-pollution", type: "line", source: "road-segments",
    layout: { ...rounded, visibility: satellite ? "none" : "visible" },
    paint: { "line-color": "#f7faf5", "line-width": zoomWidth(8, 2.9, 10, 4.3, 13, 6.4, 16, 9, 19, 12),
      "line-opacity": .94 }
  }, baseLabel);
  state.map.addLayer({
    id: "road-segments-line", type: "line", source: "road-segments", layout: rounded,
    paint: { "line-color": roadColor, "line-width": coreWidth }
  }, baseLabel);

  for (const [id, color, width] of [
    ["selected-road-casing", "#f7faf5", satellite
      ? zoomWidth(8, 4.7, 10, 6.4, 13, 8.6, 16, 11, 19, 13)
      : zoomWidth(8, 7, 10, 9, 13, 12, 16, 15, 19, 18)],
    ["selected-road-line", qualityColors.selected, zoomWidth(8, 5, 10, 7, 13, 10, 16, 12, 19, 15)],
    ["selected-road-color", roadColor, satellite ? zoomWidth(8, 2.7, 10, 4, 13, 6, 16, 8, 19, 10) : coreWidth]
  ]) {
    state.map.addLayer({ id, type: "line", source: "selected-road",
      layout: { ...rounded, visibility: satellite && id === "selected-road-line" ? "none" : "visible" },
      paint: { "line-color": color, "line-width": width }
    }, baseLabel);
  }
  if (satellite) {
    state.map.addLayer({
      id: "selected-road-glow", type: "line", source: "selected-road", layout: rounded,
      paint: { "line-color": metricColorExpression("value"), "line-blur": 6, "line-opacity": .95,
        "line-width": zoomWidth(8, 11, 10, 15, 13, 19, 16, 23, 19, 27) }
    }, "selected-road-casing");
  }

  state.map.addLayer({
    id: "road-segments-hit", type: "line", source: "road-segments", layout: rounded,
    paint: { "line-color": "#101820", "line-width": zoomWidth(8, 8, 13, 12, 16, 18), "line-opacity": 0 }
  });
}

function setupRoadInteractions() {
  state.map.on("click", "road-segments-hit", (event) => {
    if (mapLens?.isActive()) return;
    const feature = event.features?.[0];
    if (!feature) return;
    state.suppressNextMapClick = true;
    selectSegmentFromFeature(feature);
    showSegmentPopup(feature, event.lngLat, "click");
    fitToFeature(feature);
  });
  state.map.on("mouseenter", "road-segments-hit", (event) => {
    if (mapLens?.isActive()) return;
    state.map.getCanvas().style.cursor = "pointer";
    const feature = event.features?.[0];
    if (feature) showSegmentPopup(feature, event.lngLat, "hover");
  });
  state.map.on("mousemove", "road-segments-hit", (event) => {
    if (state.hoverPopup && event.lngLat) state.hoverPopup.setLngLat(event.lngLat);
  });
  state.map.on("mouseleave", "road-segments-hit", () => {
    state.map.getCanvas().style.cursor = "";
    closeHoverPopup();
  });
  state.map.on("click", () => {
    if (!state.mapLoaded || mapLens?.isActive()) return;
    if (state.suppressNextMapClick) {
      state.suppressNextMapClick = false;
      return;
    }
    clearRoadSelection();
    renderMapTrend(); renderAverageGauge();
  });
}

function updateMapLayers() {
  if (!state.mapLoaded) return;
  for (const id of ["official-road-network-edge", "official-strategic-roads-edge", "official-road-network", "official-strategic-roads"]) {
    const type = id.includes("strategic") ? "strategic" : "other";
    const visible = state.showOfficialRoads && (state.roadLevel === "all" || state.roadLevel === type);
    state.map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  }
  state.map.getSource("road-segments")?.setData(state.roadGeoJson);
  state.map.getSource("selected-road")?.setData(state.selectedGeoJson);
  state.map.getSource("pollution-grid")?.setData(state.gridGeoJson);
  state.map.setLayoutProperty("pollution-grid-fill", "visibility", state.showGrid ? "visible" : "none");
  state.map.setPaintProperty("pollution-grid-fill", "fill-opacity", state.gridOpacity);
  state.map.setPaintProperty("pollution-grid-fill", "fill-color", metricColorExpression("value"));
  const roadColor = metricColorExpression("value", state.satelliteBasemap);
  state.map.setPaintProperty("selected-road-color", "line-color", roadColor);
  if (state.map.getLayer("selected-road-glow")) {
    state.map.setPaintProperty("selected-road-glow", "line-color", metricColorExpression("value"));
  }
  state.map.setPaintProperty("road-segments-line", "line-color", roadColor);
  state.map.setPaintProperty("road-segments-glow", "line-color", metricColorExpression("value"));
  closeSegmentPopups();
}

function animateSelectedRoad() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !state.map?.getLayer("selected-road-glow")) return;
  const selection = state.selectedGeoJson;
  const source = state.map.getSource("selected-road");
  const glow = "selected-road-glow";
  state.map.setPaintProperty(glow, "line-opacity-transition", { duration: 0 });
  state.map.setPaintProperty(glow, "line-opacity", .18);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (state.map.getSource("selected-road") !== source) return;
    if (state.selectedGeoJson !== selection && state.selectedGeoJson.features.length) return;
    state.map.setPaintProperty(glow, "line-opacity-transition", { duration: 360 });
    state.map.setPaintProperty(glow, "line-opacity", .95);
  }));
}

function updateAreaSelectionControls() {
  document.getElementById("road-area-clear").hidden = !state.selectedAreaIds;
}

function clearRoadSelection() {
  closeSegmentPopups();
  state.selectedSegment = null;
  state.selectedAreaIds = null;
  state.selectedGeoJson = {type:"FeatureCollection",features:[]};
  state.map?.getSource("selected-road")?.setData(state.selectedGeoJson);
  updateAreaSelectionControls();
}

function setupRoadAreaSelection() {
  const overlay = document.getElementById("road-area-overlay");
  const box = document.getElementById("road-area-box");
  const control = document.createElement("div");
  control.className = "maplibregl-ctrl maplibregl-ctrl-group road-area-control";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "road-area-toggle";
  toggle.setAttribute("aria-pressed", "false");
  toggle.setAttribute("aria-label", "Box select roads");
  toggle.title = "Box select roads";
  toggle.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><rect x="3.5" y="3.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/></svg>';
  control.append(toggle);
  state.map.addControl({
    onAdd: () => control,
    onRemove: () => control.remove()
  }, "top-right");
  let drag = null;
  const setMode = active => {
    drag = null;
    box.hidden = true;
    overlay.hidden = !active;
    toggle.setAttribute("aria-pressed", String(active));
    toggle.title = active ? "Exit box selection (Esc)" : "Box select roads";
    if (active) closeSegmentPopups();
    updateAreaSelectionControls();
  };
  toggle.addEventListener("click", () => {
    if (overlay.hidden) mapLens?.disable();
    setMode(overlay.hidden);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && state.view === "map" && !overlay.hidden &&
        !document.getElementById("map-settings").open) setMode(false);
  });
  document.getElementById("road-area-clear").addEventListener("click", () => {
    clearRoadSelection();
    renderMapTrend(); renderAverageGauge();
  });
  const point = event => {
    const rect = overlay.getBoundingClientRect();
    return [Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      Math.max(0, Math.min(rect.height, event.clientY - rect.top))];
  };
  const bounds = (a, b) => [[Math.min(a[0],b[0]),Math.min(a[1],b[1])],[Math.max(a[0],b[0]),Math.max(a[1],b[1])]];
  overlay.addEventListener("pointerdown", event => {
    if (!state.mapLoaded || event.button !== 0 || drag) return;
    event.preventDefault();
    drag = {id:event.pointerId,start:point(event)};
    overlay.setPointerCapture(event.pointerId);
    box.hidden = true;
  });
  overlay.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const [[x,y],[right,bottom]] = bounds(drag.start,point(event));
    Object.assign(box.style,{left:`${x}px`,top:`${y}px`,width:`${right-x}px`,height:`${bottom-y}px`});
    box.hidden = false;
  });
  overlay.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    const area = bounds(drag.start,point(event));
    drag = null;
    box.hidden = true;
    if (!state.mapLoaded) return;
    if (area[1][0]-area[0][0] < 4 || area[1][1]-area[0][1] < 4) return;
    const ids = new Set(state.map.queryRenderedFeatures(area,{layers:["road-segments-line"]})
      .map(feature => String(feature.properties.id)));
    clearRoadSelection();
    state.selectedAreaIds = ids;
    state.selectedGeoJson = {type:"FeatureCollection",
      features:state.roadGeoJson.features.filter(feature => ids.has(String(feature.properties.id)))};
    state.map.getSource("selected-road").setData(state.selectedGeoJson);
    animateSelectedRoad();
    setMode(false);
    renderMapTrend(); renderAverageGauge();
  });
  const cancelDrag = event => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    box.hidden = true;
  };
  overlay.addEventListener("pointercancel", cancelDrag);
  overlay.addEventListener("lostpointercapture", cancelDrag);
}

function selectSegmentFromFeature(feature) {
  state.selectedAreaIds = null;
  updateAreaSelectionControls();
  const props = feature.properties;
  const segment = state.roadSegments.find((item) => item.id === props.id);
  state.selectedSegment =
    segment || {
      id: props.id,
      roadName: props.roadName,
      sourceFile: props.sourceFile,
      pointCount: props.pointCount,
      startTime: props.startTime,
      endTime: props.endTime,
      quality: props.quality,
      roadLevel: props.roadLevel,
      matchMethod: props.matchMethod,
      matchedRoadId: props.matchedRoadId,
      metrics: { pm2p5: Number(props.pm2p5), pm10p0: Number(props.pm10p0), co2: Number(props.co2), spec_no2_ppb: Number(props.no2) }
    };
  state.selectedGeoJson = { type: "FeatureCollection", features: [feature] };
  state.map.getSource("selected-road")?.setData(state.selectedGeoJson);
  animateSelectedRoad();
  renderMapTrend(); renderAverageGauge();
}

function fitMapToData() {
  if (!state.map || !state.roadGeoJson.features.length) return;
  const coordinates = state.roadGeoJson.features.flatMap(featureCoordinates);
  fitCoordinates(coordinates);
}

function fitToFeature(feature) {
  const coordinates = featureCoordinates(feature);
  if (coordinates.length) fitCoordinates(coordinates);
}

function fitCoordinates(coordinates) {
  const bounds = coordinates.reduce((box, coord) => box.extend(coord), new maplibregl.LngLatBounds(coordinates[0], coordinates[0]));
  state.map.fitBounds(bounds, { padding: 90, maxZoom: 17, duration: 650 });
}

let searchVersion = 0;
let placeMarker = null;
async function searchRoad() {
  const version = ++searchVersion;
  const input = document.getElementById("map-search-input");
  const message = document.getElementById("search-message");
  message.hidden = false;
  if (!input.value.trim()) { message.textContent = "Enter a Hong Kong place name."; return; }
  message.textContent = "Searching Hong Kong places…";
  try {
    const response = await fetch(`/api/place-search?${queryString({ q: input.value.trim() })}`);
    const data = await response.json();
    if (version !== searchVersion) return;
    if (!response.ok) throw new Error(data.error);
    message.replaceChildren();
    const heading = document.createElement("div");
    heading.textContent = data.results.length ? "Select a place to zoom to its location" : "No places found. Try a full Chinese or English name.";
    message.append(heading);
    for (const place of data.results) {
      const button = document.createElement("button"); button.type = "button"; button.className = "place-result";
      const name = document.createElement("strong"); name.textContent = place.name;
      const detail = document.createElement("small"); detail.textContent = [place.nameEN, place.address].filter(Boolean).join(" · ");
      button.append(name, detail);
      button.addEventListener("click", async () => {
        if (!state.mapLoaded) { heading.textContent = "The map is still loading. Please try again shortly."; return; }
        const selectionVersion = ++searchVersion;
        button.disabled = true; heading.textContent = "Locating…";
        try {
          const r = await fetch(`/api/place-coordinate?${queryString({ x: place.x, y: place.y })}`);
          const point = await r.json(); if (!r.ok) throw new Error(point.error);
          if (selectionVersion !== searchVersion) return;
          placeMarker?.remove();
          const popup = new maplibregl.Popup({ className: "place-popup" }).setText(place.name);
          placeMarker = new maplibregl.Marker({ color: "#087f8c" })
            .setLngLat([point.longitude, point.latitude]).setPopup(popup).addTo(state.map);
          state.map.flyTo({ center: [point.longitude, point.latitude], zoom: 16, padding: { left: window.innerWidth > 720 ? 310 : 20, right: 30, top: 100, bottom: 180 } });
          placeMarker.togglePopup(); message.hidden = true;
        } catch (error) { if (selectionVersion === searchVersion) heading.textContent = error.message; }
        finally { button.disabled = false; }
      });
      message.append(button);
    }
    const credit = document.createElement("small"); credit.textContent = data.source || "Hong Kong Lands Department"; message.append(credit);
  } catch (error) { if (version === searchVersion) message.textContent = error.message; }
}

async function runMapMatching() {
  const button=document.getElementById("map-match-button");button.disabled=true;
  try {
    state.matching="nearest";state.roadLevel="all";
    document.getElementById("matching-mode").value="nearest";
    document.getElementById("road-level-filter").value="all";
    document.getElementById("map-match-status").textContent="Matching to official roads locally…";
    await refreshMapData();
  } catch(error) { document.getElementById("map-match-status").textContent=`Matching failed: ${error.message}`; }
  finally { button.disabled=false; }
}
function featureCoordinates(feature) { return feature.geometry?.type === "MultiLineString" ? feature.geometry.coordinates.flat() : feature.geometry?.coordinates || []; }

function featurePopupCoordinate(feature) {
  const coordinates = featureCoordinates(feature);
  return coordinates[Math.floor(coordinates.length / 2)] || state.map?.getCenter();
}

function closeHoverPopup() {
  state.hoverPopup?.remove();
  state.hoverPopup = null;
}

function closeClickPopup() {
  state.clickPopup?.remove();
  state.clickPopup = null;
}

function closeSegmentPopups() {
  closeHoverPopup();
  closeClickPopup();
}

function showSegmentPopup(feature, lngLat, mode) {
  if (!state.map || !window.maplibregl) return;
  const target = mode === "click" ? "clickPopup" : "hoverPopup";
  if (mode === "hover" && state.clickPopup) return;
  state[target]?.remove();
  state[target] = new maplibregl.Popup({
    closeButton: mode === "click",
    closeOnClick: mode === "click",
    offset: 16,
    className: `segment-popup segment-popup-${mode}`
  })
    .setLngLat(lngLat || featurePopupCoordinate(feature))
    .setHTML(segmentPopupHtml(segmentFromFeature(feature)))
    .addTo(state.map);
}

function segmentFromFeature(feature) {
  const props = feature.properties || {};
  const segment = state.roadSegments.find((item) => item.id === props.id);
  if (segment) return segment;
  return {
    id: props.id,
    roadName: props.roadName,
    sourceFile: props.sourceFile,
    pointCount: Number(props.pointCount),
    startTime: props.startTime,
    endTime: props.endTime,
    quality: props.quality,
    roadLevel: props.roadLevel,
    matchMethod: props.matchMethod,
    matchedRoadId: props.matchedRoadId,
    mapMatchingStatus: props.mapMatchingStatus,
    metrics: {
      pm2p5: Number(props.pm2p5),
      pm10p0: Number(props.pm10p0),
      co2: Number(props.co2),
      spec_no2_ppb: Number(props.no2),
      spec_o3_ppb: Number(props.o3)
    }
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function segmentPopupHtml(segment) {
  const metric = metricMeta[state.mapMetric] || { label: state.mapMetric, unit: "" };
  const currentValue = segment.metrics?.[state.mapMetric];
  return `
    <article class="segment-popup-card">
      <header>
        <h3>${escapeHtml(segment.roadName || segment.id)}</h3>
        <span>${escapeHtml(qualityText[segment.quality] || segment.quality || "No data")}</span>
      </header>
      <div class="popup-stat-main">
        <strong>${fmt(currentValue)}</strong>
        <small>${escapeHtml(metric.label)} ${escapeHtml(metric.unit || "")}</small>
      </div>
      <div class="popup-stat-grid">
        ${["pm1p0", "pm2p5", "pm4p0", "pm10p0", "spec_co_ppb", "spec_no2_ppb",
          "spec_o3_ppb", "co2", "voc_index", "nox_index", "sen66_temperature", "sen66_humidity"]
          .map(key => {
            const meta = metricMeta[key];
            const unit = key.startsWith("pm") ? "µg/m³" : key === "sen66_temperature" ? "°C" : meta.unit;
            return `<span title="${escapeHtml(meta.label + ' mean (' + unit + ')')}"><b>${fmt(segment.metrics?.[key], key === "co2" ? 0 : 1)}</b>${escapeHtml(meta.label)}<small>${escapeHtml(unit)}</small></span>`;
          }).join("")}
      </div>
    </article>
  `;
}

function renderAverageGauge() {
  const metric = state.mapMetric;
  const values = trendObservations().map((row) => row[metric]).filter(Number.isFinite);
  const summary = { avg: values.length ? values.reduce((a,b) => a+b, 0) / values.length : null };
  document.querySelector(".map-average-card h2").textContent = state.selectedAreaIds ? "Selected area mean" : state.selectedSegment ? "Selected road mean" : state.matching === "nearest" ? "Mean value" : "Overall mean";
  const meta = metricMeta[metric] || { label: metric, gaugeLabel: "avg. value" };
  document.getElementById("avg-gauge-value").textContent = fmt(summary?.avg, metric === "co2" ? 0 : 2);
  document.getElementById("avg-gauge-label").textContent = meta.gaugeLabel;
  document.getElementById("avg-gauge-metric").textContent = meta.label;
}

function renderLegend() {
  const legend = document.getElementById("map-legend");
  const colors = state.satelliteBasemap ? satelliteQualityColors : qualityColors;
  const scale = state.satelliteBasemap ? satelliteNumericColors : numericColors;
  const counts = state.roadSegments.reduce((acc, segment) => {
    acc[segment.quality] = (acc[segment.quality] || 0) + 1;
    return acc;
  }, {});
  const limits = { pm2p5: [9,35.4,55.4,125.4,225.4], pm10p0: [54,154,254,354,424], spec_no2_ppb: [53,100,360,649,1249], spec_o3_ppb: [54,70,85,105,200] }[state.mapMetric];
  const keys = ["good", "moderate", "unhealthy-sensitive", "unhealthy", "very-unhealthy", "hazardous"];
  legend.title = limits ? "EPA concentration reference only; sampling duration differs from AQI. See docs/air-quality-classification.md." : "Numeric display only; no health classification.";
  const unit = escapeHtml(metricMeta[state.mapMetric]?.unit || "");
  const rows = limits ? Object.entries(qualityText)
    .filter(([key]) => keys.includes(key))
    .map(([key, label]) => {
      const index = keys.indexOf(key);
      const range = index === 0 ? "≤" + limits[0] : index === 5 ? ">" + limits[4] : ">" + limits[index-1] + "–" + limits[index];
      const name = state.mapMetric === "spec_o3_ppb" && key === "hazardous" ? "Above reference range" : label.replace(" (reference)", "");
      return `<span class="road-key-row"><i style="background:${colors[key]}"></i><b>${name}</b><small>${range}</small></span>`;
    }).join("") : `<div class="road-key-gradient" style="background:linear-gradient(90deg,${scale.join(",")})"></div>
      <div class="road-key-ticks">${(numericStops[state.mapMetric] || []).map(stop => `<b>${stop}</b>`).join("")}</div>`;
  legend.innerHTML = `<header class="road-key-title"><strong>${escapeHtml(metricMeta[state.mapMetric]?.label || state.mapMetric)}</strong><small>${unit} · ${limits ? "Reference bands" : "Numeric scale"}</small></header>
    ${rows}
    ${counts.unknown ? `<span class="road-key-row"><i style="background:${qualityColors.unknown}"></i><b>No valid reading</b></span>` : ""}
    ${state.showOfficialRoads ? `<footer class="road-key-footer"><i></i>Main roads · zoom in for local roads</footer>` : ""}`;
}

function renderSensors() {
  const devices = state.devices.filter((device) => state.sensorFilter === "all" || device.status === state.sensorFilter);
  const selected = devices.find((d) => d.id === state.selectedDeviceId) || devices[0];
  state.selectedDeviceId = selected?.id || null;
  document.getElementById("device-summary").innerHTML = [["Devices", state.devices.length], ...["online", "warning", "offline", "unknown"].map((key) => [statusText(key), state.devices.filter((d) => d.status === key).length])].map(([label,count]) => `<div><strong>${count}</strong><span>${label}</span></div>`).join("");
  document.getElementById("device-table").innerHTML = devices.length ? devices.map((d) => {
    const latestSample = d.latestAt ? d.latestAt.replace("T", " ").slice(0, 19) : "—";
    return `<tr class="${d.id === selected?.id ? "device-selected" : ""}">
      <td><strong>${escapeHtml(d.name)}</strong></td>
      <td><span class="status-pill ${d.status}">${statusText(d.status)}</span><small>${escapeHtml(d.stale ? "Heartbeat older than 5 min at snapshot" : d.sync?.message || "")}</small></td>
      <td>${escapeHtml(d.sync?.observedAt || "No status record")}</td>
      <td>${d.sync?.batteryPercent == null ? "—" : fmt(d.sync.batteryPercent) + "%"}</td>
      <td>${fmt(d.recordCount, 0)}</td>
      <td>${fmt(d.fileCount, 0)}</td>
      <td>${escapeHtml(latestSample)}</td>
      <td><button type="button" data-device-id="${escapeHtml(d.id)}" aria-pressed="${d.id === selected?.id}">View metrics</button></td>
    </tr>`;
  }).join("") : '<tr><td colspan="8">No devices match this status filter.</td></tr>';
  document.getElementById("device-detail-title").textContent = selected?.name ?? "No device selected";
  document.getElementById("sensor-grid").innerHTML = selected ? selected.metrics.map((m) => `
    <article class="sensor-card">
      <div class="sensor-head"><h2>${m.label}</h2></div>
      <div class="sensor-value">${fmt(m.avg)}<small>${m.unit} mean</small></div>
      <div class="sensor-meta">
        <span>Min–max ${fmt(m.min)} – ${fmt(m.max)}</span>
        <span>Latest sample ${escapeHtml(m.latestAt ? m.latestAt.replace("T", " ").slice(0, 19) : "—")}</span>
      </div>
    </article>`).join("") : "";
}
function statusText(status) {
  return { online: "Online", warning: "Warning", offline: "Offline", unknown: "No status record" }[status] || status;
}
async function refreshDevices() {
  try { await loadSensorData(); renderSensors(); }
  catch { document.getElementById("device-sync-note").textContent = "Snapshot view could not be refreshed. Please retry."; }
}

function renderDashboard() { DistrictDashboard.render(); }

function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: rect.width, height: rect.height };
}

function renderSessionChart() { DistrictDashboard.render(); }

function renderMapTrend() {
  document.getElementById("trend-scope").textContent = state.selectedAreaIds
    ? `${state.selectedAreaIds.size} ${state.selectedAreaIds.size === 1 ? "road" : "roads"} selected`
    : state.selectedSegment ? state.selectedSegment.roadName || state.selectedSegment.id
    : state.matching === "nearest" ? "Matched roads" : "Overall mean";
  const canvas = document.getElementById("map-trend-chart");
  if (!canvas) return;
  const { ctx, width, height } = fitCanvas(canvas);
  ctx.clearRect(0, 0, width, height);
  const pad = { left: 30, right: 24, top: 14, bottom: 22 };
  const trend = buildTrendSeries();
  const values = trend.map((item) => item.value).filter(Number.isFinite);
  if (!values.length) {
    ctx.fillStyle = "#8a929b";
    ctx.font = "13px " + getComputedStyle(canvas).fontFamily;
    ctx.fillText("No trend data for the current filters.", 22, 36);
    return;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const chartWidth = width - pad.left - pad.right;
  const chartHeight = height - pad.top - pad.bottom;
  ctx.strokeStyle = "#4c6168";
  for (let i = 0; i < 5; i += 1) {
    const y = pad.top + (chartHeight / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }
  drawTrendLine(ctx, values, min, span, pad, chartWidth, chartHeight, qualityColors.trend);
  /* No artificial time cursor: only measured values are drawn. */
  const cursorX = pad.left + chartWidth;
  ctx.strokeStyle = "#2681ff";
  ctx.setLineDash([0, 10000]);
  ctx.beginPath();
  ctx.moveTo(cursorX, pad.top);
  ctx.lineTo(cursorX, height - pad.bottom);
  ctx.stroke();
  ctx.setLineDash([]);
  drawTrendLabels(ctx, trend, pad, chartWidth, height);
}

function renderTimeTabs() {
  document.querySelectorAll(".time-tabs button").forEach((button) => {
    button.classList.toggle("active", button.dataset.granularity === state.trendGranularity);
  });
}

function trendObservations() {
  const segments = state.selectedAreaIds
    ? state.roadSegments.filter(segment => state.selectedAreaIds.has(String(segment.id)))
    : state.selectedSegment ? [state.selectedSegment] : state.roadSegments;
  if(state.matching === "nearest") {
    const roads=new Set(segments.map(segment=>segment.id));
    return state.observations.filter(row=>roads.has(row.roadId));
  }
  return state.observations.filter((row) => segments.some((segment) => row.sourceFile === segment.sourceFile && row.timestamp >= segment.startTime && row.timestamp <= segment.endTime));
}
function buildTrendSeries() {
  const end = { hour: 13, day: 10, month: 7 }[state.trendGranularity];
  const groups = new Map();
  for (const row of trendObservations()) {
    const value = row[state.mapMetric];
    if (!Number.isFinite(value) || !row.timestamp) continue;
    const key = row.timestamp.slice(0, end);
    const group = groups.get(key) || { sum: 0, count: 0 };
    group.sum += value; group.count++; groups.set(key, group);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, group]) => ({ label: label.replace("T", " "), value: group.sum / group.count }));
}

function drawTrendLabels(ctx, trend, pad, chartWidth, height) {
  if (!trend.length) return;
  ctx.fillStyle = "#a6b5b9";
  ctx.font = "12px " + getComputedStyle(ctx.canvas).fontFamily;
  ctx.textAlign = "center";
  const labelIndexes = trend.length <= 4 ? trend.map((_, index) => index) : [0, Math.floor((trend.length - 1) / 2), trend.length - 1];
  labelIndexes.forEach((index) => {
    const x = pad.left + (chartWidth * index) / Math.max(1, trend.length - 1);
    ctx.fillText(trend[index].label, x, height - 5);
  });
}

function drawTrendLine(ctx, values, min, span, pad, chartWidth, chartHeight, color) {
  ctx.strokeStyle = color;
  ctx.fillStyle = "#fff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = pad.left + (chartWidth * index) / Math.max(1, values.length - 1);
    const y = pad.top + chartHeight - ((value - min) / span) * chartHeight;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  values.forEach((value, index) => {
    const x = pad.left + (chartWidth * index) / Math.max(1, values.length - 1);
    const y = pad.top + chartHeight - ((value - min) / span) * chartHeight;
    ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  });
}

function compactNavigation(){if(!matchMedia('(max-width:760px)').matches)return;document.body.classList.add('sidebar-collapsed');const button=document.getElementById('sidebar-toggle');button.setAttribute('aria-expanded','false');button.setAttribute('aria-label','Open navigation');}
compactNavigation();matchMedia('(max-width:760px)').addEventListener('change',compactNavigation);
const initialView=location.hash.slice(1);
if(Object.hasOwn(viewCopy,initialView))state.view=initialView;
window.addEventListener('popstate',()=>{const view=location.hash.slice(1)||'map';if(Object.hasOwn(viewCopy,view))document.querySelector(`.nav-item[data-view="${view}"]`).click();});
boot().catch((error) => {
  document.body.innerHTML = `<pre style="padding:24px;color:#9d2521">Load failed: ${error.message}</pre>`;
});
