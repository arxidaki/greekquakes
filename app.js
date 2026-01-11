const state = {
  stations: [],
  status: new Map(),
  selected: null,
  verifying: false,
  seisplot: null,
};

const elements = {
  baseUrl: document.getElementById("baseUrl"),
  network: document.getElementById("network"),
  corsProxy: document.getElementById("corsProxy"),
  loadStations: document.getElementById("loadStations"),
  verifyStations: document.getElementById("verifyStations"),
  search: document.getElementById("search"),
  statusFilter: document.getElementById("statusFilter"),
  stations: document.getElementById("stations"),
  stationStatus: document.getElementById("stationStatus"),
  stationMeta: document.getElementById("stationMeta"),
  waveform: document.getElementById("waveform"),
  waveformNote: document.getElementById("waveformNote"),
  copyLink: document.getElementById("copyLink"),
};

const channelPreference = ["HHZ", "BHZ", "EHZ", "HNZ", "SHZ", "LHZ"];
const verifyWindowMinutes = 8;
const waveformWindowMinutes = 20;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildUrl(base, path, params) {
  const cleanBase = base.replace(/\/+$/, "");
  const url = new URL(`${cleanBase}${path}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === "") return;
    url.searchParams.set(key, value);
  });
  return url.toString();
}

function withProxy(url) {
  const proxy = elements.corsProxy.value.trim();
  if (!proxy) return url;
  if (proxy.includes("{url}")) {
    return proxy.replace("{url}", encodeURIComponent(url));
  }
  return proxy + encodeURIComponent(url);
}

function parseStations(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const parts = line.split("|");
      return {
        net: parts[0],
        sta: parts[1],
        lat: parts[2],
        lon: parts[3],
        elev: parts[4],
        name: parts[5] || "",
      };
    })
    .filter((station) => station.net && station.sta);
}

function parseChannels(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const parts = line.split("|");
      return {
        net: parts[0],
        sta: parts[1],
        loc: parts[2] || "--",
        cha: parts[3],
        sampleRate: Number(parts[10]) || null,
      };
    })
    .filter((channel) => channel.cha);
}

function formatStationLabel(station) {
  const name = station.name ? ` - ${station.name}` : "";
  return `${station.net}.${station.sta}${name}`;
}

function setStatus(message, tone = "") {
  elements.stationStatus.textContent = message;
  elements.stationStatus.className = `status ${tone}`.trim();
}

function updateCounts() {
  const options = Array.from(elements.statusFilter.options);
  const counts = {
    working: 0,
    down: 0,
    unknown: 0,
  };
  state.stations.forEach((station) => {
    const key = `${station.net}.${station.sta}`;
    const status = state.status.get(key) || "unknown";
    if (counts[status] === undefined) counts[status] = 0;
    counts[status] += 1;
  });
  counts.all = state.stations.length;
  const setLabel = (value, label) => {
    const opt = options.find((o) => o.value === value);
    if (opt) opt.textContent = label;
  };
  setLabel("all", `All (${counts.all})`);
  setLabel("working", `Working (${counts.working})`);
  setLabel("unknown", `Unknown (${counts.unknown})`);
  setLabel("down", `Down (${counts.down})`);
}

function renderStationMeta(station, channels = [], picked = null) {
  const coords = [station.lat, station.lon].filter(Boolean).join(", ");
  const elev = station.elev ? `${station.elev} m` : null;
  const channelSummaries = channels.map((c) => `${c.loc || "--"} ${c.cha}`).slice(0, 8);
  const pickedLabel = picked ? `${picked.loc || "--"} ${picked.cha}` : null;

  elements.stationMeta.innerHTML = `
    <div><strong>${station.net}.${station.sta}</strong></div>
    <div class="muted">${station.name || "Unnamed station"}</div>
    <div class="muted">${coords || "No coordinates"}</div>
    ${elev ? `<div class="muted">Elevation ${elev}</div>` : ""}
    ${pickedLabel ? `<div class="muted">Preferred: ${pickedLabel}</div>` : ""}
    ${
      channelSummaries.length
        ? `<div class="muted small">Channels: ${channelSummaries.join(", ")}${
            channels.length > channelSummaries.length ? ", …" : ""
          }</div>`
        : ""
    }
  `;
}

function toIsoNoMs(date) {
  return date.toISOString().replace(/\.\d+Z$/, "Z");
}

async function fetchStations() {
  const baseUrl = elements.baseUrl.value.trim();
  const nets = elements.network.value.trim();

  elements.stations.innerHTML = "<p class=\"muted\">Loading stations...</p>";
  state.status.clear();
  state.selected = null;

  const url = buildUrl(baseUrl, "/fdsnws/station/1/query", {
    format: "text",
    level: "station",
    net: nets,
  });

  try {
    const response = await fetch(withProxy(url));
    if (!response.ok) throw new Error(`Station query failed (${response.status})`);
    const text = await response.text();
    state.stations = parseStations(text);

    if (!state.stations.length) {
      elements.stations.innerHTML = "<p class=\"muted\">No stations found for that network.</p>";
      return;
    }
    renderStations();
  } catch (error) {
    elements.stations.innerHTML = `<p class=\"muted\">${error.message}</p>`;
  }
}

