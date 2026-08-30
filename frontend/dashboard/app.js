/*
 * Aegis dashboard
 * UI -> app state -> CoreApi -> FastAPI
 *
 * Detection data intentionally stays behind this service boundary. When the CV
 * pipeline exposes detection events, replace MockDetectionStore with the same
 * shape and the screens do not need to change.
 */
const API_BASE = window.AEGIS_API_BASE || localStorage.getItem("aegis-api-base") || "http://127.0.0.1:8000";
const STORAGE_KEY = "aegis-detection-history";
const PRIORITY_KEY = "aegis-priority-notifications";
const REFRESH_KEY = "aegis-core-refresh-ms";
const refreshOptions = [
  { ms: 15000, label: "15 seconds" },
  { ms: 30000, label: "30 seconds" },
  { ms: 45000, label: "45 seconds" },
  { ms: 60000, label: "1 minute" },
  { ms: 120000, label: "2 minutes" }
];
const storedRefresh = Number(localStorage.getItem(REFRESH_KEY));
const storedPriority = localStorage.getItem(PRIORITY_KEY);
let refreshTimer;

const iconPaths = {
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM9 21v-6h6v6"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  sliders: '<path d="M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4"/>',
  flag: '<path d="M5 21V4m0 0c5-3 9 3 14 0v10c-5 3-9-3-14 0"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  alert: '<path d="M10.3 3.5 2.2 17a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.5a2 2 0 0 0-3.4 0zM12 9v4m0 4h.01"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  upload: '<path d="M12 16V4m0 0L8 8m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  refresh: '<path d="M20 11a8.1 8.1 0 0 0-14.9-3L3 11m0-5v5h5M4 13a8.1 8.1 0 0 0 14.9 3L21 13m0 5v-5h-5"/>',
  video: '<rect x="3" y="5" width="14" height="14" rx="2"/><path d="m17 10 4-2v8l-4-2z"/>',
  gear: '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.42 1.42-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V20h-2v-.48a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-1.42-1.42.06-.06A1.7 1.7 0 0 0 9.4 15a1.7 1.7 0 0 0-1.56-1.03H7v-2h.84A1.7 1.7 0 0 0 9.4 11a1.7 1.7 0 0 0-.34-1.88L9 9.06l1.42-1.42.06.06a1.7 1.7 0 0 0 1.88.34A1.7 1.7 0 0 0 13.39 6.5V6h2v.5a1.7 1.7 0 0 0 1.03 1.54 1.7 1.7 0 0 0 1.88-.34l.06-.06 1.42 1.42-.06.06a1.7 1.7 0 0 0-.34 1.88A1.7 1.7 0 0 0 20.94 12H21v2h-.06A1.7 1.7 0 0 0 19.4 15z"/>'
};

