function setupMapLens(map, settings) {
  const frame = document.getElementById("map-lens");
  const target = document.getElementById("map-lens-target");
  const status = document.getElementById("map-lens-status");
  const button = document.createElement("button");
  button.type = "button";
  button.id = "map-lens-toggle";
  button.title = "Inspect raw GPS samples";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-pressed", "false");
  button.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5"/><path d="m12.2 12.2 4.3 4.3M8.5 6v5M6 8.5h5"/></svg>';
  const control = document.createElement("div");
  control.className = "maplibregl-ctrl maplibregl-ctrl-group map-lens-control";
  control.append(button);
  map.addControl({ onAdd: () => control, onRemove: () => control.remove() }, "top-right");

  const empty = { type: "FeatureCollection", features: [] };
  let active = false;
  let anchor, lens, currentStyle, request;

  function position() {
    if (!anchor) return;
    const point = map.project(anchor);
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const radius = frame.offsetWidth / 2;
    const visible = point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height;
    frame.style.visibility = target.style.visibility = status.style.visibility = visible ? "" : "hidden";
    const x = Math.max(radius + 6, Math.min(width - radius - 6, point.x));
    const y = Math.max(radius + 6, Math.min(height - radius - 6, point.y));
    frame.style.left = status.style.left = x + "px";
    frame.style.top = y + "px";
    target.style.left = point.x + "px";
    target.style.top = point.y + "px";
    status.style.top = (y + (y + radius + 36 < height ? radius + 7 : -radius - 30)) + "px";
  }

  async function refresh() {
    if (!anchor) return;
    request?.abort();
    const options = settings();
    frame.dataset.basemap = options.satellite ? "satellite" : "light";
    status.textContent = "Loading samples…";
    if (!lens) {
      currentStyle = options.style;
      lens = new maplibregl.Map({
        container: "map-lens-map", style: currentStyle, center: anchor,
        interactive: false, attributionControl: false, fadeDuration: 0
      });
      lens.on("style.load", () => {
        const current = settings();
        if (current.satellite) {
          for (const layer of lens.getStyle().layers.filter(layer => layer.type === "raster")) {
            lens.setPaintProperty(layer.id, "raster-saturation", -.22);
            lens.setPaintProperty(layer.id, "raster-brightness-max", .83);
          }
        }
        lens.addSource("lens-samples", { type: "geojson", data: empty });
        lens.addLayer({
          id: "lens-samples", type: "circle", source: "lens-samples",
          paint: { "circle-radius": 4, "circle-color": current.color, "circle-opacity": .78,
            "circle-stroke-width": .7, "circle-stroke-color": current.satellite ? "#15232a" : "#fff" }
        });
        void refresh();
      });
    }
    if (currentStyle !== options.style) {
      currentStyle = options.style;
      lens.setStyle(currentStyle, { diff: false });
    }
    const source = lens.getSource("lens-samples");
    if (!source) return;
    lens.resize();
    lens.jumpTo({ center: anchor, zoom: Math.min(22, Math.max(13, map.getZoom() + 1.7)) });
    source.setData(empty);
    lens.setPaintProperty("lens-samples", "circle-color", options.color);
    const bounds = lens.getBounds();
    const params = new URLSearchParams({ ...options.params, bbox: [
      Math.max(-180, bounds.getWest()), Math.max(-90, bounds.getSouth()),
      Math.min(180, bounds.getEast()), Math.min(90, bounds.getNorth())
    ].join(",") });
    const controller = new AbortController();
    request = controller;
    try {
      const response = await fetch("/api/map-samples?" + params, { signal: controller.signal });
      if (!response.ok) throw new Error("Samples unavailable");
      const data = await response.json();
      if (controller.signal.aborted) return;
      const center = lens.project(anchor);
      const radius = lens.getContainer().clientWidth / 2;
      data.features = data.features.filter(feature => {
        const point = lens.project(feature.geometry.coordinates);
        return Math.hypot(point.x - center.x, point.y - center.y) <= radius;
      });
      source.setData(data);
      status.textContent = data.features.length ? `${data.features.length.toLocaleString()} samples` : "No samples here";
    } catch {
      if (!controller.signal.aborted) status.textContent = "Samples unavailable";
    }
  }

  function disable() {
    active = false;
    anchor = null;
    request?.abort();
    if (lens) lens.remove();
    lens = null;
    frame.hidden = target.hidden = status.hidden = true;
    button.setAttribute("aria-pressed", "false");
    map.getCanvas().classList.remove("map-lens-active");
  }

  button.addEventListener("click", () => {
    if (active) return disable();
    const areaButton = document.getElementById("road-area-toggle");
    if (areaButton.getAttribute("aria-pressed") === "true") areaButton.click();
    active = true;
    button.setAttribute("aria-pressed", "true");
    map.getCanvas().classList.add("map-lens-active");
  });
  map.on("click", event => {
    if (!active) return;
    anchor = event.lngLat.wrap();
    frame.hidden = target.hidden = status.hidden = false;
    position();
    void refresh();
  });
  map.on("move", position);
  map.on("zoomend", refresh);
  map.on("resize", () => { position(); void refresh(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.body.classList.contains("map-active") &&
        !document.getElementById("map-settings").open) disable();
  });
  return { isActive: () => active, disable, refresh };
}