function renderStations() {
  updateCounts();
  const query = elements.search.value.trim().toLowerCase();
  const filter = elements.statusFilter.value;
  const list = state.stations.filter((station) => {
    const label = formatStationLabel(station).toLowerCase();
    const matches = label.includes(query);
    if (!matches) return false;
    if (filter === "all") return true;
    const status = state.status.get(`${station.net}.${station.sta}`) || "unknown";
    return status === filter;
  });

  elements.stations.innerHTML = "";
  list.forEach((station) => {
    const key = `${station.net}.${station.sta}`;
    const status = state.status.get(key) || "unknown";
    const item = document.createElement("button");
    item.className = `station-item ${state.selected === key ? "active" : ""}`;
    item.type = "button";
    item.innerHTML = `
      <div class="station-title">
        <span>${station.net}.${station.sta}</span>
        <span class="badge ${status}">${status}</span>
      </div>
      <div class="muted">${station.name || "Unnamed station"}</div>
      <div class="muted">${station.lat}, ${station.lon}</div>
    `;
    item.addEventListener("click", () => selectStation(station));
    elements.stations.appendChild(item);
  });
}

async function verifyStations() {
  if (state.verifying || !state.stations.length) return;
  state.verifying = true;
  elements.verifyStations.textContent = "Verifying...";

  const queue = [...state.stations];
  const workers = new Array(4).fill(null).map(() => runVerifyWorker(queue));
  await Promise.all(workers);

  state.verifying = false;
  elements.verifyStations.textContent = "Verify live";
  renderStations();
}

async function runVerifyWorker(queue) {
  while (queue.length) {
    const station = queue.shift();
    if (!station) return;
    const key = `${station.net}.${station.sta}`;
    try {
      const ok = await checkStation(station);
      state.status.set(key, ok ? "working" : "down");
    } catch (error) {
      state.status.set(key, "down");
    }
    renderStations();
    await sleep(120);
  }
}

async function checkStation(station) {
  const baseUrl = elements.baseUrl.value.trim();
  const end = new Date();
  const start = new Date(end.getTime() - verifyWindowMinutes * 60 * 1000);

  const url = buildUrl(baseUrl, "/fdsnws/dataselect/1/query", {
    net: station.net,
    sta: station.sta,
    loc: "*",
    cha: "??Z",
    start: toIsoNoMs(start),
    end: toIsoNoMs(end),
  });

  const response = await fetch(withProxy(url));
  if (!response.ok) return false;
  const buffer = await response.arrayBuffer();
  return buffer.byteLength > 0;
}

async function selectStation(station) {
  const key = `${station.net}.${station.sta}`;
  state.selected = key;
  renderStations();
  setStatus(`Loading waveform for ${station.net}.${station.sta}...`);

  try {
    const { channel, channels } = await pickChannel(station);
    renderStationMeta(station, channels, channel);
    await loadWaveform(station, channel);
    setStatus("Waveform loaded", "working");
    elements.waveformNote.textContent = `Last ${waveformWindowMinutes} minutes, vertical component.`;
  } catch (error) {
    setStatus("Waveform unavailable", "down");
    elements.waveformNote.textContent = error.message;
  }
}

async function pickChannel(station) {
  const baseUrl = elements.baseUrl.value.trim();
  const url = buildUrl(baseUrl, "/fdsnws/station/1/query", {
    format: "text",
    level: "channel",
    net: station.net,
    sta: station.sta,
  });

  const response = await fetch(withProxy(url));
  if (!response.ok) throw new Error("Unable to fetch channels.");
  const text = await response.text();
  const channels = parseChannels(text);

  for (const pref of channelPreference) {
    const found = channels.find((channel) => channel.cha === pref);
    if (found) return { channel: found, channels };
  }

  if (channels.length) return { channel: channels[0], channels };
  throw new Error("No channels found for this station.");
}