const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || ""}</svg>`;
const nowLabel = () => new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(new Date());
const severityFor = (status) => status === "red" ? "red" : status === "yellow" ? "yellow" : "green";
const titleForStatus = (status) => status === "red" ? "Severe" : status === "yellow" ? "Warning" : "Safe";

const cameraSeed = [
  { id: "Z1", name: "North Entrance", scene: "entrance", density: 88, status: "red", detectionType: "Crowd density", location: "Building A / north gate", description: "Visitor flow is above the safe threshold near the north entrance.", timestamp: "Today, 18:42", videoSource: "Core zone Z1" },
  { id: "Z2", name: "Service Yard", scene: "yard", density: 63, status: "yellow", detectionType: "Crowd density", location: "Service yard / east side", description: "Activity is elevated but remains within the monitored operating range.", timestamp: "Today, 18:39", videoSource: "Core zone Z2" },
  { id: "Z3", name: "Parking Garage", scene: "garage", density: 24, status: "green", detectionType: "Crowd density", location: "Garage level 01", description: "No significant crowding detected in this feed.", timestamp: "Today, 18:35", videoSource: "Core zone Z3" },
  { id: "Z4", name: "Loading Bay", scene: "vault", density: 41, status: "green", detectionType: "Crowd density", location: "Loading bay / west side", description: "No significant crowding detected in this feed.", timestamp: "Today, 18:31", videoSource: "Core zone Z4" }
];

const state = { route: "home", cameras: cameraSeed.map((camera) => ({ ...camera, capacity: 100 })), history: [], notifications: [], recommendation: { from_zone: "Z1", fromZone: "Z1", fromName: "North Entrance", to_zone: "Z2", to_density: 63, to_status: "yellow" }, apiOnline: false, reportSent: false, selectedRoute: null, loading: true, priorityNotificationsEnabled: storedPriority !== "false", refreshIntervalMs: refreshOptions.some((option) => option.ms === storedRefresh) ? storedRefresh : 30000, refreshSheetOpen: false, refreshSheetClosing: false, refreshing: false, refreshCompletedAt: 0 };
const content = document.getElementById("app-content");
const backdrop = document.getElementById("modal-backdrop");
const detailModal = document.getElementById("detail-modal");
const detailContent = document.getElementById("detail-content");
const notificationDrawer = document.getElementById("notification-drawer");
const toast = document.getElementById("toast");

const MockDetectionStore = {
  load() {
    try { state.history = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { state.history = []; }
    if (!state.history.length) state.history = [
      { cameraId: "Z1", cameraName: "North Entrance", severity: "red", type: "Crowd density", time: "Today, 18:42", description: "Density crossed the critical threshold." },
      { cameraId: "Z2", cameraName: "Service Yard", severity: "yellow", type: "Crowd density", time: "Today, 18:39", description: "Activity is approaching the watch threshold." },
      { cameraId: "Z1", cameraName: "North Entrance", severity: "yellow", type: "Crowd density", time: "Today, 17:58", description: "Flow is increasing near the gate." }
    ];
    if (!state.notifications.length) {
      state.notifications.unshift({ key: "seed-red-Z1", type: "red", cameraId: "Z1", title: "Severe issue detected on North Entrance", subtitle: "Crowd density is above the safe threshold.", time: "18:42" });
      state.notifications.unshift({ key: "seed-route-Z2", type: "yellow", toZone: "Z2", title: "Alternate route recommended", subtitle: "Move activity from North Entrance to Z2.", time: "18:42" });
    }
  },
  save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history.slice(0, 30))); }
};

const CoreApi = {
  async health() { const response = await fetch(`${API_BASE}/health`, { headers: { Accept: "application/json" } }); if (!response.ok) throw new Error(`Health request failed (${response.status})`); return response.json(); },
  async getZones() { const response = await fetch(`${API_BASE}/zones`, { headers: { Accept: "application/json" } }); if (!response.ok) throw new Error(`Zones request failed (${response.status})`); return response.json(); },
  async getRecommendation(zoneId) { const response = await fetch(`${API_BASE}/recommendations/${encodeURIComponent(zoneId)}`, { headers: { Accept: "application/json" } }); if (response.status === 404) return null; if (!response.ok) throw new Error(`Recommendation request failed (${response.status})`); return response.json(); },
  async updateDensity(zoneId, density) { const response = await fetch(`${API_BASE}/zones/${encodeURIComponent(zoneId)}/density`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ density }) }); if (!response.ok) throw new Error(`Density update failed (${response.status})`); return response.json(); }
};

function mergeZones(zones) {
  zones.forEach((zone) => { const camera = state.cameras.find((item) => item.id === zone.id); if (camera) Object.assign(camera, { density: zone.density, status: zone.status, capacity: zone.capacity, name: zone.name }); });
}
function addNotification(notification, { respectPreference = true } = {}) {
  if (respectPreference && !state.priorityNotificationsEnabled) return;
  const key = notification.key || notification.eventKey || `${notification.type}-${notification.cameraId || notification.toZone}`;
  if (state.notifications.some((item) => item.key === key)) return;
  state.notifications.unshift({ ...notification, key, time: notification.time || nowLabel() }); state.notifications = state.notifications.slice(0, 10);
}
async function refreshCore() {
  state.refreshing = true;
  if (!state.loading) render();
  try {
    await CoreApi.health(); const zones = await CoreApi.getZones(); const previous = new Map(state.cameras.map((camera) => [camera.id, camera.status])); mergeZones(zones); state.apiOnline = true;
    state.cameras.forEach((camera) => { if (camera.status !== previous.get(camera.id)) camera.eventVersion = (camera.eventVersion || 0) + 1; if (camera.status === "red" && previous.get(camera.id) !== "red") addNotification({ type: "red", cameraId: camera.id, eventKey: `red-${camera.id}-${camera.eventVersion}`, title: `Severe issue detected on ${camera.name}`, subtitle: "Crowd density is above the safe threshold." }); if (camera.status === "yellow" && previous.get(camera.id) === "green") addNotification({ type: "yellow", cameraId: camera.id, eventKey: `yellow-${camera.id}-${camera.eventVersion}`, title: `${camera.name} needs attention`, subtitle: "Crowd density is approaching the watch threshold." }); });
    const critical = state.cameras.find((camera) => camera.status === "red");
    if (critical) { const result = await CoreApi.getRecommendation(critical.id); state.recommendation = result && result.recommendation ? { ...result.recommendation, fromZone: critical.id, fromName: critical.name } : null; if (state.recommendation) addNotification({ type: "yellow", toZone: state.recommendation.to_zone, eventKey: `route-${critical.id}-${critical.eventVersion || 0}`, title: "Alternate route recommended", subtitle: `Move activity from ${critical.name} to ${state.recommendation.to_zone}.` }); } else state.recommendation = null;
  } catch { state.apiOnline = false; } finally { state.loading = false; state.refreshing = false; if (state.apiOnline) { state.refreshCompletedAt = Date.now(); setTimeout(() => render(), 800); } render(); }
}

function refreshLabel() { return refreshOptions.find((option) => option.ms === state.refreshIntervalMs)?.label || "30 seconds"; }
function startCoreRefreshTimer() { clearInterval(refreshTimer); refreshTimer = setInterval(refreshCore, state.refreshIntervalMs); }
function closeRefreshPicker(afterClose) { if (!state.refreshSheetOpen || state.refreshSheetClosing) return; state.refreshSheetClosing = true; render(); setTimeout(() => { state.refreshSheetOpen = false; state.refreshSheetClosing = false; render(); if (afterClose) afterClose(); }, 260); }

function cameraPreview(camera, detail = false) {
  if (camera.videoUrl) return `<video class="${detail ? "detail-feed" : "feed-video"}" src="${camera.videoUrl}" muted autoplay loop playsinline></video><div class="feed-overlay"><span>${camera.id} / UPLOAD</span><span class="rec">REC</span></div>`;
  return `<div class="${detail ? "detail-feed feed-art" : "feed-art"}" data-scene="${camera.scene}"><div class="feed-grid"></div><div class="feed-scan"></div><div class="feed-overlay"><span>${camera.id} / LIVE</span><span class="rec">REC</span></div></div>`;
}
function cameraCard(camera) { const severity = severityFor(camera.status); return `<article class="camera-card" data-camera-id="${camera.id}" tabindex="0" aria-label="${camera.name}, ${titleForStatus(camera.status)}. Press and hold for details"><div class="camera-visual severity-${severity}"><span class="severity-dot" aria-hidden="true"></span>${cameraPreview(camera)}</div><p class="camera-name">${camera.name}</p><p class="camera-meta">${titleForStatus(camera.status)} // ${camera.id}</p></article>`; }

