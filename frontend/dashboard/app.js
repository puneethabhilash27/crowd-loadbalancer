/*
 * Aegis dashboard
 * UI -> app state -> CoreApi -> FastAPI
 *
 * The browser is a read-only view of Core. CV publishes counts to Core, while
 * Core publishes zone state and transition events back to this dashboard.
 */
const API_BASE = window.AEGIS_API_BASE || localStorage.getItem("aegis-api-base") || "http://127.0.0.1:8000";
const STORAGE_KEY = "aegis-detection-history";
const PRIORITY_KEY = "aegis-priority-notifications";
const REFRESH_KEY = "aegis-core-refresh-ms";
const THEME_KEY = "aegis-theme";
const ACCENT_KEY = "aegis-accent";
const DENSITY_KEY = "aegis-density";
const DASHBOARD_VISIBILITY_KEY = "aegis-dashboard-visibility";
const validThemes = ["dark", "light"];
const validAccents = ["blue", "purple", "teal", "orange"];
const validDensities = ["compact", "comfortable"];
const defaultDashboardVisibility = { recommendation: true, events: true, upload: true };
const readPreference = (key, choices, fallback) => { const value = localStorage.getItem(key); return choices.includes(value) ? value : fallback; };
let storedDashboardVisibility = { ...defaultDashboardVisibility };
try {
  const parsedVisibility = JSON.parse(localStorage.getItem(DASHBOARD_VISIBILITY_KEY) || "null");
  if (parsedVisibility && typeof parsedVisibility === "object") storedDashboardVisibility = { ...defaultDashboardVisibility, ...Object.fromEntries(Object.keys(defaultDashboardVisibility).map((key) => [key, parsedVisibility[key] !== false])) };
} catch (_) { /* Use defaults when browser storage is unavailable or malformed. */ }
const refreshOptions = [
  { ms: 5000, label: "5 seconds" },
  { ms: 15000, label: "15 seconds" },
  { ms: 30000, label: "30 seconds" },
  { ms: 45000, label: "45 seconds" },
  { ms: 60000, label: "1 minute" },
  { ms: 120000, label: "2 minutes" }
];
const storedRefresh = Number(localStorage.getItem(REFRESH_KEY));
const storedPriority = localStorage.getItem(PRIORITY_KEY);
let refreshTimer;
let refreshInFlight = false;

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
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  moon: '<path d="M20.4 15.6A8.5 8.5 0 0 1 8.4 3.6 8.5 8.5 0 1 0 20.4 15.6z"/>',
  gear: '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.42 1.42-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V20h-2v-.48a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-1.42-1.42.06-.06A1.7 1.7 0 0 0 9.4 15a1.7 1.7 0 0 0-1.56-1.03H7v-2h.84A1.7 1.7 0 0 0 9.4 11a1.7 1.7 0 0 0-.34-1.88L9 9.06l1.42-1.42.06.06a1.7 1.7 0 0 0 1.88.34A1.7 1.7 0 0 0 13.39 6.5V6h2v.5a1.7 1.7 0 0 0 1.03 1.54 1.7 1.7 0 0 0 1.88-.34l.06-.06 1.42 1.42-.06.06a1.7 1.7 0 0 0-.34 1.88A1.7 1.7 0 0 0 20.94 12H21v2h-.06A1.7 1.7 0 0 0 19.4 15z"/>'
};