async function ensureSeisplot() {
  if (state.seisplot && state.seisplot.miniseed) return state.seisplot;
  const globalSeis = window.seisplot;
  if (globalSeis && globalSeis.miniseed) {
    state.seisplot = globalSeis;
    return globalSeis;
  }
  throw new Error("SeisPlotJS not loaded; ensure seisplotjs.mjs is served and imported before app.js");
}

async function loadWaveform(station, channel) {
  elements.waveformNote.textContent = "";
  const baseUrl = elements.baseUrl.value.trim();
  const end = new Date();
  const start = new Date(end.getTime() - waveformWindowMinutes * 60 * 1000);

  const url = buildUrl(baseUrl, "/fdsnws/dataselect/1/query", {
    net: station.net,
    sta: station.sta,
    loc: channel.loc || "*",
    cha: channel.cha,
    start: toIsoNoMs(start),
    end: toIsoNoMs(end),
  });

  const response = await fetch(withProxy(url));
  if (!response.ok) throw new Error("Failed to download waveform data.");
  const buffer = await response.arrayBuffer();

  const seisplot = await ensureSeisplot();
  const records = seisplot.miniseed.parseDataRecords(buffer);
  if (!records || !records.length) {
    throw new Error("No waveform samples returned for this station.");
  }

  // Prefer merging by channel to handle multi-record streams.
  const perChannel = seisplot.miniseed.seismogramPerChannel(records);
  const seismogram =
    (perChannel && perChannel.length && perChannel[0]) ||
    (typeof records[0].seismogram === "function"
      ? records[0].seismogram()
      : typeof seisplot.miniseed.toSeismogram === "function"
      ? seisplot.miniseed.toSeismogram(records)
      : null);

  const samples = seismogram
    ? typeof seismogram.y === "function"
      ? seismogram.y()
      : seismogram.y
    : null;

  if (!samples || !samples.length) {
    throw new Error("Unable to decode waveform samples.");
  }

  drawWaveform(elements.waveform, samples);
}

function drawWaveform(canvas, samples) {
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);

  const center = height / 2;
  const maxAbs = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0) || 1;
  const step = Math.max(1, Math.floor(samples.length / width));

  ctx.strokeStyle = "#f2a74c";
  ctx.lineWidth = 1.4;
  ctx.beginPath();

  for (let x = 0; x < width; x += 1) {
    const start = x * step;
    const end = Math.min(samples.length, start + step);
    let min = Infinity;
    let max = -Infinity;
    for (let i = start; i < end; i += 1) {
      min = Math.min(min, samples[i]);
      max = Math.max(max, samples[i]);
    }
    const yMin = center - (min / maxAbs) * (height * 0.42);
    const yMax = center - (max / maxAbs) * (height * 0.42);
    ctx.moveTo(x, yMin);
    ctx.lineTo(x, yMax);
  }

  ctx.stroke();

  ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
  ctx.font = "12px Space Grotesk, sans-serif";
  ctx.fillText("Latest waveform (vertical component)", 16, 24);
}

function copyShareLink() {
  const params = new URLSearchParams({
    base: elements.baseUrl.value.trim(),
    net: elements.network.value.trim(),
  });
  const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
  navigator.clipboard.writeText(url).then(() => {
    elements.copyLink.textContent = "Link copied";
    setTimeout(() => {
      elements.copyLink.textContent = "Copy share link";
    }, 1500);
  });
}

function hydrateFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const base = params.get("base");
  const net = params.get("net");
  if (base) elements.baseUrl.value = base;
  if (net) elements.network.value = net;
}

hydrateFromQuery();

window.addEventListener("resize", () => {
  const canvas = elements.waveform;
  canvas.width = canvas.clientWidth * window.devicePixelRatio;
  canvas.height = 320 * window.devicePixelRatio;
  if (state.selected) {
    elements.waveformNote.textContent = "Resize complete. Reload waveform for crisp detail.";
  }
});

window.dispatchEvent(new Event("resize"));

elements.loadStations.addEventListener("click", fetchStations);
elements.verifyStations.addEventListener("click", verifyStations);
elements.search.addEventListener("input", renderStations);
elements.statusFilter.addEventListener("change", renderStations);
elements.copyLink.addEventListener("click", copyShareLink);