function recommendationBlock() {
  if (!state.recommendation) return ""; const rec = state.recommendation; const accepted = state.selectedRoute === rec.to_zone;
  return `<section class="recommendation"><div class="recommendation-head">${icon("alert")}<h3>Alternate route recommended</h3></div><p>${rec.fromName || rec.from_zone} is currently severe. Redirect activity toward a safer connected zone.</p><div class="route-row"><span class="route-chip">${accepted ? "ACTIVE / " : "ROUTE / "}${rec.to_zone}</span><button class="primary-button" data-action="accept-route" ${accepted ? "disabled" : ""}>${accepted ? icon("check") + " Route active" : "Use route"}</button></div></section>`;
}
function priorityEvents() {
  const events = state.notifications.slice(0, 3); if (!events.length) return `<div class="empty-state">No priority events. The field is quiet.</div>`;
  return events.map((event) => `<button class="event-item" data-event-camera="${event.cameraId || ""}"><span class="event-icon ${event.type === "yellow" ? "yellow" : event.type === "green" ? "green" : ""}">${icon(event.type === "red" ? "alert" : "arrow")}</span><span class="event-copy"><strong>${event.title}</strong><span>${event.subtitle} // ${event.time}</span></span><span class="event-arrow">${icon("arrow")}</span></button>`).join("");
}
function homePage() {
  if (state.loading) return `<section class="page"><div class="page-header"><div><p class="eyebrow">AEGIS / FIELD NODE</p><h2>Monitoring</h2><p>Connecting to the Core service…</p></div></div><div class="loading-state">Establishing secure zone link</div></section>`;
  const critical = state.cameras.filter((camera) => camera.status === "red").length;
  const refreshPulse = state.apiOnline && Date.now() - state.refreshCompletedAt < 800 ? " refresh-complete" : "";
  return `<section class="page"><div class="page-header"><div><p class="eyebrow">${new Date().toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }).toUpperCase()}</p><h2>Monitoring</h2><p>${critical ? `${critical} feed${critical > 1 ? "s" : ""} need attention` : "All monitored areas are stable"}</p></div><div class="live-pill"><i></i> Live</div></div><div class="section-label"><h3>Active feeds</h3><span>${state.cameras.length.toString().padStart(2, "0")} feeds</span></div><div class="camera-grid">${state.cameras.map(cameraCard).join("")}</div><div class="api-strip"><span class="api-state ${state.apiOnline ? "" : "offline"}${refreshPulse}"><i class="status-light"></i>${state.apiOnline ? "Core connected" : "Core unavailable / local mode"}<span class="refresh-indicator ${state.refreshing ? "is-refreshing" : ""}">${icon("refresh")}</span></span><span>Auto sync ${refreshLabel()}</span></div>${recommendationBlock()}<div class="section-label" style="margin-top:28px"><h3>Priority events</h3><span>Latest</span></div><div class="event-list">${priorityEvents()}</div><label class="upload-row" for="video-input"><span class="upload-icon">${icon("upload")}</span><span class="upload-copy"><strong>Add CCTV footage</strong><span>Upload a video for local review</span></span><span class="upload-button">Select</span><input class="file-input" id="video-input" type="file" accept="video/*" /></label></section>`;
}
function historyEntry(entry) { return `<button class="history-entry ${entry.severity}" data-event-camera="${entry.cameraId}"><time>${entry.time}</time><strong>${entry.cameraName}</strong><p>${entry.type} · ${entry.description}</p></button>`; }
function analyticsPage() {
  const sorted = [...state.history].sort((a, b) => (a.severity === "red" ? -1 : 1) - (b.severity === "red" ? -1 : 1)); const worst = state.cameras.find((camera) => camera.status === "red") || state.cameras.find((camera) => camera.status === "yellow") || state.cameras[0];
  return `<section class="page"><div class="page-header"><div><p class="eyebrow">EVENT ARCHIVE / 30 DAYS</p><h2>History</h2><p>Detection patterns across your feeds</p></div></div><div class="section-label"><h3>Most problematic feed</h3><span>Live ranking</span></div><article class="history-hero"><div class="hero-art">${cameraPreview(worst, false)}</div><div class="hero-copy"><div><h3>${worst.name}</h3><p>${worst.detectionType} · ${worst.density} people observed</p></div><span class="severity-badge">${titleForStatus(worst.status)}</span></div></article><div class="section-label"><h3>Detection history</h3><span>${state.history.length.toString().padStart(2, "0")} events</span></div><div class="history-timeline">${sorted.length ? sorted.map(historyEntry).join("") : '<div class="empty-state">No detection history yet.</div>'}</div></section>`;
}
function refreshPicker() { if (!state.refreshSheetOpen) return ""; const closing = state.refreshSheetClosing ? " closing" : ""; return `<div class="refresh-picker-backdrop${closing}" data-action="close-refresh"></div><section class="refresh-picker${closing}" aria-label="Choose Core refresh interval"><div class="refresh-picker-head"><div><p class="eyebrow">SYNC CONFIGURATION</p><h3>Core refresh</h3></div><button class="icon-button" data-action="close-refresh" aria-label="Close refresh interval selector">${icon("close")}</button></div><div class="refresh-options">${refreshOptions.map((option, index) => `<button class="refresh-option ${option.ms === state.refreshIntervalMs ? "selected" : ""}" data-refresh-ms="${option.ms}" style="--option-index:${index}"><span>${option.label}</span>${option.ms === state.refreshIntervalMs ? icon("check") : ""}</button>`).join("")}</div></section>`; }
function settingsPage() { const notificationsLabel = state.priorityNotificationsEnabled ? "Enabled" : "Disabled"; return `<section class="page"><div class="page-header"><div><p class="eyebrow">SYSTEM CONFIGURATION</p><h2>Settings</h2><p>Minimal controls for this field node</p></div></div><div class="settings-list"><div class="settings-group"><h3>Notifications</h3><div class="settings-row"><span class="settings-icon">${icon("bell")}</span><span>Priority event alerts</span><small>${notificationsLabel}</small><button class="toggle ${state.priorityNotificationsEnabled ? "on" : ""}" data-action="toggle-priority" aria-pressed="${state.priorityNotificationsEnabled}" aria-label="Turn priority event alerts ${state.priorityNotificationsEnabled ? "off" : "on"}"><i></i></button></div></div><div class="settings-group"><h3>Video</h3><div class="settings-row"><span class="settings-icon">${icon("video")}</span><span>Input mode</span><small>Uploaded footage</small></div><button class="settings-row settings-action" data-action="open-refresh"><span class="settings-icon">${icon("activity")}</span><span>Core refresh</span><small>${refreshLabel()}</small><span class="row-chevron">${icon("arrow")}</span></button></div><div class="settings-group"><h3>Detection</h3><div class="settings-row"><span class="settings-icon">${icon("alert")}</span><span>Severity thresholds</span><small>Core managed</small></div></div><div class="settings-group"><h3>About</h3><div class="about-card"><strong>Aegis / Control room</strong>Version 1.0 · Industrial AI CCTV monitoring<br />API endpoint: ${API_BASE}</div></div></div>${refreshPicker()}</section>`; }
function reportPage() {
  if (state.reportSent) return `<section class="page"><div class="page-header"><div><p class="eyebrow">FIELD SUPPORT</p><h2>Report issue</h2></div></div><div class="success-panel"><span class="success-mark">✓</span><h3>Report submitted</h3><p>Thanks for helping us improve the control room.</p></div></section>`;
  const issues = ["Video not loading", "Detection seems incorrect", "Notification problem", "App performance problem", "Something else"];
  return `<section class="page"><div class="page-header"><div><p class="eyebrow">FIELD SUPPORT</p><h2>Report issue</h2><p>Tell us when the app itself needs attention.</p></div></div><form class="report-form" id="report-form"><div><label class="form-label">What went wrong?</label><div class="issue-options">${issues.map((issue, index) => `<label class="issue-option"><input type="radio" name="issue" value="${issue}" ${index === 0 ? "checked" : ""} /><span>${issue}</span></label>`).join("")}</div></div><div><label class="form-label" for="report-details">Additional detail <span>(optional)</span></label><textarea id="report-details" placeholder="Add a short note for the team..."></textarea></div><button class="primary-button submit-report" type="submit">Submit report ${icon("arrow")}</button></form></section>`;
}
function render() { document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.route === state.route)); content.innerHTML = state.route === "home" ? homePage() : state.route === "analytics" ? analyticsPage() : state.route === "settings" ? settingsPage() : reportPage(); bindPageEvents(); }

