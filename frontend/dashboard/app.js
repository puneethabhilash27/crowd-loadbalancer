/*
 * Crowd Load Balancer — CCTV Command Center
 * Connects to the FastAPI backend and displays live crowd intelligence.
 */

const API_BASE = "http://127.0.0.1:8000";
const POLL_INTERVAL = 2000;

const ZONE_CONNECTIONS = {
  Z1: ["Z2", "Z3"],
  Z2: ["Z1", "Z4"],
  Z3: ["Z1"],
  Z4: ["Z2"],
};

const ZONE_POSITIONS = {
  Z1: { x: 60, y: 110 },
  Z2: { x: 340, y: 110 },
  Z3: { x: 200, y: 30 },
  Z4: { x: 200, y: 190 },
};

const ZONE_NAMES = {
  Z1: "Zone 1",
  Z2: "Zone 2",
  Z3: "Zone 3",
  Z4: "Zone 4",
};

const state = {
  zones: [],
  cameras: [],
  selectedCamera: null,
  recommendation: null,
  alerts: [],
  system: { api: "offline", cv: "standby", telegram: "not_configured", video: "standby" },
  apiOnline: false,
  startTime: Date.now(),
};

const camList = [
  { id: "CAM-01", name: "Main Gate", zoneId: "Z1" },
  { id: "CAM-02", name: "North Corridor", zoneId: "Z2" },
  { id: "CAM-03", name: "Food Court", zoneId: "Z3" },
  { id: "CAM-04", name: "Exit", zoneId: "Z4" },
];

state.cameras = camList;
state.selectedCamera = camList[0];