const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || ""}</svg>`;
const nowLabel = () => new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(new Date());
const severityFor = (status) => status === "red" ? "red" : status === "yellow" ? "yellow" : "green";
const titleForStatus = (status) => status === "red" ? "Severe" : status === "yellow" ? "Warning" : "Safe";

const cameraSeed = [
  { id: "Z1", name: "Zone 1", scene: "entrance", density: 0, status: "green", detectionType: "YOLO person count", location: "Core zone Z1", description: "Waiting for the CCTV detection pipeline.", timestamp: "Not reported", videoSource: "Core zone Z1" },
  { id: "Z2", name: "Zone 2", scene: "yard", density: 0, status: "green", detectionType: "YOLO person count", location: "Core zone Z2", description: "Waiting for the CCTV detection pipeline.", timestamp: "Not reported", videoSource: "Core zone Z2" },
  { id: "Z3", name: "Zone 3", scene: "garage", density: 0, status: "green", detectionType: "YOLO person count", location: "Core zone Z3", description: "Waiting for the CCTV detection pipeline.", timestamp: "Not reported", videoSource: "Core zone Z3" },
  { id: "Z4", name: "Zone 4", scene: "vault", density: 0, status: "green", detectionType: "YOLO person count", location: "Core zone Z4", description: "Waiting for the CCTV detection pipeline.", timestamp: "Not reported", videoSource: "Core zone Z4" }
];

const state = { route: "home", cameras: cameraSeed.map((camera) => ({ ...camera, capacity: 50 })), history: [], notifications: [], notificationsHydrated: false, recommendation: null, apiOnline: false, telegramConfigured: false, reportSent: false, selectedRoute: null, loading: true, priorityNotificationsEnabled: storedPriority !== "false", refreshIntervalMs: refreshOptions.some((option) => option.ms === storedRefresh) ? storedRefresh : 5000, refreshSheetOpen: false, refreshSheetClosing: false, refreshing: false, refreshCompletedAt: 0, theme: readPreference(THEME_KEY, validThemes, "dark"), accent: readPreference(ACCENT_KEY, validAccents, "teal"), density: readPreference(DENSITY_KEY, validDensities, "comfortable"), dashboardVisibility: storedDashboardVisibility, dashboardCustomizerOpen: false, appearanceOpen: false };
const content = document.getElementById("app-content");
const backdrop = document.getElementById("modal-backdrop");
const detailModal = document.getElementById("detail-modal");
const detailContent = document.getElementById("detail-content");
const notificationDrawer = document.getElementById("notification-drawer");
const toast = document.getElementById("toast");
const appearanceButton = document.getElementById("appearance-button");
const appearancePopover = document.getElementById("appearance-popover");

function applyPreferences() {
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.dataset.accent = state.accent;
  document.documentElement.dataset.density = state.density;
  document.documentElement.dataset.showRecommendation = String(dashboardSectionVisible("recommendation"));
  document.documentElement.dataset.showEvents = String(dashboardSectionVisible("events"));
  document.documentElement.dataset.showUpload = String(dashboardSectionVisible("upload"));
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute("content", state.theme === "light" ? "#eef4f1" : "#07100e");
  syncAppearanceControls();
}
function persistPreference(key, value) { localStorage.setItem(key, value); }
function syncAppearanceControls() {
  if (!appearanceButton || !appearancePopover) return;
  appearanceButton.setAttribute("aria-label", `${state.appearanceOpen ? "Close" : "Open"} appearance controls`);
  appearanceButton.setAttribute("aria-expanded", String(state.appearanceOpen));
  appearanceButton.classList.toggle("active", state.appearanceOpen);
  const appearanceIcon = appearanceButton.querySelector(".appearance-icon");
  if (appearanceIcon) appearanceIcon.innerHTML = icon(state.theme === "dark" ? "sun" : "moon");
  appearancePopover.hidden = !state.appearanceOpen;
  appearancePopover.querySelectorAll("[data-theme-option]").forEach((button) => { const selected = button.dataset.themeOption === state.theme; button.classList.toggle("selected", selected); button.setAttribute("aria-pressed", String(selected)); });
  appearancePopover.querySelectorAll("[data-accent-option]").forEach((button) => { const selected = button.dataset.accentOption === state.accent; button.classList.toggle("selected", selected); button.setAttribute("aria-pressed", String(selected)); });
  appearancePopover.querySelectorAll("[data-density-option]").forEach((button) => { const selected = button.dataset.densityOption === state.density; button.classList.toggle("selected", selected); button.setAttribute("aria-pressed", String(selected)); });
}
function setAppearancePreference(type, value) {
  if (type === "theme" && validThemes.includes(value)) { state.theme = value; persistPreference(THEME_KEY, value); }
  if (type === "accent" && validAccents.includes(value)) { state.accent = value; persistPreference(ACCENT_KEY, value); }
  if (type === "density" && validDensities.includes(value)) { state.density = value; persistPreference(DENSITY_KEY, value); }
  applyPreferences();
}
function dashboardSectionVisible(section) { return state.dashboardVisibility[section] !== false; }
function dashboardCustomizer() {
  const labels = { recommendation: "Route recommendations", events: "Priority events", upload: "CCTV clip upload" };
  return `<div class="dashboard-customizer"><p class="settings-help">Choose which non-essential sections appear on the Monitoring page. Nothing is hidden by default.</p>${Object.entries(labels).map(([key, label]) => `<button class="visibility-option" type="button" data-dashboard-section="${key}" aria-pressed="${dashboardSectionVisible(key)}"><span>${label}</span><small>${dashboardSectionVisible(key) ? "Visible" : "Hidden"}</small><i></i></button>`).join("")}</div>`;
}
function mountDashboardCustomizer() {
  if (state.route !== "settings") return;
  const list = content.querySelector(".settings-list");
  if (!list || list.querySelector(".dashboard-visibility-group")) return;
  const visibleCount = Object.values(state.dashboardVisibility).filter(Boolean).length;
  const group = document.createElement("div");
  group.className = "settings-group dashboard-visibility-group";
  group.innerHTML = `<h3>Dashboard</h3><button class="settings-row settings-action" data-action="toggle-customize" aria-expanded="${state.dashboardCustomizerOpen}"><span class="settings-icon">${icon("sliders")}</span><span>Customize dashboard</span><small>${visibleCount} of 3 visible</small><span class="row-chevron">${icon("arrow")}</span></button>${state.dashboardCustomizerOpen ? dashboardCustomizer() : ""}`;
  list.insertBefore(group, list.children[1] || null);
  group.querySelector('[data-action="toggle-customize"]').addEventListener("click", () => { state.dashboardCustomizerOpen = !state.dashboardCustomizerOpen; render(); });
  group.querySelectorAll("[data-dashboard-section]").forEach((button) => button.addEventListener("click", () => {
    const section = button.dataset.dashboardSection;
    state.dashboardVisibility[section] = !dashboardSectionVisible(section);
    persistPreference(DASHBOARD_VISIBILITY_KEY, JSON.stringify(state.dashboardVisibility));
    applyPreferences();
    render();
    showToast(`${button.querySelector("span").textContent} ${dashboardSectionVisible(section) ? "shown" : "hidden"}`);
  }));
}

const DetectionStore = {
  load() {
    try { state.history = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { state.history = []; }
    if (!Array.isArray(state.history)) state.history = [];
  },
  save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history.slice(0, 30))); }
};

const CoreApi = {
  async health() { const response = await fetch(`${API_BASE}/health`, { headers: { Accept: "application/json" } }); if (!response.ok) throw new Error(`Health request failed (${response.status})`); return response.json(); },
  async getZones() { const response = await fetch(`${API_BASE}/zones`, { headers: { Accept: "application/json" } }); if (!response.ok) throw new Error(`Zones request failed (${response.status})`); return response.json(); },
  async getCameras() { const response = await fetch(`${API_BASE}/cameras`, { headers: { Accept: "application/json" } }); if (!response.ok) throw new Error(`Cameras request failed (${response.status})`); return response.json(); },
  async getNotifications() { const response = await fetch(`${API_BASE}/notifications?limit=50`, { headers: { Accept: "application/json" } }); if (!response.ok) throw new Error(`Notifications request failed (${response.status})`); return response.json(); },
  async getNotificationConfig() { const response = await fetch(`${API_BASE}/notifications/config`, { headers: { Accept: "application/json" } }); if (!response.ok) throw new Error(`Notification config request failed (${response.status})`); return response.json(); },
  async uploadVideo(file, zoneId) { const body = new FormData(); body.append("file", file); body.append("zone_id", zoneId); const response = await fetch(`${API_BASE}/video/upload`, { method: "POST", body }); if (!response.ok) { const detail = await response.json().catch(() => ({})); throw new Error(detail.detail?.error || `Video upload failed (${response.status})`); } return response.json(); },
  async getRecommendation(zoneId) { const response = await fetch(`${API_BASE}/recommendations/${encodeURIComponent(zoneId)}`, { headers: { Accept: "application/json" } }); if (response.status === 404) return null; if (!response.ok) throw new Error(`Recommendation request failed (${response.status})`); return response.json(); },
  async updateDensity(zoneId, density) { const response = await fetch(`${API_BASE}/zones/${encodeURIComponent(zoneId)}/density`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ density }) }); if (!response.ok) throw new Error(`Density update failed (${response.status})`); return response.json(); },
  async updateZoneSettings(zoneId, settings) { const response = await fetch(`${API_BASE}/zones/${encodeURIComponent(zoneId)}/settings`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(settings) }); if (!response.ok) { if (response.status === 404) throw new Error("Core needs a restart for zone settings"); const detail = await response.json().catch(() => ({})); throw new Error(detail.detail?.error || `Zone settings update failed (${response.status})`); } return response.json(); }
};

function mergeZones(zones) {
  zones.forEach((zone) => { const camera = state.cameras.find((item) => item.id === zone.id); if (camera) Object.assign(camera, { density: zone.density, status: zone.status, capacity: zone.capacity, yellowThreshold: zone.yellow_threshold, redThreshold: zone.red_threshold, name: zone.name }); });
}
function mergeCameras(cameras) {
  cameras.forEach((remote) => { const camera = state.cameras.find((item) => item.id === remote.zone_id); if (!camera) return; Object.assign(camera, { cameraId: remote.id, videoUrl: remote.source_available ? `${API_BASE}${remote.stream_url}` : null, snapshotUrl: remote.source_available ? `${API_BASE}${remote.snapshot_url}` : null, cameraStatus: remote.status, sourceAvailable: remote.source_available, detectionProcess: remote.detection_process, videoSource: remote.source_name || remote.name }); });
}
function mergeNotifications(events) {
  const previous = new Set(state.notifications.map((event) => event.key));
  events.filter((event) => ["yellow", "red", "route"].includes(event.type)).slice().reverse().forEach((event) => { const isNew = !previous.has(event.id); addNotification({ ...event, key: event.id, eventKey: event.event_key, cameraId: event.zone_id, toZone: event.to_zone, time: new Date(event.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }, { respectPreference: false, notifyBrowser: state.notificationsHydrated && isNew && ["yellow", "red"].includes(event.type) }); if (isNew && event.zone_id && event.type !== "route") { const camera = state.cameras.find((item) => item.id === event.zone_id); state.history.unshift({ cameraId: event.zone_id, cameraName: camera?.name || event.zone_id, severity: event.type, type: "Crowd density", time: new Date(event.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), description: event.subtitle }); } });
  state.notificationsHydrated = true;
  state.history = state.history.slice(0, 30); DetectionStore.save();
}
function notifyBrowser(notification) {
  if (!state.priorityNotificationsEnabled) return;
  if ("Notification" in window && Notification.permission === "granted") new Notification(notification.title, { body: notification.subtitle, tag: notification.key || notification.eventKey });
  else showToast(`${notification.title}: ${notification.subtitle}`);
}
function addNotification(notification, { respectPreference = true, notifyBrowser: shouldNotifyBrowser = false } = {}) {
  if (!["yellow", "red", "route"].includes(notification.type)) return;
  if (respectPreference && !state.priorityNotificationsEnabled) return;
  const key = notification.key || notification.eventKey || `${notification.type}-${notification.cameraId || notification.toZone}`;
  if (state.notifications.some((item) => item.key === key)) return;
  state.notifications.unshift({ ...notification, key, time: notification.time || nowLabel() }); state.notifications = state.notifications.slice(0, 10);
  if (shouldNotifyBrowser) notifyBrowser({ ...notification, key });
}
async function refreshCore() {
  if (refreshInFlight) return;
  const firstLoad = state.loading;
  refreshInFlight = true;
  state.refreshing = true;
  syncHomeLiveDom();
  try {
    await CoreApi.health(); const [zones, cameras, events, notificationConfig] = await Promise.all([CoreApi.getZones(), CoreApi.getCameras(), CoreApi.getNotifications(), CoreApi.getNotificationConfig()]); mergeZones(zones); mergeCameras(cameras); mergeNotifications(events); state.telegramConfigured = notificationConfig.telegram_configured; state.apiOnline = true;
    const critical = state.cameras.find((camera) => camera.status === "red");
    if (critical) { const result = await CoreApi.getRecommendation(critical.id); state.recommendation = result && result.recommendation ? { ...result.recommendation, fromZone: critical.id, fromName: critical.name } : null; } else state.recommendation = null;
  } catch { state.apiOnline = false; } finally {
    state.loading = false;
    state.refreshing = false;
    refreshInFlight = false;
    if (firstLoad || (state.route !== "home" && state.route !== "settings")) render();
    else if (state.route === "home") syncHomeLiveDom();
    else syncSettingsLiveDom();
    if (state.apiOnline) {
      state.refreshCompletedAt = Date.now();
      setTimeout(() => { state.refreshCompletedAt = 0; syncHomeLiveDom(); }, 800);
    }
  }
}

function refreshLabel() { return refreshOptions.find((option) => option.ms === state.refreshIntervalMs)?.label || "30 seconds"; }
function startCoreRefreshTimer() { clearInterval(refreshTimer); refreshTimer = setInterval(refreshCore, state.refreshIntervalMs); }
function closeRefreshPicker(afterClose) { if (!state.refreshSheetOpen || state.refreshSheetClosing) return; state.refreshSheetClosing = true; render(); setTimeout(() => { state.refreshSheetOpen = false; state.refreshSheetClosing = false; render(); if (afterClose) afterClose(); }, 260); }

function cameraPreview(camera, detail = false) {
  if (camera.videoUrl) return `<img class="${detail ? "detail-feed feed-video" : "feed-video"}" src="${camera.videoUrl}" alt="Live CCTV feed for ${camera.name}" onerror="this.onerror=null;this.src='${camera.snapshotUrl || ""}'"><div class="feed-overlay"><span>${camera.cameraId || camera.id} / LIVE</span><span class="rec">REC</span></div>`;
  return `<div class="${detail ? "detail-feed feed-art" : "feed-art"}" data-scene="${camera.scene}"><div class="feed-grid"></div><div class="feed-scan"></div><div class="feed-overlay"><span>${camera.id} / LIVE</span><span class="rec">REC</span></div></div>`;
}
function cameraCard(camera) { const severity = severityFor(camera.status); const occupancy = Math.min(100, Math.round((camera.density / Math.max(camera.capacity || 50, 1)) * 100)); return `<article class="camera-card" data-camera-id="${camera.id}" tabindex="0" aria-label="${camera.name}, ${titleForStatus(camera.status)}. Press and hold for details"><div class="camera-visual severity-${severity}"><span class="severity-dot" aria-hidden="true"></span><div class="camera-feed" data-video-url="${camera.videoUrl || ""}">${cameraPreview(camera)}</div></div><p class="camera-name">${camera.name}</p><p class="camera-meta"><span class="camera-status-label severity-${severity}">${titleForStatus(camera.status)}</span> // ${camera.id} // <span class="camera-count" data-count="${camera.density}">${camera.density}</span> / ${camera.capacity} people</p><div class="occupancy-track" role="progressbar" aria-label="${camera.name} occupancy" aria-valuemin="0" aria-valuemax="${camera.capacity}" aria-valuenow="${camera.density}"><span class="occupancy-fill severity-${severity}" style="width:${occupancy}%"></span></div></article>`; }