function openDetails(camera) {
  const severity = severityFor(camera.status);
  detailContent.innerHTML = `<div class="detail-header"><p class="eyebrow">CAMERA DETAIL / ${camera.id}</p><h2 id="detail-title">${camera.name}</h2><div class="detail-status" style="--severity:var(--${severity})"><i></i>${titleForStatus(camera.status)} // ${camera.status === "red" ? "Immediate attention" : camera.status === "yellow" ? "Monitor activity" : "No action required"}</div></div><div class="detail-feed-wrap severity-${severity}" style="margin-top:19px">${cameraPreview(camera, true)}</div><div class="detail-facts"><div class="detail-fact"><label>Detection</label><strong>${camera.detectionType}</strong></div><div class="detail-fact"><label>Timestamp</label><strong>${camera.timestamp}</strong></div><div class="detail-fact"><label>Location / source</label><strong>${camera.location || camera.videoSource}</strong></div><div class="detail-fact"><label>Density</label><strong>${camera.density} / ${camera.capacity || 100} people</strong></div></div><form class="density-form" id="density-form"><label for="density-value">Core density override <span>testing control</span></label><div><input id="density-value" type="number" min="0" value="${camera.density}" required /><button class="secondary-button" type="submit">Sync density</button></div></form><p class="detail-description">${camera.description}</p><div class="detail-actions"><button class="secondary-button" data-action="close-detail">Collapse view</button><button class="primary-button" data-action="open-history">View history ${icon("arrow")}</button></div>`;
  backdrop.hidden = false; requestAnimationFrame(() => { backdrop.classList.add("open"); detailModal.classList.add("open"); detailModal.setAttribute("aria-hidden", "false"); });
  detailContent.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", () => { if (button.dataset.action === "close-detail") closeDetails(); else { closeDetails(); state.route = "analytics"; render(); } }));
  document.getElementById("density-form").addEventListener("submit", async (event) => { event.preventDefault(); const density = Number(document.getElementById("density-value").value); try { const updated = await CoreApi.updateDensity(camera.id, density); mergeZones([updated]); state.history.unshift({ cameraId: updated.id, cameraName: updated.name, severity: updated.status, type: "Crowd density", time: `Today, ${nowLabel()}`, description: `Core density synchronized at ${updated.density} people.` }); addNotification({ type: severityFor(updated.status), cameraId: updated.id, eventKey: `density-${updated.id}-${Date.now()}`, title: `${updated.name} density updated`, subtitle: `Core reports ${updated.density} people / status ${updated.status}.` }); MockDetectionStore.save(); render(); openDetails(state.cameras.find((item) => item.id === updated.id)); showToast("Core density synchronized"); } catch { showToast("Could not update Core density"); } });
}
function closeDetails() { detailModal.classList.remove("open"); detailModal.setAttribute("aria-hidden", "true"); setTimeout(() => { if (!detailModal.classList.contains("open") && !notificationDrawer.classList.contains("open")) backdrop.hidden = true; }, 400); }
function showNotifications() { notificationDrawer.innerHTML = `<div class="drawer-grabber"></div><div class="drawer-head"><div><p class="eyebrow">LIVE EVENT STREAM</p><h2 id="notifications-title">Notifications</h2></div><button class="icon-button" id="close-notifications" aria-label="Close notifications">${icon("close")}</button></div><div id="notification-list">${state.notifications.length ? state.notifications.map((event) => `<div class="drawer-event"><span class="event-icon ${event.type === "yellow" ? "yellow" : ""}">${icon(event.type === "red" ? "alert" : "arrow")}</span><span class="event-copy"><strong>${event.title}</strong><span>${event.subtitle}</span></span><time>${event.time}</time></div>`).join("") : '<div class="empty-state">No notifications yet.</div>'}</div>`; notificationDrawer.classList.add("open"); notificationDrawer.setAttribute("aria-hidden", "false"); backdrop.hidden = false; requestAnimationFrame(() => backdrop.classList.add("open")); document.getElementById("close-notifications").addEventListener("click", closeNotifications); }
function closeNotifications() { notificationDrawer.classList.remove("open"); notificationDrawer.setAttribute("aria-hidden", "true"); setTimeout(() => { if (!notificationDrawer.classList.contains("open") && !detailModal.classList.contains("open")) backdrop.hidden = true; }, 400); }
function showToast(message) { toast.textContent = message; toast.classList.add("show"); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove("show"), 2800); }