// ─── API ────────────────────────────────────────────────────
const Api = {
  async health() {
    const r = await fetch(`${API_BASE}/health`);
    if (!r.ok) throw new Error(`health ${r.status}`);
    return r.json();
  },
  async zones() {
    const r = await fetch(`${API_BASE}/zones`);
    if (!r.ok) throw new Error(`zones ${r.status}`);
    return r.json();
  },
  async recommendation(zoneId) {
    const r = await fetch(`${API_BASE}/recommendations/${zoneId}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`rec ${r.status}`);
    return r.json();
  },
  async systemStatus() {
    const r = await fetch(`${API_BASE}/system/status`);
    if (!r.ok) return null;
    return r.json();
  },
  async cameras() {
    const r = await fetch(`${API_BASE}/cameras`);
    if (!r.ok) return null;
    return r.json();
  },
};

// ─── UTILS ──────────────────────────────────────────────────
function statusColor(s) {
  if (s === "red") return "var(--red)";
  if (s === "yellow") return "var(--amber)";
  return "var(--green)";
}

function statusLabel(s) {
  if (s === "red") return "CRITICAL";
  if (s === "yellow") return "ELEVATED";
  return "SAFE";
}

function pct(density, cap) {
  return Math.min(100, Math.round((density / (cap || 100)) * 100));
}

function ts() {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

function uptime() {
  const diff = Math.floor((Date.now() - state.startTime) / 1000);
  const h = String(Math.floor(diff / 3600)).padStart(2, "0");
  const m = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
  const s = String(diff % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

// ─── RENDER: TOPBAR ─────────────────────────────────────────
function renderClock() {
  document.getElementById("clock").textContent = ts();
}

function renderSystemIndicators(sys) {
  const map = {
    api: { el: "sys-api", label: "CORE API", online: "ONLINE", offline: "OFFLINE" },
    cv: { el: "sys-cv", label: "CV ENGINE", online: "ONLINE", offline: "STANDBY" },
    telegram: { el: "sys-tg", label: "TELEGRAM", online: "CONNECTED", offline: "NOT CONFIGURED" },
    video: { el: "sys-video", label: "VIDEO", online: "ACTIVE", offline: "STANDBY" },
  };

  for (const [key, cfg] of Object.entries(map)) {
    const el = document.getElementById(cfg.el);
    if (!el) continue;
    const val = sys[key] || "offline";
    const isOn = val === "online" || val === "active" || val === "connected";
    el.className = `sys-indicator ${isOn ? "online" : "offline"}`;
    el.querySelector(".sys-value").textContent = isOn ? cfg.online : cfg.offline;
  }
}

// ─── RENDER: CCTV VIDEO ─────────────────────────────────────
function renderVideoPanel() {
  const cam = state.selectedCamera;
  if (!cam) return;

  document.getElementById("cam-id").textContent = cam.id;
  document.getElementById("cam-zone").textContent = `ZONE-${cam.zoneId.slice(1)}`;

  const feed = document.getElementById("video-feed");
  const noSignal = document.getElementById("no-signal");
  const streamUrl = `${API_BASE}/video/stream/${cam.id}`;

  let img = feed.querySelector("img");
  if (!img) {
    img = document.createElement("img");
    img.className = "video-img";
    img.alt = `CCTV ${cam.id}`;
    img.onload = () => {
      noSignal.style.display = "none";
      state.system.video = "active";
    };
    img.onerror = () => {
      noSignal.style.display = "flex";
      state.system.video = "standby";
    };
    feed.insertBefore(img, feed.firstChild);
    img.src = streamUrl;
  } else if (img.dataset.cam !== cam.id) {
    img.dataset.cam = cam.id;
    img.src = streamUrl;
  }

  // Render camera selector
  const sel = document.getElementById("cam-selector");
  sel.innerHTML = camList.map((c) => {
    const active = c.id === cam.id ? " active" : "";
    const zone = state.zones.find((z) => z.id === c.zoneId);
    const color = zone ? statusColor(zone.status) : "var(--muted)";
    return `<button class="cam-btn${active}" data-cam="${c.id}" style="--cam-color:${color}">
      <span class="cam-btn-id">${c.id}</span>
      <span class="cam-btn-name">${c.name}</span>
    </button>`;
  }).join("");

  sel.querySelectorAll(".cam-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const camId = btn.dataset.cam;
      state.selectedCamera = camList.find((c) => c.id === camId);
      const feedImg = document.querySelector("#video-feed img");
      if (feedImg) feedImg.src = "";
      renderVideoPanel();
    });
  });
}

// ─── RENDER: INTEL STATS ────────────────────────────────────
function renderIntelStats() {
  const cam = state.selectedCamera;
  const zone = state.zones.find((z) => z.id === cam?.zoneId);

  if (zone) {
    document.getElementById("stat-people").textContent = zone.density;
    const statusEl = document.getElementById("stat-status");
    statusEl.textContent = statusLabel(zone.status);
    statusEl.style.color = statusColor(zone.status);
    document.getElementById("stat-density").textContent = pct(zone.density, zone.capacity) + "%";
    document.getElementById("stat-capacity").textContent = zone.capacity;
  }
}

// ─── RENDER: METRICS ────────────────────────────────────────
function renderMetrics() {
  const total = state.zones.reduce((s, z) => s + z.density, 0);
  const critical = state.zones.filter((z) => z.status === "red").length;

  document.getElementById("metric-total").textContent = total;
  document.getElementById("metric-zones").textContent = state.zones.length;
  document.getElementById("metric-critical").textContent = critical;
  document.getElementById("metric-uptime").textContent = uptime();

  const critEl = document.getElementById("metric-critical");
  critEl.style.color = critical > 0 ? "var(--red)" : "var(--green)";
}

// ─── RENDER: ZONE BAR ───────────────────────────────────────
function renderZoneBar() {
  const bar = document.getElementById("zone-bar");
  bar.innerHTML = state.zones.map((z) => {
    const color = statusColor(z.status);
    const p = pct(z.density, z.capacity);
    return `<div class="zone-card" data-zone="${z.id}" style="--zone-color:${color}">
      <div class="zone-card-top">
        <span class="zone-id">${z.id}</span>
        <span class="zone-status">${statusLabel(z.status)}</span>
      </div>
      <div class="zone-density">${z.density}</div>
      <div class="zone-bar-track">
        <div class="zone-bar-fill" style="width:${p}%"></div>
      </div>
      <div class="zone-name">${z.name}</div>
    </div>`;
  }).join("");
}

// ─── RENDER: NETWORK MAP ────────────────────────────────────
function renderNetwork() {
  const svg = document.getElementById("network-svg");
  const nodes = document.getElementById("network-nodes");

  // Draw connections
  let lines = "";
  const drawn = new Set();
  for (const [from, tos] of Object.entries(ZONE_CONNECTIONS)) {
    for (const to of tos) {
      const key = [from, to].sort().join("-");
      if (drawn.has(key)) continue;
      drawn.add(key);
      const a = ZONE_POSITIONS[from];
      const b = ZONE_POSITIONS[to];
      if (a && b) {
        lines += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="net-line" />`;
      }
    }
  }
  svg.innerHTML = lines;

  // Render zone nodes
  nodes.innerHTML = state.zones.map((z) => {
    const pos = ZONE_POSITIONS[z.id];
    if (!pos) return "";
    const color = statusColor(z.status);
    const p = pct(z.density, z.capacity);
    const isRec = state.recommendation?.recommendation?.to_zone === z.id;
    const isFrom = state.recommendation?.from_zone === z.id;
    const recClass = isRec ? " rec-dest" : "";
    const fromClass = isFrom ? " rec-from" : "";

    return `<div class="net-node${recClass}${fromClass}" style="left:${pos.x}px;top:${pos.y}px;--node-color:${color}">
      <div class="net-node-ring"></div>
      <div class="net-node-inner">
        <span class="net-node-id">${z.id}</span>
        <span class="net-node-count">${z.density}</span>
      </div>
      <span class="net-node-status">${statusLabel(z.status)}</span>
    </div>`;
  }).join("");
}

