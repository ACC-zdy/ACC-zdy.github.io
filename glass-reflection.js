const reflectionPreference = matchMedia("(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)");
const reflectionCards = ".sensor-card,.district-metric-card,.district-kpis article,.device-summary>div,.map-average-card,.map-trend-card,.map-control-panel";
document.addEventListener("pointermove", event => {
  if (!reflectionPreference.matches || event.pointerType !== "mouse") return;
  const card = event.target.closest(reflectionCards);
  if (!card) return;
  const rect = card.getBoundingClientRect();
  card.classList.add("glass-reflection");
  card.style.setProperty("--shine-x", (event.clientX - rect.left) + "px");
  card.style.setProperty("--shine-y", (event.clientY - rect.top) + "px");
}, { passive: true });