function bindPageEvents() {
  document.querySelectorAll(".camera-card").forEach((card) => { let timer; let longPressed = false; const open = () => { const camera = state.cameras.find((item) => item.id === card.dataset.cameraId); if (camera) openDetails(camera); }; card.addEventListener("pointerdown", () => { longPressed = false; timer = setTimeout(() => { longPressed = true; open(); }, 480); }); ["pointerup", "pointerleave", "pointercancel"].forEach((event) => card.addEventListener(event, () => clearTimeout(timer))); card.addEventListener("click", () => { if (!longPressed) open(); }); card.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } }); });
  document.querySelectorAll("[data-event-camera]").forEach((item) => item.addEventListener("click", () => { const camera = state.cameras.find((candidate) => candidate.id === item.dataset.eventCamera); if (camera) openDetails(camera); }));
  const upload = document.getElementById("video-input"); if (upload) upload.addEventListener("change", (event) => { const file = event.target.files[0]; if (!file) return; const camera = { id: `UP${Date.now().toString().slice(-3)}`, name: file.name.replace(/\.[^/.]+$/, "").slice(0, 22) || "Uploaded footage", scene: "loading", detectionType: "Pending CV review", location: "Local upload", videoSource: "Browser session", timestamp: `Uploaded ${nowLabel()}`, description: "This footage is queued for the Core detection pipeline.", density: 0, status: "green", capacity: 100, videoUrl: URL.createObjectURL(file) }; state.cameras.push(camera); addNotification({ type: "green", cameraId: camera.id, title: "CCTV footage added", subtitle: `${camera.name} is ready for review.` }, { respectPreference: false }); render(); showToast("Footage added to active feeds"); });
  const accept = document.querySelector('[data-action="accept-route"]'); if (accept) accept.addEventListener("click", () => { state.selectedRoute = state.recommendation.to_zone; showToast(`Route ${state.selectedRoute} is now active`); render(); });
  const priorityToggle = document.querySelector('[data-action="toggle-priority"]'); if (priorityToggle) priorityToggle.addEventListener("click", () => { state.priorityNotificationsEnabled = !state.priorityNotificationsEnabled; localStorage.setItem(PRIORITY_KEY, String(state.priorityNotificationsEnabled)); render(); showToast(`Priority alerts ${state.priorityNotificationsEnabled ? "enabled" : "disabled"}`); });
  const refreshRow = document.querySelector('[data-action="open-refresh"]'); if (refreshRow) refreshRow.addEventListener("click", () => { state.refreshSheetOpen = true; render(); });
  document.querySelectorAll('[data-action="close-refresh"]').forEach((closeRefresh) => closeRefresh.addEventListener("click", () => closeRefreshPicker()));
  document.querySelectorAll("[data-refresh-ms]").forEach((option) => option.addEventListener("click", () => { state.refreshIntervalMs = Number(option.dataset.refreshMs); localStorage.setItem(REFRESH_KEY, String(state.refreshIntervalMs)); startCoreRefreshTimer(); const label = refreshLabel(); closeRefreshPicker(() => showToast(`Core refresh set to ${label}`)); }));
  const form = document.getElementById("report-form"); if (form) form.addEventListener("submit", (event) => { event.preventDefault(); state.reportSent = true; render(); setTimeout(() => { state.reportSent = false; state.route = "home"; render(); }, 2600); });
}

document.querySelectorAll("[data-icon]").forEach((element) => { element.innerHTML = icon(element.dataset.icon); });
document.querySelectorAll(".nav-item").forEach((item) => item.addEventListener("click", () => { state.route = item.dataset.route; state.reportSent = false; state.refreshSheetOpen = false; render(); }));
document.getElementById("notifications-button").addEventListener("click", showNotifications);
document.getElementById("close-detail").addEventListener("click", closeDetails);
document.getElementById("menu-button").addEventListener("click", () => showToast(`Core endpoint: ${API_BASE}`));
backdrop.addEventListener("click", () => { closeDetails(); closeNotifications(); });
window.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeDetails(); closeNotifications(); } });

MockDetectionStore.load();
render();
refreshCore();
startCoreRefreshTimer();