function bindEventCameraItems(root = content) {
  root.querySelectorAll("[data-event-camera]").forEach((item) => item.addEventListener("click", () => {
    const camera = state.cameras.find((candidate) => candidate.id === item.dataset.eventCamera);
    if (camera) openDetails(camera);
  }));
}

function bindRouteAction(root = content) {
  const accept = root.querySelector('[data-action="accept-route"]');
  if (accept) accept.addEventListener("click", () => {
    state.selectedRoute = state.recommendation.to_zone;
    showToast(`Route ${state.selectedRoute} is now active`);
    syncHomeLiveDom();
  });
}

function animateCount(element, nextValue) {
  const next = Number(nextValue) || 0;
  const current = Number(element.dataset.count ?? element.textContent) || 0;
  if (current === next) return;
  if (element._countAnimation) cancelAnimationFrame(element._countAnimation);
  const started = performance.now();
  const duration = 420;
  const tick = (now) => {
    const progress = Math.min(1, (now - started) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = Math.round(current + (next - current) * eased);
    if (progress < 1) element._countAnimation = requestAnimationFrame(tick);
    else { element.dataset.count = String(next); element.classList.remove("value-updated"); void element.offsetWidth; element.classList.add("value-updated"); }
  };
  element._countAnimation = requestAnimationFrame(tick);
}

function syncHomeLiveDom() {
  const home = content.querySelector(".page");
  if (!home || state.loading) return;

  const critical = state.cameras.filter((camera) => camera.status === "red").length;
  const summary = home.querySelector("#monitoring-summary");
  if (summary) summary.textContent = critical ? `${critical} feed${critical > 1 ? "s" : ""} need attention` : "All monitored areas are stable";
  const feedCount = home.querySelector("#feed-count");
  if (feedCount) feedCount.textContent = `${state.cameras.length.toString().padStart(2, "0")} feeds`;

  state.cameras.forEach((camera) => {
    const card = home.querySelector(`[data-camera-id="${camera.id}"]`);
    if (!card) return;
    const visual = card.querySelector(".camera-visual");
    if (visual) {
      visual.className = `camera-visual severity-${severityFor(camera.status)}`;
      const feed = visual.querySelector(".camera-feed");
      const currentVideo = Boolean(feed?.querySelector("img.feed-video"));
      const currentUrl = feed?.dataset.videoUrl || "";
      const desiredUrl = camera.videoUrl || "";
      if (feed && (currentVideo !== Boolean(camera.videoUrl) || currentUrl !== desiredUrl)) {
        feed.innerHTML = cameraPreview(camera);
        feed.dataset.videoUrl = desiredUrl;
      }
    }
    const statusLabel = card.querySelector(".camera-status-label");
    if (statusLabel) { statusLabel.className = `camera-status-label severity-${severityFor(camera.status)}`; statusLabel.textContent = titleForStatus(camera.status); }
    const count = card.querySelector(".camera-count");
    if (count) animateCount(count, camera.density);
    const occupancy = card.querySelector(".occupancy-fill");
    if (occupancy) { occupancy.className = `occupancy-fill severity-${severityFor(camera.status)}`; occupancy.style.width = `${Math.min(100, Math.round((camera.density / Math.max(camera.capacity || 50, 1)) * 100))}%`; }
    const track = card.querySelector(".occupancy-track");
    if (track) { track.setAttribute("aria-valuemax", String(camera.capacity || 50)); track.setAttribute("aria-valuenow", String(camera.density)); }
    card.setAttribute("aria-label", `${camera.name}, ${titleForStatus(camera.status)}. Press and hold for details`);
  });

  const apiState = home.querySelector("#core-status");
  if (apiState) {
    apiState.className = `api-state ${state.apiOnline ? "" : "offline"}${state.apiOnline && Date.now() - state.refreshCompletedAt < 800 ? " refresh-complete" : ""}`;
    const statusLabel = apiState.querySelector(".core-status-label");
    if (statusLabel) statusLabel.textContent = state.apiOnline ? "Core connected" : "Core unavailable / local mode";
  }
  const indicator = home.querySelector("#refresh-indicator");
  if (indicator) indicator.classList.toggle("is-refreshing", state.refreshing);
  const syncLabel = home.querySelector("#sync-label");
  if (syncLabel) syncLabel.textContent = `Auto sync ${refreshLabel()}`;

  const recommendation = home.querySelector("#route-recommendation");
  if (recommendation) {
    const nextRecommendation = recommendationBlock();
    if (recommendation.innerHTML !== nextRecommendation) { recommendation.innerHTML = nextRecommendation; bindRouteAction(recommendation); }
  }
  const eventList = home.querySelector("#priority-event-list");
  if (eventList) {
    eventList.innerHTML = priorityEvents();
    bindEventCameraItems(eventList);
  }
  const notificationDot = document.querySelector(".notification-dot");
  if (notificationDot) notificationDot.hidden = !state.notifications.length;
}

function syncSettingsLiveDom() {
  const settings = content.querySelector(".page");
  if (!settings || state.loading) return;
  state.cameras.forEach((camera) => {
    const form = settings.querySelector(`[data-zone-id="${camera.id}"]`);
    if (!form) return;
    const current = form.querySelector(".zone-settings-current");
    if (current) current.textContent = `${camera.id} · currently ${camera.density} people`;
    const badge = form.querySelector(".severity-badge");
    if (badge) {
      badge.className = `severity-badge severity-${severityFor(camera.status)}`;
      badge.textContent = titleForStatus(camera.status);
    }
  });
}

function recommendationBlock() {
  if (!state.recommendation) return ""; const rec = state.recommendation; const accepted = state.selectedRoute === rec.to_zone;
  return `<section class="recommendation"><div class="recommendation-head">${icon("alert")}<h3>Alternate route recommended</h3></div><p>${rec.fromName || rec.from_zone} is currently severe. Redirect activity toward a safer connected zone.</p><div class="route-row"><span class="route-chip">${accepted ? "ACTIVE / " : "ROUTE / "}${rec.to_zone}</span><button class="primary-button" data-action="accept-route" ${accepted ? "disabled" : ""}>${accepted ? icon("check") + " Route active" : "Use route"}</button></div></section>`;
}
function priorityEvents() {
  const events = state.notifications.slice(0, 3); if (!events.length) return `<div class="empty-state">No priority events. The field is quiet.</div>`;
  return events.map((event) => `<button class="event-item" data-event-camera="${event.cameraId || ""}"><span class="event-icon ${event.type === "yellow" ? "yellow" : event.type === "green" ? "green" : event.type === "route" ? "route" : ""}">${icon(event.type === "red" ? "alert" : "arrow")}</span><span class="event-copy"><strong>${event.title}</strong><span>${event.subtitle} // ${event.time}</span></span><span class="event-arrow">${icon("arrow")}</span></button>`).join("");
}
function homePage() {
  if (state.loading) return `<section class="page"><div class="page-header"><div><p class="eyebrow">AEGIS / FIELD NODE</p><h2>Monitoring</h2><p>Connecting to the Core service…</p></div></div><div class="loading-state">Establishing secure zone link</div></section>`;
  const critical = state.cameras.filter((camera) => camera.status === "red").length;
  const refreshPulse = state.apiOnline && Date.now() - state.refreshCompletedAt < 800 ? " refresh-complete" : "";
  return `<section class="page"><div class="page-header"><div><p class="eyebrow">${new Date().toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }).toUpperCase()}</p><h2>Monitoring</h2><p id="monitoring-summary">${critical ? `${critical} feed${critical > 1 ? "s" : ""} need attention` : "All monitored areas are stable"}</p></div><div class="live-pill"><i></i> Live</div></div><div class="section-label"><h3>Active feeds</h3><span id="feed-count">${state.cameras.length.toString().padStart(2, "0")} feeds</span></div><div class="camera-grid">${state.cameras.map(cameraCard).join("")}</div><div class="api-strip"><span class="api-state ${state.apiOnline ? "" : "offline"}${refreshPulse}" id="core-status"><i class="status-light"></i><span class="core-status-label">${state.apiOnline ? "Core connected" : "Core unavailable / local mode"}</span><span class="refresh-indicator ${state.refreshing ? "is-refreshing" : ""}" id="refresh-indicator">${icon("refresh")}</span></span><span id="sync-label">Auto sync ${refreshLabel()}</span></div><div id="route-recommendation">${recommendationBlock()}</div><div class="section-label" style="margin-top:28px"><h3>Priority events</h3><span>Latest</span></div><div class="event-list" id="priority-event-list">${priorityEvents()}</div><div class="upload-row"><span class="upload-icon">${icon("upload")}</span><span class="upload-copy"><strong>Process a CCTV clip</strong><span>Upload to Core and start YOLO for a zone</span></span><select class="upload-zone" id="upload-zone-input" aria-label="Zone for uploaded video">${state.cameras.map((camera) => `<option value="${camera.id}">${camera.id}</option>`).join("")}</select><label class="upload-button" for="video-input">Select</label><input class="file-input" id="video-input" type="file" accept="video/*" /></div></section>`;
}
function historyEntry(entry) { return `<button class="history-entry ${entry.severity}" data-event-camera="${entry.cameraId}"><time>${entry.time}</time><strong>${entry.cameraName}</strong><p>${entry.type} · ${entry.description}</p></button>`; }
function analyticsPage() {
  const sorted = [...state.history].sort((a, b) => (a.severity === "red" ? -1 : 1) - (b.severity === "red" ? -1 : 1)); const worst = state.cameras.find((camera) => camera.status === "red") || state.cameras.find((camera) => camera.status === "yellow") || state.cameras[0];
  return `<section class="page"><div class="page-header"><div><p class="eyebrow">EVENT ARCHIVE / 30 DAYS</p><h2>History</h2><p>Detection patterns across your feeds</p></div></div><div class="section-label"><h3>Most problematic feed</h3><span>Live ranking</span></div><article class="history-hero"><div class="hero-art">${cameraPreview(worst, false)}</div><div class="hero-copy"><div><h3>${worst.name}</h3><p>${worst.detectionType} · ${worst.density} people observed</p></div><span class="severity-badge">${titleForStatus(worst.status)}</span></div></article><div class="section-label"><h3>Detection history</h3><span>${state.history.length.toString().padStart(2, "0")} events</span></div><div class="history-timeline">${sorted.length ? sorted.map(historyEntry).join("") : '<div class="empty-state">No detection history yet.</div>'}</div></section>`;
}
function refreshPicker() { if (!state.refreshSheetOpen) return ""; const closing = state.refreshSheetClosing ? " closing" : ""; return `<div class="refresh-picker-backdrop${closing}" data-action="close-refresh"></div><section class="refresh-picker${closing}" aria-label="Choose Core refresh interval"><div class="refresh-picker-head"><div><p class="eyebrow">SYNC CONFIGURATION</p><h3>Core refresh</h3></div><button class="icon-button" data-action="close-refresh" aria-label="Close refresh interval selector">${icon("close")}</button></div><div class="refresh-options">${refreshOptions.map((option, index) => `<button class="refresh-option ${option.ms === state.refreshIntervalMs ? "selected" : ""}" data-refresh-ms="${option.ms}" style="--option-index:${index}"><span>${option.label}</span>${option.ms === state.refreshIntervalMs ? icon("check") : ""}</button>`).join("")}</div></section>`; }
function zoneSettingsCard(camera) { const yellow = camera.yellowThreshold || 50; const red = camera.redThreshold || 80; const capacity = camera.capacity || 50; return `<form class="zone-settings-card" data-zone-settings-form data-zone-id="${camera.id}"><div class="zone-settings-head"><div><strong>${camera.name}</strong><span class="zone-settings-current">${camera.id} · currently ${camera.density} people</span></div><span class="severity-badge severity-${severityFor(camera.status)}">${titleForStatus(camera.status)}</span></div><div class="threshold-grid"><label>Capacity<input name="capacity" type="number" min="1" value="${capacity}" required /></label><label>Yellow from<input name="yellow_threshold" type="number" min="1" value="${yellow}" required /></label><label>Red from<input name="red_threshold" type="number" min="1" value="${red}" required /></label></div><p class="threshold-help">Safe below ${yellow} · Yellow ${yellow}–${red - 1} · Red ${red}+</p><button class="secondary-button zone-save" type="submit">Save ${camera.id} limits</button></form>`; }
function settingsPage() { const notificationsLabel = state.priorityNotificationsEnabled ? "Enabled" : "Disabled"; const telegramLabel = state.telegramConfigured ? "Configured" : "Not configured"; return `<section class="page"><div class="page-header"><div><p class="eyebrow">SYSTEM CONFIGURATION</p><h2>Settings</h2><p>Edit capacity and alert levels for every zone</p></div></div><div class="settings-list"><div class="settings-group"><h3>Notifications</h3><div class="settings-row"><span class="settings-icon">${icon("bell")}</span><span>Priority event alerts</span><small>${notificationsLabel}</small><button class="toggle ${state.priorityNotificationsEnabled ? "on" : ""}" data-action="toggle-priority" aria-pressed="${state.priorityNotificationsEnabled}" aria-label="Turn priority event alerts ${state.priorityNotificationsEnabled ? "off" : "on"}"><i></i></button></div><div class="settings-row"><span class="settings-icon">${icon("arrow")}</span><span>Telegram delivery</span><small>${telegramLabel}</small></div></div><div class="settings-group"><h3>Zone limits</h3><p class="settings-help">Red must be at or below capacity, and yellow must be lower than red.</p><div class="zone-settings-list">${state.cameras.map(zoneSettingsCard).join("")}</div></div><div class="settings-group"><h3>Video</h3><div class="settings-row"><span class="settings-icon">${icon("video")}</span><span>Input mode</span><small>Core MJPEG streams</small></div><button class="settings-row settings-action" data-action="open-refresh"><span class="settings-icon">${icon("activity")}</span><span>Core refresh</span><small>${refreshLabel()}</small><span class="row-chevron">${icon("arrow")}</span></button></div><div class="settings-group"><h3>About</h3><div class="about-card"><strong>Aegis / Control room</strong>Version 1.0 · Industrial AI CCTV monitoring<br />API endpoint: ${API_BASE}</div></div></div>${refreshPicker()}</section>`; }
function reportPage() {
  if (state.reportSent) return `<section class="page"><div class="page-header"><div><p class="eyebrow">FIELD SUPPORT</p><h2>Report issue</h2></div></div><div class="success-panel"><span class="success-mark">✓</span><h3>Report submitted</h3><p>Thanks for helping us improve the control room.</p></div></section>`;
  const issues = ["Video not loading", "Detection seems incorrect", "Notification problem", "App performance problem", "Something else"];
  return `<section class="page"><div class="page-header"><div><p class="eyebrow">FIELD SUPPORT</p><h2>Report issue</h2><p>Tell us when the app itself needs attention.</p></div></div><form class="report-form" id="report-form"><div><label class="form-label">What went wrong?</label><div class="issue-options">${issues.map((issue, index) => `<label class="issue-option"><input type="radio" name="issue" value="${issue}" ${index === 0 ? "checked" : ""} /><span>${issue}</span></label>`).join("")}</div></div><div><label class="form-label" for="report-details">Additional detail <span>(optional)</span></label><textarea id="report-details" placeholder="Add a short note for the team..."></textarea></div><button class="primary-button submit-report" type="submit">Submit report ${icon("arrow")}</button></form></section>`;
}
function render() { document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.route === state.route)); const notificationDot = document.querySelector(".notification-dot"); if (notificationDot) notificationDot.hidden = !state.notifications.length; content.innerHTML = state.route === "home" ? homePage() : state.route === "analytics" ? analyticsPage() : state.route === "settings" ? settingsPage() : reportPage(); bindPageEvents(); }