// ─── RENDER: RECOMMENDATION ─────────────────────────────────
function renderRecommendation() {
  const el = document.getElementById("rec-content");
  const panel = document.getElementById("rec-panel");

  if (!state.recommendation || !state.recommendation.recommendation) {
    panel.className = "panel rec-panel";
    el.innerHTML = `<div class="rec-idle">All zones operating within safe parameters.</div>`;
    return;
  }

  panel.className = "panel rec-panel rec-active";
  const rec = state.recommendation;
  const r = rec.recommendation;
  const fromZone = state.zones.find((z) => z.id === rec.from_zone);
  const toZone = state.zones.find((z) => z.id === r.to_zone);

  el.innerHTML = `
    <div class="rec-flow">
      <div class="rec-endpoint rec-from-end">
        <span class="rec-ep-label">FROM</span>
        <span class="rec-ep-zone">${rec.from_zone}</span>
        <span class="rec-ep-density">${rec.from_density} people</span>
        <span class="rec-ep-status rec-status-red">CRITICAL</span>
      </div>
      <div class="rec-arrow">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14m-6-6l6 6-6 6"/></svg>
        <span class="rec-arrow-label">REDIRECT</span>
      </div>
      <div class="rec-endpoint rec-to-end">
        <span class="rec-ep-label">RECOMMENDED</span>
        <span class="rec-ep-zone">${r.to_zone}</span>
        <span class="rec-ep-density">${r.to_density} people</span>
        <span class="rec-ep-status rec-status-${r.to_status}">${statusLabel(r.to_status)}</span>
      </div>
    </div>
    <div class="rec-reason">Lowest-density connected safe zone</div>
  `;
}