function openDetails(camera) {
  const severity = severityFor(camera.status);
  detailContent.innerHTML = `<div class="detail-header"><p class="eyebrow">CAMERA DETAIL / ${camera.id}</p><h2 id="detail-title">${camera.name}</h2><div class="detail-status" style="--severity:var(--${severity})"><i></i>${titleForStatus(camera.status)} // ${camera.status === "red" ? "Immediate attention" : camera.status === "yellow" ? "Monitor activity" : "No action required"}</div></div><div class="detail-feed-wrap severity-${severity}" style="margin-top:19px">${cameraPreview(camera, true)}</div><div class="detail-facts"><div class="detail-fact"><label>Detection</label><strong>${camera.detectionType}</strong></div><div class="detail-fact"><label>Timestamp</label><strong>${camera.timestamp}</strong></div><div class="detail-fact"><label>Location / source</label><strong>${camera.location || camera.videoSource}</strong></div><div class="detail-fact"><label>Density</label><strong>${camera.density} / ${camera.capacity || 50} people</strong></div></div><form class="density-form" id="density-form"><label for="density-value">Core density override <span>testing control</span></label><div><input id="density-value" type="number" min="0" value="${camera.density}" required /><button class="secondary-button" type="submit">Sync density</button></div></form><p class="detail-description">${camera.description}</p><div class="detail-actions"><button class="secondary-button" data-action="close-detail">Collapse view</button><button class="primary-button" data-action="open-history">View history ${icon("arrow")}</button></div>`;
  backdrop.hidden = false; requestAnimationFrame(() => { backdrop.classList.add("open"); detailModal.classList.add("open"); detailModal.setAttribute("aria-hidden", "false"); });
  detailContent.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", () => { if (button.dataset.action === "close-detail") closeDetails(); else { closeDetails(); state.route = "analytics"; render(); } }));
  document.getElementById("density-form").addEventListener("submit", async (event) => { event.preventDefault(); const density = Number(document.getElementById("density-value").value); try { const updated = await CoreApi.updateDensity(camera.id, density); mergeZones([updated]); state.history.unshift({ cameraId: updated.id, cameraName: updated.name, severity: updated.status, type: "Crowd density", time: `Today, ${nowLabel()}`, description: `Core density synchronized at ${updated.density} people.` }); DetectionStore.save(); render(); openDetails(state.cameras.find((item) => item.id === updated.id)); showToast("Core density synchronized"); } catch { showToast("Could not update Core density"); } });
}
function closeDetails() { detailModal.classList.remove("open"); detailModal.setAttribute("aria-hidden", "true"); setTimeout(() => { if (!detailModal.classList.contains("open") && !notificationDrawer.classList.contains("open")) backdrop.hidden = true; }, 400); }
function showNotifications() { notificationDrawer.innerHTML = `<div class="drawer-grabber"></div><div class="drawer-head"><div><p class="eyebrow">LIVE EVENT STREAM</p><h2 id="notifications-title">Notifications</h2></div><button class="icon-button" id="close-notifications" aria-label="Close notifications">${icon("close")}</button></div><div id="notification-list">${state.notifications.length ? state.notifications.map((event) => `<div class="drawer-event"><span class="event-icon ${event.type === "yellow" ? "yellow" : event.type === "green" ? "green" : event.type === "route" ? "route" : ""}">${icon(event.type === "red" ? "alert" : "arrow")}</span><span class="event-copy"><strong>${event.title}</strong><span>${event.subtitle}</span></span><time>${event.time}</time></div>`).join("") : '<div class="empty-state">No notifications yet.</div>'}</div>`; notificationDrawer.classList.add("open"); notificationDrawer.setAttribute("aria-hidden", "false"); backdrop.hidden = false; requestAnimationFrame(() => backdrop.classList.add("open")); document.getElementById("close-notifications").addEventListener("click", closeNotifications); }
function closeNotifications() { notificationDrawer.classList.remove("open"); notificationDrawer.setAttribute("aria-hidden", "true"); setTimeout(() => { if (!notificationDrawer.classList.contains("open") && !detailModal.classList.contains("open")) backdrop.hidden = true; }, 400); }
function showToast(message) { toast.textContent = message; toast.classList.add("show"); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove("show"), 2800); }

function bindPageEvents() {
  document.querySelectorAll(".camera-card").forEach((card) => { let timer; let longPressed = false; const open = () => { const camera = state.cameras.find((item) => item.id === card.dataset.cameraId); if (camera) openDetails(camera); }; card.addEventListener("pointerdown", () => { longPressed = false; timer = setTimeout(() => { longPressed = true; open(); }, 480); }); ["pointerup", "pointerleave", "pointercancel"].forEach((event) => card.addEventListener(event, () => clearTimeout(timer))); card.addEventListener("click", () => { if (!longPressed) open(); }); card.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } }); });
  document.querySelectorAll("[data-event-camera]").forEach((item) => item.addEventListener("click", () => { const camera = state.cameras.find((candidate) => candidate.id === item.dataset.eventCamera); if (camera) openDetails(camera); }));
  document.querySelectorAll("[data-zone-settings-form]").forEach((form) => form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button[type=submit]");
    const formData = new FormData(form);
    const settings = Object.fromEntries(["capacity", "yellow_threshold", "red_threshold"].map((key) => [key, Number(formData.get(key))]));
    if (settings.yellow_threshold >= settings.red_threshold) { showToast("Yellow threshold must be lower than red"); return; }
    if (settings.red_threshold > settings.capacity) { showToast("Red threshold cannot exceed capacity"); return; }
    if (button) { button.disabled = true; button.textContent = "Saving…"; }
    try {
      const updated = await CoreApi.updateZoneSettings(form.dataset.zoneId, settings);
      mergeZones([updated]);
      await refreshCore();
      showToast(`${updated.id} limits saved`);
    } catch (error) {
      showToast(`Could not save limits: ${error.message}`);
      if (button) { button.disabled = false; button.textContent = `Save ${form.dataset.zoneId} limits`; }
    }
  }));
  document.querySelectorAll("[data-zone-settings-form] input").forEach((input) => input.addEventListener("input", () => {
    const form = input.form;
    const yellow = Number(form.elements.yellow_threshold.value) || 0;
    const red = Number(form.elements.red_threshold.value) || 0;
    const help = form.querySelector(".threshold-help");
    if (help) help.textContent = `Safe below ${yellow} · Yellow ${yellow}–${Math.max(yellow, red - 1)} · Red ${red}+`;
  }));
  const upload = document.getElementById("video-input"); if (upload) upload.addEventListener("change", async (event) => { const file = event.target.files[0]; if (!file) return; const zoneId = document.getElementById("upload-zone-input")?.value || "Z1"; upload.disabled = true; showToast(`Uploading ${file.name}…`); try { await CoreApi.uploadVideo(file, zoneId); await refreshCore(); showToast(`${zoneId} upload accepted; YOLO processing started`); } catch (error) { showToast(`Upload failed: ${error.message}`); } finally { upload.disabled = false; upload.value = ""; } });
  const accept = document.querySelector('[data-action="accept-route"]'); if (accept) accept.addEventListener("click", () => { state.selectedRoute = state.recommendation.to_zone; showToast(`Route ${state.selectedRoute} is now active`); render(); });
  const priorityToggle = document.querySelector('[data-action="toggle-priority"]'); if (priorityToggle) priorityToggle.addEventListener("click", async () => { state.priorityNotificationsEnabled = !state.priorityNotificationsEnabled; localStorage.setItem(PRIORITY_KEY, String(state.priorityNotificationsEnabled)); if (state.priorityNotificationsEnabled && "Notification" in window && Notification.permission === "default") await Notification.requestPermission(); render(); showToast(`Priority alerts ${state.priorityNotificationsEnabled ? "enabled" : "disabled"}`); });
  const refreshRow = document.querySelector('[data-action="open-refresh"]'); if (refreshRow) refreshRow.addEventListener("click", () => { state.refreshSheetOpen = true; render(); });
  document.querySelectorAll('[data-action="close-refresh"]').forEach((closeRefresh) => closeRefresh.addEventListener("click", () => closeRefreshPicker()));
  document.querySelectorAll("[data-refresh-ms]").forEach((option) => option.addEventListener("click", () => { state.refreshIntervalMs = Number(option.dataset.refreshMs); localStorage.setItem(REFRESH_KEY, String(state.refreshIntervalMs)); startCoreRefreshTimer(); const label = refreshLabel(); closeRefreshPicker(() => showToast(`Core refresh set to ${label}`)); }));
  const form = document.getElementById("report-form"); if (form) form.addEventListener("submit", (event) => { event.preventDefault(); state.reportSent = true; render(); setTimeout(() => { state.reportSent = false; state.route = "home"; render(); }, 2600); });
  mountDashboardCustomizer();
}