// ─── RENDER: ALERT LOG ──────────────────────────────────────
function renderAlertLog() {
  const log = document.getElementById("alert-log");
  const count = document.getElementById("alert-count");

  if (state.alerts.length === 0) {
    log.innerHTML = `<div class="alert-empty">No alerts recorded.</div>`;
    count.textContent = "0";
    return;
  }

  count.textContent = state.alerts.length;
  log.innerHTML = state.alerts.slice(0, 20).map((a) => {
    const cls = a.type === "critical" ? "alert-critical" : a.type === "recovery" ? "alert-recovery" : "alert-info";
    return `<div class="alert-entry ${cls}">
      <span class="alert-time">${a.time}</span>
      <span class="alert-zone">${a.zone}</span>
      <span class="alert-type">${a.type.toUpperCase()}</span>
      <span class="alert-msg">${a.message}</span>
    </div>`;
  }).join("");
}

// ─── ALERT MANAGEMENT ───────────────────────────────────────
function addAlert(zone, type, message) {
  state.alerts.unshift({ time: ts(), zone, type, message });
  if (state.alerts.length > 50) state.alerts.length = 50;
  renderAlertLog();
}

// ─── DATA REFRESH ───────────────────────────────────────────
async function refresh() {
  try {
    await Api.health();
    state.apiOnline = true;
  } catch {
    state.apiOnline = false;
    state.system.api = "offline";
    renderSystemIndicators(state.system);
    return;
  }

  try {
    const zones = await Api.zones();
    const prevMap = {};
    state.zones.forEach((z) => { prevMap[z.id] = z.status; });

    state.zones = zones;
    state.system.api = "online";

    // Detect transitions for alerts
    zones.forEach((z) => {
      const prev = prevMap[z.id];
      if (!prev) return;

      if (z.status === "red" && prev !== "red") {
        addAlert(z.id, "critical", `${z.name} density exceeded safe threshold (${z.density} people).`);
      } else if (z.status === "red" && prev === "red") {
        // Already alerted, skip
      } else if (prev === "red" && z.status !== "red") {
        addAlert(z.id, "recovery", `${z.name} returned to ${statusLabel(z.status)} (${z.density} people).`);
      } else if (z.status === "yellow" && prev === "green") {
        addAlert(z.id, "warning", `${z.name} density elevated (${z.density} people).`);
      }
    });
  } catch {
    state.system.api = "offline";
  }

  // Fetch recommendation for critical zones
  const critical = state.zones.find((z) => z.status === "red");
  if (critical) {
    try {
      const rec = await Api.recommendation(critical.id);
      if (rec && rec.recommendation) {
        const prevRec = state.recommendation;
        state.recommendation = rec;

        // Log recommendation action if new
        if (!prevRec || prevRec.from_zone !== rec.from_zone || prevRec.recommendation?.to_zone !== rec.recommendation?.to_zone) {
          addAlert(critical.id, "action", `Recommended redirect to ${rec.recommendation.to_zone}.`);
        }
      } else {
        state.recommendation = rec;
      }
    } catch {
      state.recommendation = null;
    }
  } else {
    state.recommendation = null;
  }

  // System status
  try {
    const sys = await Api.systemStatus();
    if (sys) {
      state.system.api = sys.api || "online";
      state.system.cv = sys.cv_engine || "standby";
      state.system.telegram = sys.telegram || "not_configured";
      state.system.video = sys.video_stream || "standby";
    }
  } catch {
    // Ignore
  }

  renderAll();
}

// ─── RENDER ALL ─────────────────────────────────────────────
function renderAll() {
  renderSystemIndicators(state.system);
  renderVideoPanel();
  renderIntelStats();
  renderMetrics();
  renderZoneBar();
  renderNetwork();
  renderRecommendation();
  renderAlertLog();
}

// ─── INIT ───────────────────────────────────────────────────
function init() {
  renderClock();
  setInterval(renderClock, 1000);
  setInterval(() => {
    document.getElementById("cam-time").textContent = ts();
  }, 1000);

  refresh();
  setInterval(refresh, POLL_INTERVAL);
}

init();