document.querySelectorAll("[data-icon]").forEach((element) => { element.innerHTML = icon(element.dataset.icon); });
document.querySelectorAll(".nav-item").forEach((item) => item.addEventListener("click", () => { state.route = item.dataset.route; state.reportSent = false; state.refreshSheetOpen = false; render(); }));
document.getElementById("notifications-button").addEventListener("click", showNotifications);
document.getElementById("close-detail").addEventListener("click", closeDetails);
document.getElementById("menu-button").addEventListener("click", () => showToast(`Core endpoint: ${API_BASE}`));
appearanceButton.addEventListener("click", (event) => { event.stopPropagation(); state.appearanceOpen = !state.appearanceOpen; syncAppearanceControls(); });
appearancePopover.addEventListener("click", (event) => {
  const control = event.target.closest("[data-theme-option], [data-accent-option], [data-density-option]");
  if (!control) return;
  if (control.dataset.themeOption) setAppearancePreference("theme", control.dataset.themeOption);
  if (control.dataset.accentOption) setAppearancePreference("accent", control.dataset.accentOption);
  if (control.dataset.densityOption) setAppearancePreference("density", control.dataset.densityOption);
});
document.addEventListener("click", (event) => { if (state.appearanceOpen && !appearancePopover.contains(event.target) && !appearanceButton.contains(event.target)) { state.appearanceOpen = false; syncAppearanceControls(); } });
backdrop.addEventListener("click", () => { closeDetails(); closeNotifications(); });
window.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeDetails(); closeNotifications(); state.appearanceOpen = false; syncAppearanceControls(); } });

DetectionStore.load();
applyPreferences();
render();
refreshCore();
startCoreRefreshTimer();
