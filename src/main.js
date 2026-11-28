"use strict";

// Struktur lama dipertahankan: file GeoJSON dalam data/; XYZ dalam 13/ .. 20/ sejajar index.html.
const PATH_ATAP = "./data/atap_bangunan.geojson";
const PATH_DUSUN = "./data/Batas_Dusun_Hargowilis.geojson";
const PATH_KALURAHAN = "./data/Batas_Kalurahan_Hargowilis.geojson";
const PATH_XYZ = "./data/tiles/{z}/{x}/{y}.png"; // folder 13..20 langsung sejajar dengan index.html
// Nama wilayah mengikuti GeoJSON terbaru (13 dusun + Waduk Sermo + Suaka Margasatwa).
// Warna khusus Suaka Margasatwa: hijau. Waduk Sermo: biru.
const ZONE_COLORS = Object.freeze({
  "Waduk Sermo": "#2563eb",
  "Suaka Margasatwa": "#15803d",
  Bibis: "#d97706",
  Klepu: "#a855f7",
  "Tegiri II": "#e11d48",
  "Sremo Tengah": "#0891b2",
  "Tegiri I": "#db2777",
  Tegalrejo: "#ea580c",
  Soka: "#65a30d",
  "Sremo Lor": "#7c3aed",
  Kalibiru: "#06b6d4",
  Sidowayah: "#f59e0b",
  "Clapar II": "#6366f1",
  "Clapar I": "#e879f9",
  "Clapar III": "#14b8a6",
});
const NAMES = Object.keys(ZONE_COLORS);
const COLORS = Object.values(ZONE_COLORS);
const colorOf = (name) => ZONE_COLORS[name] || "#64748b";
const $ = (id) => document.getElementById(id);
const fmtNumber = (n) =>
  Number(n).toLocaleString("id-ID", { maximumFractionDigits: 0 });
const fmtAreaValue = (n) => Number(n).toFixed(2); // desimal titik, tanpa pemisah ribuan
const safe = (v) =>
  String(v ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const canonical = (raw) => {
  const s = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const exact = NAMES.find(
    (n) => n.toLocaleLowerCase("id-ID") === s.toLocaleLowerCase("id-ID"),
  );
  if (exact) return exact;
  const legacy = s.match(/^Hargowilis\s*(\d{1,2})$/i);
  return legacy ? `Hargowilis ${legacy[1].padStart(2, "0")}` : s;
};
function dusunName(properties) {
  if (!properties) return "";
  const key =
    Object.keys(properties).find((k) => k.trim().toLowerCase() === "dusun") ||
    Object.keys(properties).find((k) => /dusun|pedukuhan/i.test(k));
  return key ? canonical(properties[key]) : "";
}
function featureCollection(json) {
  if (json?.type === "FeatureCollection" && Array.isArray(json.features))
    return json.features;
  if (json?.type === "Feature") return [json];
  throw new Error(
    "Isi file bukan GeoJSON FeatureCollection/Feature yang valid",
  );
}
function firstCoordinate(geom) {
  let a = geom?.coordinates;
  while (Array.isArray(a) && a.length && Array.isArray(a[0])) a = a[0];
  return Array.isArray(a) &&
    Number.isFinite(Number(a[0])) &&
    Number.isFinite(Number(a[1]))
    ? a
    : null;
}
function validateGeographic(features, label) {
  const pt = features.length ? firstCoordinate(features[0]?.geometry) : null;
  if (pt && (Math.abs(pt[0]) > 180 || Math.abs(pt[1]) > 90)) {
    throw new Error(
      `${label} masih berkoordinat proyeksi (misalnya UTM EPSG:32749). Gunakan GeoJSON WGS84 hasil konversi dalam paket.`,
    );
  }
  return features;
}

// Perhitungan geometri ringan, tanpa library tambahan.
const DEG = Math.PI / 180,
  R = 6378137;
function ringArea(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    s +=
      (b[0] - a[0]) * DEG * (2 + Math.sin(a[1] * DEG) + Math.sin(b[1] * DEG));
  }
  return Math.abs((s * R * R) / 2);
}
function polyArea(poly) {
  if (!Array.isArray(poly) || !poly.length) return 0;
  return Math.max(
    0,
    ringArea(poly[0]) -
      poly.slice(1).reduce((n, ring) => n + ringArea(ring), 0),
  );
}
function geometryArea(geom) {
  if (geom?.type === "Polygon") return polyArea(geom.coordinates);
  if (geom?.type === "MultiPolygon")
    return geom.coordinates.reduce((n, p) => n + polyArea(p), 0);
  return 0;
}
function insideRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (
      a[1] > pt[1] !== b[1] > pt[1] &&
      pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}
function insidePolygon(pt, poly) {
  return !!(
    poly?.length &&
    insideRing(pt, poly[0]) &&
    !poly.slice(1).some((r) => insideRing(pt, r))
  );
}
function insideGeometry(pt, g) {
  if (!g || !pt) return false;
  if (g.type === "Polygon") return insidePolygon(pt, g.coordinates);
  if (g.type === "MultiPolygon")
    return g.coordinates.some((poly) => insidePolygon(pt, poly));
  return false;
}
function representativePoint(g) {
  let polys = [];
  if (g?.type === "Polygon") polys = [g.coordinates];
  if (g?.type === "MultiPolygon") polys = g.coordinates;
  if (!polys.length) return null;
  const poly = polys.reduce((a, b) => (polyArea(a) > polyArea(b) ? a : b));
  const ring = poly[0];
  if (!ring?.length) return null;
  let crossSum = 0,
    xSum = 0,
    ySum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      cross = a[0] * b[1] - b[0] * a[1];
    crossSum += cross;
    xSum += (a[0] + b[0]) * cross;
    ySum += (a[1] + b[1]) * cross;
  }
  if (Math.abs(crossSum) > 1e-15) {
    const center = [xSum / (3 * crossSum), ySum / (3 * crossSum)];
    if (insidePolygon(center, poly)) return center;
  }
  const xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const mid = [(minX + maxX) / 2, (minY + maxY) / 2];
  if (insidePolygon(mid, poly)) return mid;
  for (const n of [7, 15, 31])
    for (let iy = 0; iy < n; iy++)
      for (let ix = 0; ix < n; ix++) {
        const p = [
          minX + ((ix + 0.5) / n) * (maxX - minX),
          minY + ((iy + 0.5) / n) * (maxY - minY),
        ];
        if (insidePolygon(p, poly)) return p;
      }
  return ring[0];
}

const map = L.map("map", {
  minZoom: 13,
  maxZoom: 21,
  zoomControl: true,
}).setView([-7.8, 110.37], 13);
map.createPane("dusunPane");
map.getPane("dusunPane").style.zIndex = 355;
map.createPane("atapPane");
map.getPane("atapPane").style.zIndex = 420;
// Batas kalurahan berada di bawah atap dan tidak menangkap klik pada poligon bangunan.
map.createPane("kalurahanPane");
map.getPane("kalurahanPane").style.zIndex = 390;
map.getPane("kalurahanPane").style.pointerEvents = "none";
map.createPane("centroidPane");
map.getPane("centroidPane").style.zIndex = 465;
const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxNativeZoom: 19,
  maxZoom: 21,
  attribution: "&copy; OpenStreetMap contributors",
}).addTo(map);
const orthofoto = L.tileLayer(PATH_XYZ, {
  minZoom: 13,
  maxNativeZoom: 20,
  maxZoom: 21,
  tileSize: 256,
  attribution: "Orthofoto: sesuaikan sumber dan izin penggunaan",
}).addTo(map);
const esri = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  {
    maxNativeZoom: 19,
    maxZoom: 21,
    attribution:
      "Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  },
);
function setBasemap(mode) {
  [osm, orthofoto, esri].forEach((layer) => map.removeLayer(layer));
  if (mode === "esri") esri.addTo(map);
  else if (mode === "osm") osm.addTo(map);
  else {
    osm.addTo(map);
    orthofoto.addTo(map);
  } // OSM sebagai cadangan di luar cakupan XYZ lokal.
}
document.querySelectorAll('input[name="basemap"]').forEach((el) => {
  el.addEventListener("change", () => {
    if (el.checked) setBasemap(el.value);
  });
});
let measureMode = null;
const bangunan = L.geoJSON(null, {
  pane: "atapPane",
  style: (feature) => {
    const c = classColor(
      String(feature?.properties?.Kelas ?? "Tidak diketahui").trim() ||
        "Tidak diketahui",
    );
    return { color: c, weight: 1.8, fillColor: c, fillOpacity: 0.15 };
  },
  onEachFeature: (feature, layer) => {
    const index = roofItems.length + 1;
    const p = feature.properties || {};
    const rawArea = Number(p.luas);
    const rawLon = Number(p.CentroidX),
      rawLat = Number(p.CentroidY);
    const validCentroid =
      p.CentroidX != null &&
      p.CentroidY != null &&
      Number.isFinite(rawLon) &&
      Number.isFinite(rawLat) &&
      Math.abs(rawLon) <= 180 &&
      Math.abs(rawLat) <= 90;
    const item = {
      feature,
      layer,
      index,
      area:
        p.luas != null && Number.isFinite(rawArea) && rawArea >= 0
          ? rawArea
          : geometryArea(feature.geometry),
      areaFromAttribute: p.luas != null && Number.isFinite(rawArea),
      point: representativePoint(feature.geometry),
      coordinate: validCentroid ? [rawLon, rawLat] : null,
      kelas: String(p.Kelas ?? "Tidak diketahui").trim() || "Tidak diketahui",
      dusun: canonical(p.Dusun),
      searchText: "",
    };
    layer.on("click", () => {
      if (!measureMode && !coordinateCaptureActive) selectBuilding(item);
    });
    layer.on("mouseover", () => {
      if (item !== selectedRoof)
        layer.setStyle({ weight: 3, fillOpacity: 0.24 });
    });
    layer.on("mouseout", () => {
      if (item !== selectedRoof) bangunan.resetStyle(layer);
    });
    roofItems.push(item);
  },
}).addTo(map);
const batasKalurahan = L.geoJSON(null, {
  pane: "kalurahanPane",
  interactive: false, // Tetap tergambar, tetapi klik diteruskan ke bangunan di atasnya.
  style: {
    color: "#fa5478",
    weight: 4,
    opacity: 1,
    dashArray: "9 7",
    fillOpacity: 0,
  },
}).addTo(map);
const roofItems = [];
// Setiap kelas dapat ditampilkan/disembunyikan tanpa mengubah statistik asli.
const classVisibility = new Map();
const dusunEntries = new Map();
let selectedRoof = null,
  selectedDusun = "",
  dusunOpacity = 0.4,
  loadedAtap = false,
  loadedDusun = false,
  loadedKalurahan = false;
let visibleBuildingZone = ""; // hanya memengaruhi bangunan yang tampak pada peta
let highlightedDusun = ""; // wilayah yang sedang dipilih/ditandai
let printZoneOverride = null; // null: mode normal, '': seluruh wilayah, selain itu: satu wilayah
let printZoneSelected = "";
const printZoneVisibilityBefore = new Map();
function effectiveBuildingZone() {
  return printZoneOverride === null ? visibleBuildingZone : printZoneOverride;
}
let legendExpanded = false,
  classLegendExpanded = false;
// Filter lanjutan memengaruhi tampilan poligon, pencarian, ringkasan, grafik, dan Excel.
// Checkbox kelas pada menu Layer tetap merupakan pengaturan visibilitas tersendiri.
const advancedFilter = { kelas: "", min: null, max: null };
function hasAdvancedFilter() {
  return (
    advancedFilter.kelas !== "" ||
    advancedFilter.min !== null ||
    advancedFilter.max !== null
  );
}
function passesAdvancedFilter(item) {
  if (advancedFilter.kelas && item.kelas !== advancedFilter.kelas) return false;
  if (advancedFilter.min !== null && item.area < advancedFilter.min)
    return false;
  if (advancedFilter.max !== null && item.area > advancedFilter.max)
    return false;
  return true;
}
function analyticalItems(zone = "") {
  return roofItems.filter(
    (it) => passesAdvancedFilter(it) && (!zone || it.dusun === zone),
  );
}
function populateAdvancedClassOptions() {
  const sel = $("filterKelas"),
    previous = sel.value;
  sel.innerHTML = '<option value="">Semua klasifikasi</option>';
  classNames().forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    sel.add(opt);
  });
  sel.value = classNames().includes(previous) ? previous : "";
}
function applyAdvancedFilters() {
  const rawMin = $("filterLuasMin").value.trim(),
    rawMax = $("filterLuasMax").value.trim();
  const min = rawMin === "" ? null : Number(rawMin),
    max = rawMax === "" ? null : Number(rawMax);
  const info = $("advancedFilterStatus");
  if (
    (min !== null && (!Number.isFinite(min) || min < 0)) ||
    (max !== null && (!Number.isFinite(max) || max < 0)) ||
    (min !== null && max !== null && min > max)
  ) {
    info.classList.add("error");
    info.textContent =
      "Periksa rentang luas: nilai harus ≥ 0 dan minimum tidak boleh melebihi maksimum.";
    return;
  }
  info.classList.remove("error");
  advancedFilter.kelas = $("filterKelas").value;
  advancedFilter.min = min;
  advancedFilter.max = max;
  const count = analyticalItems().length;
  info.textContent = hasAdvancedFilter()
    ? `${fmtNumber(count)} objek memenuhi filter aktif.`
    : "Semua objek ditampilkan.";
  syncClassLayers();
  renderSearch();
  renderMetrics();
  renderStats();
  updateLegend();
}
$("filterKelas").addEventListener("change", applyAdvancedFilters);
$("filterLuasMin").addEventListener("input", applyAdvancedFilters);
$("filterLuasMax").addEventListener("input", applyAdvancedFilters);
$("resetAdvancedFilters").addEventListener("click", () => {
  $("filterKelas").value = "";
  $("filterLuasMin").value = "";
  $("filterLuasMax").value = "";
  applyAdvancedFilters();
});
// Layer centroid dibuat dari atribut CentroidX/CentroidY (Lon,Lat) yang sudah ada.
// Tidak menambah kolom ataupun mengubah file GeoJSON asli.
const centroidLayer = L.layerGroup();
const centroidMarkerCache = new Map();
function refreshCentroidMarkers() {
  centroidLayer.clearLayers();
  if (!$("toggleCentroid").checked || map.getZoom() < 17 || !loadedAtap) return;
  const bounds = map.getBounds().pad(0.08);
  roofItems.forEach((item) => {
    if (
      !item.coordinate ||
      !isClassVisible(item.kelas) ||
      !passesAdvancedFilter(item) ||
      (effectiveBuildingZone() && item.dusun !== effectiveBuildingZone())
    )
      return;
    const latlng = [item.coordinate[1], item.coordinate[0]];
    if (!bounds.contains(latlng)) return;
    let marker = centroidMarkerCache.get(item.index);
    if (!marker) {
      marker = L.circleMarker(latlng, {
        pane: "centroidPane",
        radius: 3.4,
        weight: 1.4,
        color: "#0369a1",
        fillColor: "#dbeafe",
        fillOpacity: 0.95,
      });
      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        if (coordinateCaptureActive) {
          storeCoordinatePoint(e.latlng);
          return;
        }
        if (!measureMode) selectBuilding(item);
      });
      centroidMarkerCache.set(item.index, marker);
    }
    marker.addTo(centroidLayer);
  });
}
$("toggleCentroid").addEventListener("change", (e) => {
  if (e.target.checked) {
    centroidLayer.addTo(map);
    refreshCentroidMarkers();
  } else {
    map.removeLayer(centroidLayer);
    centroidLayer.clearLayers();
  }
  updateLegend();
});
map.on("moveend zoomend", refreshCentroidMarkers);
const loadingErrors = [];

const PANEL_TITLES = {
  ringkasan: "Ringkasan data",
  pencarian: "Pencarian objek",
  layer: "Pengaturan layer",
  statistik: "Statistik",
  informasi: "Informasi objek",
  alat: "Alat peta",
};
let activePanel = "ringkasan";
function closePanel() {
  if (coordinateCaptureActive) stopCoordinateCapture();
  $("sidebar").classList.remove("open", "mobile-open");
  $("sidebar").setAttribute("aria-hidden", "true");
  $("railMenu").setAttribute("aria-expanded", "false");
  document
    .querySelectorAll(".rail-btn[data-panel]")
    .forEach((b) => b.classList.remove("active"));
}
function viewTab(id) {
  if (!PANEL_TITLES[id]) return;
  if (id !== "alat" && coordinateCaptureActive) stopCoordinateCapture();
  activePanel = id;
  document
    .querySelectorAll(".pane")
    .forEach((p) => p.classList.toggle("active", p.id === "tab-" + id));
  document
    .querySelectorAll(".tab")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === id));
  $("panelTitle").textContent = PANEL_TITLES[id];
  $("sidebar").classList.add("open");
  $("sidebar").setAttribute("aria-hidden", "false");
  $("railMenu").setAttribute("aria-expanded", "true");
  document
    .querySelectorAll(".rail-btn[data-panel]")
    .forEach((b) => b.classList.toggle("active", b.dataset.panel === id));
}
document.querySelectorAll(".rail-btn[data-panel]").forEach((btn) =>
  btn.addEventListener("click", () => {
    if (
      $("sidebar").classList.contains("open") &&
      activePanel === btn.dataset.panel
    ) {
      closePanel();
      return;
    }
    viewTab(btn.dataset.panel);
  }),
);
$("railMenu").addEventListener("click", () =>
  $("sidebar").classList.contains("open") ? closePanel() : viewTab(activePanel),
);
$("panelClose").addEventListener("click", closePanel);
$("sidebarToggle")?.addEventListener("click", () =>
  $("sidebar").classList.contains("open") ? closePanel() : viewTab(activePanel),
);
document
  .querySelectorAll(".tab")
  .forEach((btn) =>
    btn.addEventListener("click", () => viewTab(btn.dataset.tab)),
  );
// Panel tetap terbuka saat pengguna memilih objek atau menggeser/mengklik peta.
// Menutup panel hanya melalui ikon menu, tombol X, atau Escape.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePanel();
});
function showDetail(title, props, extra = "") {
  const p = props || {};
  const rows = [];
  if (p.Kelas != null) rows.push(["Klasifikasi", p.Kelas]);
  // Dusun selalu ditampilkan setelah klasifikasi pada informasi bangunan.
  const dusunKey = Object.keys(p).find(
    (k) => k.trim().toLowerCase() === "dusun",
  );
  if (dusunKey && p[dusunKey] != null && String(p[dusunKey]).trim() !== "")
    rows.push(["Dusun", p[dusunKey]]);
  if (p.luas != null && Number.isFinite(Number(p.luas)))
    rows.push(["Luas perkiraan", fmtAreaValue(p.luas) + " m²"]);
  const lon = Number(p.CentroidX),
    lat = Number(p.CentroidY);
  const hasCentroid =
    p.CentroidX != null &&
    p.CentroidY != null &&
    Number.isFinite(lon) &&
    Number.isFinite(lat);
  if (hasCentroid)
    rows.push([
      "Koordinat centroid (WGS84)",
      lon.toFixed(6) + ", " + lat.toFixed(6),
    ]);
  for (const [k, v] of Object.entries(p)) {
    if (
      ["kelas", "dusun", "luas", "centroidx", "centroidy", "layer"].includes(
        k.trim().toLowerCase(),
      )
    )
      continue;
    if ((v === null || v === "") && k.toLowerCase() === "id") continue;
    rows.push([k.toLowerCase() === "dusun" ? "Dusun" : k, v]);
  }
  $("detail").innerHTML =
    `<div class="info-title">${safe(title)}</div>${extra ? `<p class="hint">${safe(extra)}</p>` : ""}` +
    (rows.length
      ? `<table class="attrtable">${rows.map(([k, v]) => `<tr><th>${safe(k)}</th><td>${safe(v)}</td></tr>`).join("")}</table>`
      : '<div class="empty">Objek ini belum memiliki atribut.</div>') +
    (hasCentroid
      ? '<button type="button" class="copy-coord" id="copyFeatureCoord">Salin koordinat centroid</button>'
      : "");
  if (hasCentroid)
    $("copyFeatureCoord").addEventListener("click", () => {
      const text = lon.toFixed(6) + ", " + lat.toFixed(6);
      if (navigator.clipboard?.writeText)
        navigator.clipboard
          .writeText(text)
          .then(() => {
            $("copyFeatureCoord").textContent = "✓ Koordinat disalin";
          })
          .catch(() => {
            $("copyFeatureCoord").textContent = text;
          });
      else $("copyFeatureCoord").textContent = text;
    });
  // Dari informasi bangunan, pengguna bisa membuka ringkasan dusun tempat objek berada.
  const wilayah = dusunName(p);
  if (wilayah && dusunEntries.has(wilayah)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn soft";
    button.style.cssText = "margin-top:12px;width:100%";
    button.textContent = "Lihat ringkasan " + wilayah;
    button.addEventListener("click", () => {
      updateSelectedDusun(wilayah);
      viewTab("ringkasan");
    });
    $("detail").appendChild(button);
  }
  viewTab("informasi");
}
function buildingTitle(item) {
  const p = item.feature.properties || {};
  const key = Object.keys(p).find((k) =>
    /^(id|fid|id_bangunan|kode_bangunan|namobj|nama_bangunan)$/i.test(k),
  );
  const v = key ? p[key] : null;
  return v !== null && v !== undefined && String(v).trim() !== ""
    ? `Objek ${String(v)}`
    : `Objek ${item.index}`;
}
function selectBuilding(item) {
  if (
    visibleBuildingZone &&
    item.dusun !== visibleBuildingZone &&
    printZoneOverride === null
  ) {
    setBuildingZone(item.dusun || "", false);
  }
  if (selectedRoof) bangunan.resetStyle(selectedRoof.layer);
  selectedRoof = item;
  // Objek yang dipilih dari pencarian tetap dapat dilihat walau klasifikasinya tersembunyi.
  if (!isClassVisible(item.kelas)) {
    classVisibility.set(item.kelas, true);
    syncClassLayers();
  } else if (!map.hasLayer(bangunan)) {
    bangunan.addTo(map);
    updateClassMasterCheckbox();
    updateLegend();
  }
  item.layer.setStyle({
    color: "#f43f5e",
    weight: 3.3,
    fillColor: classColor(item.kelas),
    fillOpacity: 0.32,
  });
  item.layer.bringToFront();
  map.fitBounds(item.layer.getBounds(), { padding: [70, 70], maxZoom: 19 });
  showDetail(
    buildingTitle(item),
    item.feature.properties || {},
    `Klasifikasi: ${item.kelas} • ${item.dusun || "Dusun tidak diketahui"}`,
  );
}
function styleDusun(name) {
  const focus =
    printZoneOverride !== null && printZoneOverride !== ""
      ? printZoneOverride
      : highlightedDusun;
  if (name === focus) {
    return {
      color: "#ffffff",
      weight: 4.5,
      opacity: 1,
      dashArray: "8 4",
      fillColor: colorOf(name),
      fillOpacity: Math.max(dusunOpacity, 0.52),
    };
  }
  return {
    color: colorOf(name),
    weight: 2.5,
    opacity: 1,
    fillColor: colorOf(name),
    fillOpacity: dusunOpacity,
  };
}
function refreshDusunStyles() {
  dusunEntries.forEach((entry) =>
    entry.layers.forEach((geo) => {
      geo.setStyle(styleDusun(entry.name));
      geo.eachLayer((layer) => {
        const path = layer.getElement?.();
        if (path) {
          const chosen = entry.name === (printZoneOverride || highlightedDusun);
          path.classList.toggle("selected-zone-outline", chosen);
        }
      });
    }),
  );
}
function highlightDusun(name) {
  highlightedDusun = dusunEntries.has(name) ? name : "";
  refreshDusunStyles();
}
function zoneBounds(name) {
  const entry = dusunEntries.get(name);
  if (!entry) return null;
  const bounds = L.latLngBounds([]);
  entry.layers.forEach((ly) => bounds.extend(ly.getBounds()));
  return bounds.isValid() ? bounds : null;
}
function setBuildingZone(name, zoomToArea = true) {
  visibleBuildingZone =
    dusunEntries.has(name) || roofItems.some((it) => it.dusun === name)
      ? name
      : "";
  // Ringkasan dan statistik menggunakan wilayah yang sama dengan bangunan pada peta.
  $("metricDusunFilter").value = visibleBuildingZone;
  $("statsDusunFilter").value = visibleBuildingZone;
  $("dusunFilter").value = visibleBuildingZone;
  $("searchInput").value = "";
  highlightDusun(visibleBuildingZone);
  // Pastikan batas wilayah terpilih tampak saat filter digunakan.
  if (visibleBuildingZone && dusunEntries.has(visibleBuildingZone))
    setDusunVisible(visibleBuildingZone, true);
  syncClassLayers();
  renderSearch();
  renderMetrics();
  renderStats();
  updateLegend();
  if (zoomToArea) {
    const bounds = visibleBuildingZone ? zoneBounds(visibleBuildingZone) : null;
    if (bounds?.isValid())
      map.fitBounds(bounds, { padding: [38, 38], maxZoom: 17, animate: false });
    else if (!visibleBuildingZone) fitHome();
  }
}
function dusunColorWithOpacity(name) {
  const alpha = Math.round(dusunOpacity * 255)
    .toString(16)
    .padStart(2, "0");
  return colorOf(name) + alpha;
}
function setDusunOpacity(percent) {
  const next = Number(percent);
  if (!Number.isFinite(next)) return;
  dusunOpacity = Math.max(0, Math.min(70, next)) / 100;
  $("dusunOpacityValue").textContent = Math.round(dusunOpacity * 100) + "%";
  dusunEntries.forEach((entry) =>
    entry.layers.forEach((geo) => geo.setStyle(styleDusun(entry.name))),
  );
  document.querySelectorAll(".dusun-swatch").forEach((swatch) => {
    swatch.style.backgroundColor = dusunColorWithOpacity(swatch.dataset.dusun);
  });
  updateLegend();
}
$("dusunOpacitySlider").addEventListener("input", (e) =>
  setDusunOpacity(e.target.value),
);
function ensureDusun(name) {
  if (!dusunEntries.has(name))
    dusunEntries.set(name, {
      name,
      layers: [],
      features: [],
      count: 0,
      visible: true,
    });
  return dusunEntries.get(name);
}
function zoneArea(entry) {
  // Utamakan atribut Luas yang dihitung di QGIS (m²), bukan luas dari derajat.
  return entry?.areaM2 || 0;
}
function showDusunDetail(name) {
  const entry = dusunEntries.get(name);
  if (!entry) return;
  highlightDusun(name);
  const objects = analyticalItems(name);
  const luasBangunan = objects.reduce((n, it) => n + it.area, 0);
  const luasWilayah = zoneArea(entry);
  const classCounts = new Map();
  objects.forEach((it) =>
    classCounts.set(it.kelas, (classCounts.get(it.kelas) || 0) + 1),
  );
  const rows = [...classCounts].sort((a, b) => b[1] - a[1]);
  $("detail").innerHTML =
    `<div class="zone-detail"><div class="info-title">${safe(name)}</div><p class="hint">Ringkasan wilayah berdasarkan batas dan atribut bangunan.</p>
    <div class="zone-cards">
      <div class="zone-card"><span class="k">Luas wilayah</span><span class="v">${fmtAreaValue(luasWilayah)} m²</span><span class="unit">${fmtAreaValue(luasWilayah / 10000)} ha</span></div>
      <div class="zone-card"><span class="k">Jumlah objek</span><span class="v">${fmtNumber(objects.length)}</span><span class="unit">Seluruh klasifikasi</span></div>
      <div class="zone-card"><span class="k">Luas bangunan</span><span class="v">${fmtAreaValue(luasBangunan)} m²</span><span class="unit">Luas digitasi perkiraan</span></div>
    </div>
    <h3>Klasifikasi di wilayah ini</h3>
    <table class="zone-table"><tbody>${rows.length ? rows.map(([k, n]) => `<tr><td><span class="ls" style="display:inline-block;background:${classColor(k)};width:10px;height:10px;margin-right:5px"></span>${safe(k)}</td><td>${fmtNumber(n)}</td></tr>`).join("") : "<tr><td>Belum ada objek digitasi</td><td>0</td></tr>"}</tbody></table>
    <button type="button" class="btn soft" id="zoneFocusBtn" style="width:100%;margin-top:12px">Lihat ringkasan wilayah</button>
    <button type="button" class="btn soft" id="zoneOnlyBuildingsBtn" style="width:100%;margin-top:8px">Tampilkan bangunan di wilayah ini</button></div>`;
  $("zoneFocusBtn").addEventListener("click", () => {
    updateSelectedDusun(name);
    viewTab("ringkasan");
  });
  $("zoneOnlyBuildingsBtn").addEventListener("click", () => {
    setBuildingZone(name, true);
    viewTab("ringkasan");
  });
  viewTab("informasi");
}
function addDusun(feature) {
  const name = dusunName(feature.properties);
  if (!name) return;
  const e = ensureDusun(name);
  const a = Number(feature.properties?.Luas);
  e.areaM2 =
    (e.areaM2 || 0) +
    (Number.isFinite(a) && a > 0 ? a : geometryArea(feature.geometry));
  const geo = L.geoJSON(feature, {
    pane: "dusunPane",
    style: styleDusun(name),
    onEachFeature: (f, layer) => {
      layer.bindTooltip(name, {
        permanent: true,
        direction: "center",
        className: "dusun-label",
        opacity: 0.93,
      });
      layer.on("click", () => {
        if (!measureMode && !coordinateCaptureActive) showDusunDetail(name);
      });
    },
  }).addTo(map);
  e.layers.push(geo);
  e.features.push(feature);
}
function allDusunBounds() {
  const bounds = L.latLngBounds([]);
  dusunEntries.forEach((e) =>
    e.layers.forEach((ly) => bounds.extend(ly.getBounds())),
  );
  return bounds;
}
function setDusunVisible(name, visible) {
  const e = dusunEntries.get(name);
  if (!e) return;
  e.visible = visible;
  e.layers.forEach((ly) => (visible ? ly.addTo(map) : map.removeLayer(ly)));
  const check = document.getElementById("cb-" + name.replaceAll(" ", "-"));
  if (check) check.checked = visible;
  updateMasterCheckbox();
  updateLegend();
}
function updateMasterCheckbox() {
  const entries = Array.from(dusunEntries.values()),
    count = entries.filter((e) => e.visible).length;
  $("toggleAllDusun").checked = entries.length > 0 && count === entries.length;
  $("toggleAllDusun").indeterminate = count > 0 && count < entries.length;
  $("dusunCheckedCount").textContent = `${count}/${entries.length}`;
}
function buildDusunControls() {
  const holder = $("dusunOptions");
  holder.innerHTML = "";
  const list = Array.from(dusunEntries.keys()).sort((a, b) =>
    a.localeCompare(b, "id", { numeric: true }),
  );
  list.forEach((name) => {
    const line = document.createElement("label");
    line.className = "option";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = dusunEntries.get(name).visible;
    cb.id = "cb-" + name.replaceAll(" ", "-");
    cb.addEventListener("change", () => setDusunVisible(name, cb.checked));
    const sw = document.createElement("span");
    sw.className = "swatch dusun-swatch";
    sw.dataset.dusun = name;
    sw.style.backgroundColor = dusunColorWithOpacity(name);
    sw.style.borderColor = colorOf(name);
    const txt = document.createElement("span");
    txt.textContent = name;
    txt.className = "grow";
    line.append(cb, sw, txt);
    holder.appendChild(line);
  });
  updateMasterCheckbox();
}
$("toggleAllDusun").addEventListener("change", (e) => {
  // Simpan pilihan sebelum checkbox induk diperbarui oleh sinkronisasi anak.
  const turnOn = e.target.checked;
  dusunEntries.forEach((entry) => setDusunVisible(entry.name, turnOn));
});
$("collapseDusun").addEventListener("click", () => {
  const el = $("dusunOptions");
  const closed = el.classList.toggle("collapsed");
  $("collapseDusun").textContent = closed ? "▸" : "▾";
  $("collapseDusun").setAttribute("aria-expanded", String(!closed));
});
// Kontrol klasifikasi bangunan, setara dengan checkbox individu Batas Dusun.
function isClassVisible(name) {
  return classVisibility.get(name) !== false;
}
function updateClassMasterCheckbox() {
  const classes = classNames();
  const checked = classes.filter(isClassVisible).length;
  $("toggleAtap").checked = classes.length > 0 && checked === classes.length;
  $("toggleAtap").indeterminate = checked > 0 && checked < classes.length;
  $("classCheckedCount").textContent = `${checked}/${classes.length}`;
}
function syncClassLayers() {
  // Poligon yang disembunyikan dihapus hanya dari grup visual; roofItems dan statistik tidak berubah.
  for (const item of roofItems) {
    const shouldShow =
      isClassVisible(item.kelas) &&
      passesAdvancedFilter(item) &&
      (!effectiveBuildingZone() || item.dusun === effectiveBuildingZone());
    if (shouldShow && !bangunan.hasLayer(item.layer))
      bangunan.addLayer(item.layer);
    else if (!shouldShow && bangunan.hasLayer(item.layer))
      bangunan.removeLayer(item.layer);
  }
  if (classNames().some(isClassVisible)) {
    if (!map.hasLayer(bangunan)) bangunan.addTo(map);
  } else if (map.hasLayer(bangunan)) map.removeLayer(bangunan);
  if (
    selectedRoof &&
    (!isClassVisible(selectedRoof.kelas) ||
      !passesAdvancedFilter(selectedRoof) ||
      (effectiveBuildingZone() &&
        selectedRoof.dusun !== effectiveBuildingZone()))
  )
    selectedRoof = null;
  updateClassMasterCheckbox();
  refreshCentroidMarkers();
  updateLegend();
}
function buildClassControls() {
  const holder = $("classOptions");
  holder.replaceChildren();
  const classes = classNames();
  classes.forEach((name, index) => {
    if (!classVisibility.has(name)) classVisibility.set(name, true);
    const count = roofItems.filter((it) => it.kelas === name).length;
    const label = document.createElement("label");
    label.className = "option";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = isClassVisible(name);
    cb.id = `class-check-${index}`;
    cb.addEventListener("change", () => {
      classVisibility.set(name, cb.checked);
      syncClassLayers();
    });
    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = classColor(name) + "55";
    sw.style.borderColor = classColor(name);
    const text = document.createElement("span");
    text.className = "grow";
    text.textContent = name;
    const countEl = document.createElement("small");
    countEl.textContent = fmtNumber(count);
    label.append(cb, sw, text, countEl);
    holder.append(label);
  });
  if (!classes.length)
    holder.innerHTML =
      '<p class="hint">Tidak ada klasifikasi yang tersedia.</p>';
  updateClassMasterCheckbox();
}
$("toggleAtap").addEventListener("change", (e) => {
  const turnOn = e.target.checked;
  classNames().forEach((name) => classVisibility.set(name, turnOn));
  $("classOptions")
    .querySelectorAll('input[type="checkbox"]')
    .forEach((cb) => (cb.checked = turnOn));
  syncClassLayers();
});
$("collapseClass").addEventListener("click", () => {
  const el = $("classOptions");
  const collapsed = el.classList.toggle("collapsed");
  $("collapseClass").textContent = collapsed ? "▸" : "▾";
  $("collapseClass").setAttribute("aria-expanded", String(!collapsed));
});
$("toggleKalurahan").addEventListener("change", (e) => {
  e.target.checked
    ? batasKalurahan.addTo(map)
    : map.removeLayer(batasKalurahan);
  updateLegend();
});

const legend = L.control({ position: "bottomright" });
legend.onAdd = () => {
  const div = L.DomUtil.create("div", "legend");
  div.id = "legendBody";
  L.DomEvent.disableClickPropagation(div);
  L.DomEvent.disableScrollPropagation(div);
  return div;
};
legend.addTo(map);
function updateLegend() {
  const selected = Array.from(dusunEntries.values()).filter((e) => e.visible);
  const parts = ["<strong>LEGENDA PETA</strong>"];
  if (map.hasLayer(bangunan)) {
    const classCounts = new Map();
    analyticalItems(effectiveBuildingZone()).forEach((it) =>
      classCounts.set(it.kelas, (classCounts.get(it.kelas) || 0) + 1),
    );
    const classes = classNames().filter(
      (c) => isClassVisible(c) && (classCounts.get(c) || 0) > 0,
    );
    parts.push(
      `<details ${classLegendExpanded ? "open" : ""} id="legendClasses"><summary>Bangunan (${classes.length} klasifikasi)</summary>`,
    );
    classes.forEach((cls) =>
      parts.push(
        `<div class="legend-item"><span class="ls" style="background:${classColor(cls)}55;border-color:${classColor(cls)}"></span><span style="flex:1">${safe(cls)}</span><span style="color:#64748b">${fmtNumber(classCounts.get(cls) || 0)}</span></div>`,
      ),
    );
    parts.push("</details>");
  }
  if (map.hasLayer(centroidLayer) && $("toggleCentroid").checked)
    parts.push(
      '<div class="legend-item"><span class="centroid-swatch"></span>Titik centroid (zoom ≥ 17)</div>',
    );
  if (map.hasLayer(batasKalurahan) && loadedKalurahan)
    parts.push(
      '<div class="legend-item"><span class="ls ls-line"></span>Batas Kalurahan</div>',
    );
  if (selected.length) {
    parts.push(
      `<details ${legendExpanded ? "open" : ""} id="legendDusun"><summary>Batas Dusun / Kawasan (${selected.length})</summary>`,
    );
    selected.forEach((e) =>
      parts.push(
        `<div class="legend-item"><span class="ls" style="background:${dusunColorWithOpacity(e.name)};border-color:${colorOf(e.name)}"></span>${safe(e.name)}</div>`,
      ),
    );
    parts.push("</details>");
  }
  $("legendBody").innerHTML = parts.join("");
  $("legendDusun")?.addEventListener("toggle", (e) => {
    legendExpanded = e.target.open;
  });
  $("legendClasses")?.addEventListener("toggle", (e) => {
    classLegendExpanded = e.target.open;
  });
}
// Build a complete, compact legend for A4 landscape. This does not modify the on-screen legend.
function buildPrintLegend() {
  const el = $("printLegend");
  if (!el) return;
  const line = (name, color, isLine = false) =>
    `<div class="print-legend-item"><span class="print-swatch${isLine ? " line" : ""}" style="${isLine ? `border-top-color:${color}` : `background:${color}55;border-color:${color}`}"></span><span class="print-name">${safe(name)}</span></div>`;
  const area = map.getBounds();
  const inView = (layer) =>
    !area?.isValid?.() || layer.getBounds().intersects(area);
  const activeItems = map.hasLayer(bangunan)
    ? roofItems.filter(
        (it) =>
          bangunan.hasLayer(it.layer) &&
          (printScope === "all" || inView(it.layer)),
      )
    : [];
  const presentClasses = new Set(activeItems.map((it) => it.kelas));
  const activeClasses = classNames().filter((c) => presentClasses.has(c));
  const activeZones = [...dusunEntries.values()]
    .filter((e) =>
      e.layers.some(
        (layer) =>
          map.hasLayer(layer) && (printScope === "all" || inView(layer)),
      ),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true }));
  const left = activeClasses.length
    ? activeClasses.map((c) => line(c, classColor(c))).join("")
    : '<div class="print-legend-item">Tidak ditampilkan</div>';
  const right = activeZones.length
    ? activeZones.map((e) => line(e.name, colorOf(e.name))).join("")
    : '<div class="print-legend-item">Tidak ditampilkan</div>';
  const extras = [];
  if (
    map.hasLayer(batasKalurahan) &&
    loadedKalurahan &&
    (printScope === "all" || batasKalurahan.getBounds().intersects(area))
  )
    extras.push(line("Batas Hargowilis", "#fa5478", true));
  if (
    map.hasLayer(centroidLayer) &&
    $("toggleCentroid").checked &&
    centroidLayer.getLayers().length
  )
    extras.push(line("Titik centroid", "#0284c7"));
  el.innerHTML = `<div class="print-legend-title">LEGENDA PETA</div>
    <div class="print-legend-columns">
      <section><div class="print-legend-section-title">Klasifikasi bangunan</div><div class="print-legend-items">${left}</div></section>
      <section><div class="print-legend-section-title">Dusun dan kawasan</div><div class="print-legend-zone-items">${right}</div></section>
    </div>${extras.length ? `<div class="print-legend-extra">${extras.join("")}</div>` : ""}`;
}

function updateMapLabels() {
  $("map").classList.toggle("hide-labels", map.getZoom() > 16);
}
map.on("zoomend", updateMapLabels);
updateMapLabels();

function updateSearchIndex() {
  roofItems.forEach((item) => {
    const p = item.feature.properties || {};
    item.searchText = (
      buildingTitle(item) +
      " " +
      item.dusun +
      " " +
      Object.entries(p)
        .map(([k, v]) => k + " " + String(v ?? ""))
        .join(" ")
    ).toLocaleLowerCase("id-ID");
  });
}
function allDusunNames() {
  const values = new Set([
    ...dusunEntries.keys(),
    ...roofItems.map((it) => it.dusun).filter(Boolean),
  ]);
  return Array.from(values).sort((a, b) =>
    a.localeCompare(b, "id", { numeric: true }),
  );
}
function refreshFilters() {
  for (const id of ["dusunFilter", "metricDusunFilter", "statsDusunFilter"]) {
    const select = $(id),
      old = select.value;
    select.innerHTML = '<option value="">Seluruh wilayah</option>';
    allDusunNames().forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      select.add(opt);
    });
    select.value = allDusunNames().includes(old) ? old : "";
  }
  const available = allDusunNames();
  for (const [id, firstLabel] of [["printZoneSelect", "Pilih wilayah"]]) {
    const el = $(id),
      last = el.value;
    el.replaceChildren();
    const base = document.createElement("option");
    base.value = "";
    base.textContent = firstLabel;
    el.appendChild(base);
    available.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      el.appendChild(opt);
    });
    el.value = available.includes(last) ? last : "";
  }
  if (printZoneSelected && available.includes(printZoneSelected))
    $("printZoneSelect").value = printZoneSelected;
}
function renderSearch() {
  const query = $("searchInput").value.trim().toLocaleLowerCase("id-ID");
  selectedDusun = $("dusunFilter").value;
  const container = $("results");
  container.innerHTML = "";
  if (!loadedAtap) {
    $("resultInfo").textContent = "Data bangunan belum terbaca";
    container.innerHTML =
      '<div class="empty">Periksa file atap_bangunan.geojson.</div>';
    return;
  }
  if (
    !query &&
    !selectedDusun &&
    !visibleBuildingZone &&
    !hasAdvancedFilter()
  ) {
    $("resultInfo").textContent = "Siap mencari";
    container.innerHTML =
      '<div class="empty">Masukkan kata kunci atau pilih dusun untuk menampilkan daftar objek.</div>';
    return;
  }
  const matches = analyticalItems(selectedDusun || visibleBuildingZone).filter(
    (it) =>
      (!visibleBuildingZone || it.dusun === visibleBuildingZone) &&
      (!query || it.searchText.includes(query)),
  );
  $("resultInfo").textContent = `${fmtNumber(matches.length)} objek ditemukan`;
  if (!matches.length) {
    container.innerHTML =
      '<div class="empty">Tidak ada objek sesuai pencarian. Coba kata kunci lain atau reset filter.</div>';
    return;
  }
  matches.slice(0, 50).forEach((it) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "result";
    const title = document.createElement("strong");
    title.textContent = buildingTitle(it);
    const sub = document.createElement("small");
    sub.textContent = `${it.kelas} • ${it.dusun || "Dusun tidak diketahui"} • ${fmtAreaValue(it.area)} m²`;
    btn.append(title, sub);
    btn.addEventListener("click", () => selectBuilding(it));
    container.append(btn);
  });
  if (matches.length > 50) {
    const more = document.createElement("p");
    more.className = "hint";
    more.textContent =
      "Menampilkan 50 hasil pertama. Persempit kata kunci agar lebih spesifik.";
    container.append(more);
  }
}
$("searchInput").addEventListener("input", renderSearch);
$("dusunFilter").addEventListener("change", () => {
  if ($("dusunFilter").value) highlightDusun($("dusunFilter").value);
  else if (!visibleBuildingZone) highlightDusun("");
  renderSearch();
});
$("clearSearch").addEventListener("click", () => {
  $("searchInput").value = "";
  $("dusunFilter").value = "";
  renderSearch();
});
function jumpDusun(name) {
  if (visibleBuildingZone && visibleBuildingZone !== name)
    setBuildingZone(name, false);
  updateSelectedDusun(name);
  $("dusunFilter").value = name;
  $("searchInput").value = "";
  renderSearch();
  const bounds = L.latLngBounds([]);
  if (dusunEntries.has(name))
    dusunEntries
      .get(name)
      .layers.forEach((ly) => bounds.extend(ly.getBounds()));
  else
    roofItems
      .filter((it) => it.dusun === name)
      .forEach((it) => bounds.extend(it.layer.getBounds()));
  if (bounds.isValid())
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 17 });
  viewTab("pencarian");
}
function assignDusun() {
  if (!loadedAtap) return;
  const entries = Array.from(dusunEntries.values());
  entries.forEach((e) => {
    e.count = 0;
  });
  roofItems.forEach((item) => {
    // Prioritas: atribut Dusun yang diberikan dari data asli.
    let found = canonical(item.feature.properties?.Dusun);
    if (!found && loadedDusun && item.point)
      for (const e of entries) {
        if (e.features.some((f) => insideGeometry(item.point, f.geometry))) {
          found = e.name;
          break;
        }
      }
    item.dusun = found;
    if (dusunEntries.has(found)) dusunEntries.get(found).count++;
  });
  updateSearchIndex();
  refreshFilters();
  renderSearch();
  renderStats();
  renderMetrics();
  refreshCentroidMarkers();
}
// Klasifikasi memakai warna konsisten pada poligon, pie chart, dan legenda.
const CLASS_FIXED = {
  Bangunan: "#facc15",
  Masjid: "#0d9488",
  Sekolah: "#2563eb",
  Mushola: "#14b8a6",
  Makam: "#64748b",
  Pelabuhan: "#f97316",
  "Panti Asuhan": "#8b5cf6",
  Masjjid: "#ef476f",
  Dermaga: "#0ea5e9",
};
const CLASS_COLORS = [
  "#0f766e",
  "#d97706",
  "#7c3aed",
  "#e11d48",
  "#0284c7",
  "#64748b",
  "#ca8a04",
  "#db2777",
  "#059669",
  "#a16207",
];
const classNames = () =>
  Array.from(new Set(roofItems.map((it) => it.kelas))).sort((a, b) =>
    a === "Bangunan" ? -1 : b === "Bangunan" ? 1 : a.localeCompare(b, "id"),
  );
function classColor(name) {
  return (
    CLASS_FIXED[name] ||
    CLASS_COLORS[Math.max(0, classNames().indexOf(name)) % CLASS_COLORS.length]
  );
}
const svgNode = (tag, attrs = {}, textContent = "") => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
  if (textContent !== undefined) node.textContent = textContent;
  return node;
};
function drawPieChart(target, parts, centerLabel, mode) {
  const wrapper = $(target);
  wrapper.replaceChildren();
  const values = parts.filter((p) => p.value > 0),
    total = values.reduce((a, p) => a + p.value, 0);
  if (!total) {
    wrapper.innerHTML =
      '<div class="empty">Tidak ada data untuk wilayah ini.</div>';
    return;
  }
  const frame = document.createElement("div");
  frame.className = "pie-frame";
  const svg = svgNode("svg", {
    viewBox: "0 0 230 230",
    role: "img",
    "aria-label": centerLabel + " (diagram lingkaran)",
  });
  const cx = 115,
    cy = 115,
    r = 94,
    inner = 56;
  let fraction = 0;
  const legend = document.createElement("div");
  legend.className = "pie-legend";
  function activate(p) {
    if (mode === "dusun") {
      jumpDusun(p.name);
    } else {
      const d = $("statsDusunFilter").value;
      $("dusunFilter").value = d;
      $("searchInput").value = p.name;
      renderSearch();
      viewTab("pencarian");
    }
  }
  values.forEach((p, idx) => {
    const part = p.value / total,
      start = fraction,
      end = fraction + part;
    const color = p.color,
      label = `${p.name}: ${fmtNumber(p.value)} (${(part * 100).toFixed(1)}%)`;
    let path;
    if (part > 0.999999) {
      path = svgNode("circle", {
        cx,
        cy,
        r,
        fill: color,
        stroke: "#fff",
        "stroke-width": 1,
      });
    } else {
      const a1 = 2 * Math.PI * start - Math.PI / 2,
        a2 = 2 * Math.PI * end - Math.PI / 2;
      const x1 = cx + r * Math.cos(a1),
        y1 = cy + r * Math.sin(a1),
        x2 = cx + r * Math.cos(a2),
        y2 = cy + r * Math.sin(a2);
      path = svgNode("path", {
        d: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${part > 0.5 ? 1 : 0} 1 ${x2} ${y2} Z`,
        fill: color,
        stroke: "#fff",
        "stroke-width": 1.1,
      });
    }
    path.setAttribute("class", "pie-slice");
    path.setAttribute("tabindex", "0");
    path.setAttribute("role", "button");
    path.setAttribute("aria-label", label);
    path.appendChild(svgNode("title", {}, label));
    path.addEventListener("click", () => activate(p));
    path.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate(p);
      }
    });
    svg.appendChild(path);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pie-item";
    btn.title = label;
    const dot = document.createElement("i");
    dot.style.background = color;
    const name = document.createElement("span");
    name.textContent = p.name;
    const count = document.createElement("b");
    count.textContent = fmtNumber(p.value);
    btn.append(dot, name, count);
    btn.addEventListener("click", () => activate(p));
    legend.appendChild(btn);
    fraction = end;
  });
  svg.appendChild(svgNode("circle", { cx, cy, r: inner, fill: "#fff" }));
  svg.appendChild(
    svgNode(
      "text",
      {
        x: cx,
        y: cy - 3,
        "text-anchor": "middle",
        "font-weight": "800",
        "font-size": 24,
        fill: "#183852",
      },
      fmtNumber(total),
    ),
  );
  svg.appendChild(
    svgNode(
      "text",
      {
        x: cx,
        y: cy + 17,
        "text-anchor": "middle",
        "font-size": 10,
        fill: "#667b8d",
      },
      centerLabel,
    ),
  );
  frame.append(svg, legend);
  wrapper.append(frame);
}
function summaryEntries() {
  const mapCounts = new Map();
  allDusunNames().forEach((n) =>
    mapCounts.set(n, { name: n, total: 0, classes: {}, area: 0 }),
  );
  analyticalItems().forEach((it) => {
    const e = mapCounts.get(it.dusun);
    if (!e) return;
    e.total++;
    e.area += it.area;
    e.classes[it.kelas] = (e.classes[it.kelas] || 0) + 1;
  });
  return [...mapCounts.values()];
}
function renderAreaStats() {
  const target = $("wilayahAreaTable");
  if (!target) return;
  if (!loadedDusun || !dusunEntries.size) {
    target.innerHTML =
      '<div class="empty">Data batas wilayah belum dimuat.</div>';
    return;
  }
  const entries = [...dusunEntries.values()].sort(
    (a, b) => (b.areaM2 || 0) - (a.areaM2 || 0),
  );
  const table = document.createElement("table");
  table.className = "area-table";
  table.innerHTML =
    "<thead><tr><th>Dusun/kawasan</th><th>m²</th><th>ha</th></tr></thead><tbody></tbody>";
  const tbody = table.querySelector("tbody");
  entries.forEach((entry) => {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "area-link";
    button.textContent = entry.name;
    button.addEventListener("click", () => {
      jumpDusun(entry.name);
      showDusunDetail(entry.name);
    });
    td.appendChild(button);
    const area = document.createElement("td");
    area.textContent = fmtAreaValue(entry.areaM2 || 0);
    const ha = document.createElement("td");
    ha.textContent = fmtAreaValue((entry.areaM2 || 0) / 10000);
    tr.append(td, area, ha);
    tbody.append(tr);
  });
  target.replaceChildren(table);
}
function renderStats() {
  if (!loadedAtap) {
    $("statsStatus").textContent = "GeoJSON bangunan belum terbaca.";
    return;
  }
  const entries = summaryEntries();
  $("statsStatus").classList.add("ok");
  $("statsStatus").textContent = hasAdvancedFilter()
    ? "Diagram menampilkan objek yang memenuhi filter klasifikasi dan luas."
    : "Diagram dihitung dari atribut Dusun dan Kelas pada GeoJSON.";
  const allPie = entries.map((e) => ({
    name: e.name,
    value: e.total,
    color: colorOf(e.name),
  }));
  drawPieChart("dusunChart", allPie, "objek", "dusun");
  const dusun = $("statsDusunFilter").value;
  const filtered = analyticalItems(dusun);
  const clsCounts = new Map();
  filtered.forEach((it) =>
    clsCounts.set(it.kelas, (clsCounts.get(it.kelas) || 0) + 1),
  );
  const clsPie = [...clsCounts]
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name, value, color: classColor(name) }));
  drawPieChart("classChart", clsPie, "objek", "class");
  const unassigned = analyticalItems().filter((it) => !it.dusun).length;
  renderAreaStats();
  $("statsUnassigned").textContent = unassigned
    ? `${fmtNumber(unassigned)} objek belum memiliki atribut Dusun.`
    : `Diagram klasifikasi: ${dusun || "Seluruh dusun"}. Angka berasal dari atribut GeoJSON.`;
}
function updateSelectedDusun(value) {
  setBuildingZone(value, true);
}
$("metricDusunFilter").addEventListener("change", (e) =>
  updateSelectedDusun(e.target.value),
);
$("statsDusunFilter").addEventListener("change", (e) =>
  updateSelectedDusun(e.target.value),
);
function renderMetrics() {
  const name = $("metricDusunFilter").value;
  const items = loadedAtap ? analyticalItems(name) : [];
  $("metricAtap").textContent = loadedAtap ? fmtNumber(items.length) : "—";
  // Kartu dusun hanya relevan untuk ringkasan seluruh wilayah.
  $("metricDusunCard").hidden = Boolean(name);
  const activeZone = dusunEntries.get(name);
  $("metricAreaWilayahCard").hidden = !name || !activeZone;
  $("metricAreaWilayah").textContent = activeZone
    ? fmtAreaValue(zoneArea(activeZone))
    : "—";
  $("metricAreaWilayahHint").textContent = activeZone
    ? `m² · ${fmtAreaValue(zoneArea(activeZone) / 10000)} ha · berdasarkan batas wilayah`
    : "m²";
  $("metricDusun").textContent = loadedAtap
    ? fmtNumber(allDusunNames().length)
    : "—";
  $("metricDusunHint").textContent = "13 dusun + 2 kawasan";
  $("summaryNote").textContent =
    (name ? "Ringkasan untuk " + name + "." : "Ringkasan seluruh wilayah.") +
    (hasAdvancedFilter()
      ? " Angka mengikuti filter klasifikasi dan luas aktif."
      : "");
  const area = items.reduce((n, it) => n + it.area, 0);
  $("metricLuas").textContent = loadedAtap ? fmtAreaValue(area) : "—";
}
function fitHome() {
  let bounds = null;
  if (loadedKalurahan && batasKalurahan.getLayers().length)
    bounds = batasKalurahan.getBounds();
  else if (loadedDusun && dusunEntries.size) bounds = allDusunBounds();
  else if (loadedAtap && roofItems.length) {
    bounds = L.latLngBounds([]);
    roofItems.forEach((it) => bounds.extend(it.layer.getBounds()));
  }
  if (bounds?.isValid())
    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 });
}
$("homeBtn").addEventListener("click", fitHome);
function showLoadStatus() {
  const statuses = [
    loadedAtap ? "Bangunan ✓" : "Bangunan —",
    loadedDusun ? "Batas wilayah ✓" : "Batas wilayah —",
    loadedKalurahan ? "Kalurahan ✓" : "Kalurahan —",
  ];
  $("mapStatus").textContent =
    statuses.join("  |  ") +
    (loadingErrors.length
      ? "  |  Ada data gagal dimuat; periksa Console (F12)."
      : "");
}
async function loadJSON(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path} → HTTP ${response.status}`);
  return featureCollection(await response.json());
}
async function boot() {
  window.WebGISLoading?.set("Membaca bangunan dan batas wilayah...");
  const [rAtap, rDusun, rKal] = await Promise.allSettled([
    loadJSON(PATH_ATAP).then((f) => validateGeographic(f, "Bangunan")),
    loadJSON(PATH_DUSUN).then((f) =>
      validateGeographic(f, "Batas dusun / kawasan"),
    ),
    loadJSON(PATH_KALURAHAN).then((f) =>
      validateGeographic(f, "Batas kalurahan"),
    ),
  ]);
  if (rAtap.status === "fulfilled") {
    bangunan.addData({ type: "FeatureCollection", features: rAtap.value });
    loadedAtap = true;
    buildClassControls();
    populateAdvancedClassOptions();
    updateSearchIndex();
  } else {
    loadingErrors.push(String(rAtap.reason));
    console.error("Gagal memuat bangunan:", rAtap.reason);
  }
  if (rDusun.status === "fulfilled") {
    rDusun.value.forEach(addDusun);
    loadedDusun = dusunEntries.size > 0;
    if (!loadedDusun) {
      loadingErrors.push(
        "Layer batas wilayah tidak memiliki atribut Dusun yang dikenali",
      );
    }
    buildDusunControls();
    refreshFilters();
  } else {
    loadingErrors.push(String(rDusun.reason));
    console.error("Gagal memuat dusun:", rDusun.reason);
    $("dusunOptions").innerHTML =
      '<p class="hint">Batas wilayah gagal dimuat. Pastikan file sudah berkoordinat WGS84 (EPSG:4326).</p>';
  }
  if (rKal.status === "fulfilled") {
    batasKalurahan.addData({ type: "FeatureCollection", features: rKal.value });
    loadedKalurahan = batasKalurahan.getLayers().length > 0;
  } else {
    loadingErrors.push(String(rKal.reason));
    console.error("Gagal memuat kalurahan:", rKal.reason);
  }

  window.WebGISLoading?.set("Menyiapkan tampilan peta...");
  renderMetrics();
  assignDusun();
  applyAdvancedFilters();
  showLoadStatus();
  fitHome();
  // Tile raster akan mengalir sesuai zoom; tidak perlu memuat seluruh folder XYZ dahulu.
  await new Promise((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      resolve();
    };
    [orthofoto, osm, esri].forEach((tile) => tile.once("tileload", done));
    setTimeout(done, 1700);
  });
  window.WebGISLoading?.set(
    loadingErrors.length
      ? "Peta siap (sebagian data belum tersedia)"
      : "Peta siap digunakan",
  );
  window.WebGISLoading?.finish();
}
// KOORDINAT WGS84 — tampilkan di atas peta dan salin saat diklik.
let lastCoordinates = null;
map.on("mousemove", (e) => {
  lastCoordinates = [e.latlng.lat, e.latlng.lng];
  $("coordinates").textContent =
    `Lat ${e.latlng.lat.toFixed(6)}°  |  Lon ${e.latlng.lng.toFixed(6)}°  · Salin`;
});
$("coordinates").addEventListener("click", async () => {
  if (!lastCoordinates) {
    $("coordinates").textContent = "Gerakkan kursor ke peta terlebih dahulu";
    return;
  }
  const val = lastCoordinates.map((x) => x.toFixed(6)).join(", ");
  try {
    await navigator.clipboard.writeText(val);
    $("coordinates").textContent = "✓ Koordinat disalin: " + val;
  } catch (err) {
    $("coordinates").textContent =
      "Koordinat: " + val + " (pilih untuk salin manual)";
    console.warn("Salin koordinat gagal:", err);
  }
});

// Mode titik koordinat terpisah dari pemilihan bangunan dan alat ukur.
// Seluruh teks lama di halaman dibiarkan apa adanya.
let coordinateCaptureActive = false;
const coordinatePoints = [];
map.createPane("coordinatePane");
map.getPane("coordinatePane").style.zIndex = 650;
map.getPane("coordinatePane").style.pointerEvents = "none";
const coordinatePointLayer = L.layerGroup().addTo(map);
const coordinateStatus = $("coordinateCaptureStatus");
const coordinateList = $("coordinatePointList");
function stopCoordinateCapture() {
  coordinateCaptureActive = false;
  document
    .querySelector(".mapwrap")
    .classList.remove("coordinate-capture-active");
  $("coordinateStart").classList.remove("active-tool");
  $("coordinateStart").disabled = false;
  $("coordinateStop").disabled = true;
  coordinateStatus.textContent = coordinatePoints.length
    ? `${coordinatePoints.length} titik tersimpan. Klik Mulai tandai titik untuk menambahkan lagi.`
    : "Mode penandaan belum aktif.";
}
function drawCoordinatePoints() {
  coordinatePointLayer.clearLayers();
  coordinateList.replaceChildren();
  coordinatePoints.forEach((pt, index) => {
    const number = index + 1;
    L.marker([pt.lat, pt.lng], {
      pane: "coordinatePane",
      interactive: false,
      keyboard: false,
      icon: L.divIcon({
        className: "coordinate-pin",
        html: `<span>${number}</span>`,
        iconSize: [25, 25],
        iconAnchor: [8, 13],
      }),
    }).addTo(coordinatePointLayer);
    const li = document.createElement("li");
    li.className = "coordinate-list-item";
    const label = document.createElement("div");
    label.className = "coordinate-value";
    const strong = document.createElement("strong");
    strong.textContent = `Titik ${number}`;
    const value = document.createElement("span");
    value.textContent = `${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)}`;
    label.append(strong, value);
    const copy = document.createElement("button");
    copy.className = "coordinate-mini";
    copy.type = "button";
    copy.textContent = "Salin";
    copy.title = `Salin koordinat titik ${number}`;
    copy.addEventListener("click", () =>
      copyCoordinateText(
        `${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)}`,
        `Titik ${number}`,
      ),
    );
    const remove = document.createElement("button");
    remove.className = "coordinate-mini";
    remove.type = "button";
    remove.textContent = "×";
    remove.title = `Hapus titik ${number}`;
    remove.setAttribute("aria-label", `Hapus titik ${number}`);
    remove.addEventListener("click", () => {
      coordinatePoints.splice(index, 1);
      drawCoordinatePoints();
      coordinateStatus.textContent = `Titik ${number} dihapus.`;
    });
    li.append(label, copy, remove);
    coordinateList.append(li);
  });
  $("coordinateCopyAll").disabled = coordinatePoints.length === 0;
  $("coordinateClear").disabled = coordinatePoints.length === 0;
}
function storeCoordinatePoint(latlng) {
  if (!coordinateCaptureActive) return;
  coordinatePoints.push({ lat: latlng.lat, lng: latlng.lng });
  drawCoordinatePoints();
  coordinateStatus.textContent = `Titik ${coordinatePoints.length} ditambahkan. Klik titik lain atau pilih Selesai menandai.`;
}
async function copyCoordinateText(value, context) {
  try {
    if (!navigator.clipboard?.writeText) throw Error("clipboard unavailable");
    await navigator.clipboard.writeText(value);
    coordinateStatus.textContent = `✓ ${context} disalin.`;
  } catch (_error) {
    // Tetap memungkinkan salin manual bila clipboard dibatasi browser.
    const temp = document.createElement("textarea");
    temp.value = value;
    temp.style.position = "fixed";
    temp.style.left = "-9999px";
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand?.("copy");
    temp.remove();
    coordinateStatus.textContent = ok
      ? `✓ ${context} disalin.`
      : `Salin manual: ${value}`;
  }
}
$("coordinateStart").addEventListener("click", () => {
  if (measureMode) clearMeasure(); // mode pengukuran dan pengambilan titik tidak berjalan bersamaan.
  coordinateCaptureActive = true;
  document.querySelector(".mapwrap").classList.add("coordinate-capture-active");
  $("coordinateStart").classList.add("active-tool");
  $("coordinateStart").disabled = true;
  $("coordinateStop").disabled = false;
  coordinateStatus.textContent =
    "Klik pada peta untuk menandai titik koordinat.";
});
$("coordinateStop").addEventListener("click", stopCoordinateCapture);
$("coordinateCopyAll").addEventListener("click", () => {
  if (!coordinatePoints.length) return;
  const text = coordinatePoints
    .map((p, i) => `Titik ${i + 1}: ${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`)
    .join("\n");
  copyCoordinateText(text, `${coordinatePoints.length} koordinat`);
});
$("coordinateClear").addEventListener("click", () => {
  coordinatePoints.length = 0;
  drawCoordinatePoints();
  coordinateStatus.textContent = coordinateCaptureActive
    ? "Semua titik dihapus. Klik peta untuk membuat titik baru."
    : "Semua titik dihapus.";
});
map.on("click", (e) => {
  if (
    coordinateCaptureActive &&
    !document.body.classList.contains("print-preview")
  ) {
    storeCoordinatePoint(e.latlng);
  }
});

// GEOLOCATION — only on explicit user click; no continuous tracking, no server upload.
let userLocationMarker = null,
  userLocationAccuracy = null;
function locationFeedback(message) {
  $("locationStatus").textContent = message;
  $("locateBtn").title = message;
}
function locateMe() {
  if (!navigator.geolocation || !window.isSecureContext) {
    locationFeedback(
      "Lokasi membutuhkan HTTPS atau localhost dan browser dengan dukungan geolokasi.",
    );
    viewTab("alat");
    return;
  }
  $("locateBtn").disabled = true;
  $("locateFromTools").disabled = true;
  locationFeedback("Mencari lokasi perangkat...");
  navigator.geolocation.getCurrentPosition(
    (position) => {
      $("locateBtn").disabled = false;
      $("locateFromTools").disabled = false;
      const { latitude, longitude, accuracy } = position.coords;
      const ll = [latitude, longitude];
      if (userLocationMarker) map.removeLayer(userLocationMarker);
      if (userLocationAccuracy) map.removeLayer(userLocationAccuracy);
      userLocationAccuracy = L.circle(ll, {
        radius: Math.max(accuracy || 0, 1),
        color: "#137c86",
        weight: 1.5,
        fillColor: "#40b8c2",
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(map);
      userLocationMarker = L.circleMarker(ll, {
        radius: 8,
        color: "#fff",
        weight: 3,
        fillColor: "#087e92",
        fillOpacity: 1,
      }).addTo(map);
      userLocationMarker.bindPopup(
        `<b>Lokasi perangkat</b><br>Lat: ${latitude.toFixed(6)}<br>Lon: ${longitude.toFixed(6)}<br>Akurasi: ±${Math.round(accuracy || 0)} m`,
      );
      map.setView(ll, Math.max(map.getZoom(), 17), { animate: true });
      userLocationMarker.openPopup();
      locationFeedback(
        `Lokasi ditemukan · akurasi ±${Math.round(accuracy || 0)} m. Nilai bergantung pada perangkat.`,
      );
    },
    (error) => {
      $("locateBtn").disabled = false;
      $("locateFromTools").disabled = false;
      const errors = {
        1: "Izin lokasi ditolak. Aktifkan izin lokasi di browser.",
        2: "Posisi belum tersedia. Periksa GPS atau koneksi perangkat.",
        3: "Permintaan lokasi melewati batas waktu. Coba lagi.",
      };
      locationFeedback(
        errors[error.code] || "Gagal mendapatkan lokasi perangkat.",
      );
      viewTab("alat");
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}
$("locateBtn").addEventListener("click", locateMe);
$("locateFromTools").addEventListener("click", locateMe);
// PENGUKURAN JARAK DAN LUAS — pendekatan geodesik pada model bola.
map.createPane("measurePane");
map.getPane("measurePane").style.zIndex = 630;
const measurements = L.layerGroup().addTo(map);
let measurePoints = [];
let measurementFinal = false;
function formatDistance(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(3)} km` : `${m.toFixed(2)} m`;
}
function formatArea(m2) {
  return m2 >= 10000 ? `${(m2 / 10000).toFixed(3)} ha` : `${m2.toFixed(2)} m²`;
}
function measureDistanceTotal() {
  let sum = 0;
  for (let i = 1; i < measurePoints.length; i++)
    sum += map.distance(measurePoints[i - 1], measurePoints[i]);
  return sum;
}
function measureAreaTotal() {
  if (measurePoints.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < measurePoints.length; i++) {
    const a = measurePoints[i],
      b = measurePoints[(i + 1) % measurePoints.length];
    sum +=
      (b.lng - a.lng) *
      DEG *
      (2 + Math.sin(a.lat * DEG) + Math.sin(b.lat * DEG));
  }
  return Math.abs((sum * R * R) / 2);
}
function renderMeasurement() {
  measurements.clearLayers();
  measurePoints.forEach((p) =>
    L.circleMarker(p, {
      pane: "measurePane",
      radius: 5,
      color: "#0b6782",
      weight: 2,
      fillColor: "#fff",
      fillOpacity: 1,
    }).addTo(measurements),
  );
  if (measurePoints.length >= 2) {
    if (
      measureMode === "area" ||
      (measurementFinal && lastMeasureMode === "area")
    ) {
      L.polygon(measurePoints, {
        pane: "measurePane",
        color: "#087f8c",
        weight: 3,
        dashArray: "7 5",
        fillColor: "#14b8a6",
        fillOpacity: 0.22,
      }).addTo(measurements);
    } else {
      L.polyline(measurePoints, {
        pane: "measurePane",
        color: "#e11d48",
        weight: 4,
      }).addTo(measurements);
    }
  }
  const mode = measureMode || lastMeasureMode;
  if (!mode || !measurePoints.length) {
    $("measureInfo").textContent =
      "Belum ada pengukuran. Pilih Ukur jarak atau Ukur luas untuk mulai.";
    return;
  }
  const value =
    mode === "area"
      ? measurePoints.length >= 3
        ? formatArea(measureAreaTotal())
        : "Min. 3 titik"
      : formatDistance(measureDistanceTotal());
  $("measureInfo").innerHTML =
    `<b>${mode === "area" ? "Luas" : "Jarak"}: ${safe(value)}</b><br>${measurePoints.length} titik • ${measurementFinal ? "Pengukuran selesai" : "Klik peta untuk menambah titik, lalu tekan Selesai ukur."}`;
}
let lastMeasureMode = null;
function startMeasure(mode) {
  if (coordinateCaptureActive) stopCoordinateCapture();
  measureMode = mode;
  lastMeasureMode = mode;
  measurementFinal = false;
  measurePoints = [];
  map.doubleClickZoom.disable();
  document.querySelector(".mapwrap").classList.add("measure-active");
  $("measureDistance").classList.toggle("active-tool", mode === "distance");
  $("measureArea").classList.toggle("active-tool", mode === "area");
  renderMeasurement();
  viewTab("alat");
  $("measureInfo").textContent =
    mode === "area"
      ? "Mode luas aktif: klik minimal 3 titik pada peta."
      : "Mode jarak aktif: klik minimal 2 titik pada peta.";
}
function finishMeasure() {
  if (!measureMode) return;
  const minPoints = measureMode === "area" ? 3 : 2;
  if (measurePoints.length < minPoints) {
    $("measureInfo").textContent =
      `Dibutuhkan minimal ${minPoints} titik sebelum selesai.`;
    return;
  }
  measurementFinal = true;
  measureMode = null;
  document.querySelector(".mapwrap").classList.remove("measure-active");
  map.doubleClickZoom.enable();
  $("measureDistance").classList.remove("active-tool");
  $("measureArea").classList.remove("active-tool");
  renderMeasurement();
}
function clearMeasure() {
  measureMode = null;
  lastMeasureMode = null;
  measurePoints = [];
  measurementFinal = false;
  measurements.clearLayers();
  map.doubleClickZoom.enable();
  document.querySelector(".mapwrap").classList.remove("measure-active");
  $("measureDistance").classList.remove("active-tool");
  $("measureArea").classList.remove("active-tool");
  renderMeasurement();
}
map.on("click", (e) => {
  if (measureMode) {
    measurePoints.push(e.latlng);
    renderMeasurement();
  }
});
$("measureDistance").addEventListener("click", () => startMeasure("distance"));
$("measureArea").addEventListener("click", () => startMeasure("area"));
$("measureFinish").addEventListener("click", finishMeasure);
$("measureClear").addEventListener("click", clearMeasure);

// CETAK A4 LANDSCAPE: gunakan batas kalurahan untuk memastikan wilayah tepat di tengah halaman.
// Layout cetak disiapkan SEBELUM membuka dialog supaya tile Leaflet dihitung ulang
// pada ukuran kertas, bukan pada ukuran layar desktop yang ada sidebar-nya.
let printViewBefore = null;
let printPreparing = false;
let printScope = "current",
  printZoomOffset = 0;
const printDialog = $("printDialog");
function updatePrintZoneControl() {
  $("printZoneBlock").hidden = $("printScope").value !== "zone";
}
function applyPrintZoneLayers() {
  if (printZoneOverride !== null) return;
  printZoneOverride =
    printScope === "zone"
      ? printZoneSelected
      : printScope === "all"
        ? ""
        : null;
  if (printScope === "zone" && printZoneSelected) {
    dusunEntries.forEach((entry) =>
      entry.layers.forEach((layer) => {
        printZoneVisibilityBefore.set(layer, map.hasLayer(layer));
        if (entry.name === printZoneSelected) layer.addTo(map);
        else map.removeLayer(layer);
      }),
    );
  }
  syncClassLayers();
  refreshDusunStyles();
}
function restorePrintZoneLayers() {
  printZoneVisibilityBefore.forEach((wasVisible, layer) => {
    if (wasVisible) layer.addTo(map);
    else map.removeLayer(layer);
  });
  printZoneVisibilityBefore.clear();
  printZoneOverride = null;
  syncClassLayers();
  refreshDusunStyles();
}
function openPrintDialog() {
  $("printScope").value = printScope;
  $("printZoomAdjust").value = String(printZoomOffset);
  $("printZoneSelect").value =
    printZoneSelected || highlightedDusun || visibleBuildingZone || "";
  updatePrintZoneControl();
  $("printZoomValue").textContent =
    printZoomOffset > 0 ? "+" + printZoomOffset : String(printZoomOffset);
  printDialog.classList.add("open");
  $("printScope").focus();
}
function closePrintDialog() {
  printDialog.classList.remove("open");
}
$("printZoomAdjust").addEventListener("input", (e) => {
  $("printZoomValue").textContent =
    Number(e.target.value) > 0 ? "+" + e.target.value : e.target.value;
});
$("printScope").addEventListener("change", updatePrintZoneControl);
$("cancelPrint").addEventListener("click", closePrintDialog);
printDialog.addEventListener("click", (e) => {
  if (e.target === printDialog) closePrintDialog();
});
$("confirmPrint").addEventListener("click", () => {
  if ($("printScope").value === "zone" && !$("printZoneSelect").value) {
    $("printZoneSelect").focus();
    return;
  }
  printScope = $("printScope").value;
  printZoomOffset = Number($("printZoomAdjust").value) || 0;
  printZoneSelected = $("printZoneSelect").value;
  closePrintDialog();
  printMap();
});
function boundsUntukCetak() {
  if (printScope === "zone" && printZoneSelected) {
    const one = zoneBounds(printZoneSelected);
    if (one) return one;
  }
  if (loadedKalurahan && batasKalurahan.getLayers().length)
    return batasKalurahan.getBounds();
  if (loadedDusun && dusunEntries.size) return allDusunBounds();
  if (loadedAtap && roofItems.length) return bangunan.getBounds();
  return null;
}
let printOriginalZoomSnap = null;
let printOrthofotoNativeBefore = null;
function siapkanPetaCetak() {
  // Jangan menghitung ulang zoom pada beforeprint: browser bisa mengganti ukuran peta saat membuka pratinjau.
  if (document.body.classList.contains("print-preview")) return;
  if (!printViewBefore) {
    printViewBefore = { center: map.getCenter(), zoom: map.getZoom() };
  }
  applyPrintZoneLayers();
  document.body.classList.add("print-preview");
  // Gunakan pecahan zoom HANYA saat cetak. FitBounds tetap menjamin wilayah tidak terpotong.
  printOriginalZoomSnap = map.options.zoomSnap;
  map.options.zoomSnap = 0.25;
  void document.body.offsetHeight;
  map.invalidateSize({ pan: false, animate: false });
  let zoomAcuan = printViewBefore.zoom;
  if (printScope === "all" || printScope === "zone") {
    const batas = boundsUntukCetak();
    if (batas && batas.isValid()) {
      // Margin lebih rapat, dengan zoom pecahan agar tiap bentuk wilayah pas di bidang peta.
      map.fitBounds(batas, {
        paddingTopLeft: [14, 14],
        paddingBottomRight: [14, 14],
        animate: false,
        maxZoom: 20,
      });
      zoomAcuan = map.getZoom();
    }
  } else {
    map.setView(printViewBefore.center, printViewBefore.zoom, {
      animate: false,
    });
    zoomAcuan = printViewBefore.zoom;
  }
  // Jika pengguna memperbesar cetak, pakai PNG tingkat zoom acuan lalu perbesar secara visual.
  // Ini mencegah orthofoto mendadak kosong ketika tile pada tingkat zoom berikutnya tidak tersedia.
  if (map.hasLayer(orthofoto)) {
    printOrthofotoNativeBefore = orthofoto.options.maxNativeZoom;
    orthofoto.options.maxNativeZoom = Math.min(
      printOrthofotoNativeBefore,
      Math.max(13, Math.floor(zoomAcuan)),
    );
  }
  const targetZoom = Math.max(13, Math.min(21, zoomAcuan + printZoomOffset));
  if (printScope === "current")
    map.setView(printViewBefore.center, targetZoom, { animate: false });
  else map.setZoom(targetZoom, { animate: false });
  if (printOrthofotoNativeBefore !== null) orthofoto.redraw();
  buildPrintLegend();
}
function pulihkanPetaSetelahCetak() {
  if (!printViewBefore) return;
  const view = printViewBefore;
  printViewBefore = null;
  document.body.classList.remove("print-preview");
  restorePrintZoneLayers();
  if (printOriginalZoomSnap !== null)
    map.options.zoomSnap = printOriginalZoomSnap;
  printOriginalZoomSnap = null;
  if (printOrthofotoNativeBefore !== null) {
    orthofoto.options.maxNativeZoom = printOrthofotoNativeBefore;
    printOrthofotoNativeBefore = null;
    orthofoto.redraw();
  }
  requestAnimationFrame(() => {
    map.invalidateSize({ pan: false, animate: false });
    map.setView(view.center, view.zoom, { animate: false });
  });
}
async function tungguTilesCetak(timeoutMs = 10000) {
  // img.complete juga bernilai true untuk PNG gagal dimuat; cek status TileLayer sendiri.
  const layers = [osm, orthofoto, esri].filter((layer) => map.hasLayer(layer));
  const started = Date.now();
  let stable = 0;
  do {
    await new Promise((r) => setTimeout(r, 180));
    const stillLoading = layers.some(
      (layer) => typeof layer.isLoading === "function" && layer.isLoading(),
    );
    const pending = layers.some((layer) =>
      Object.values(layer._tiles || {}).some(
        (tile) =>
          tile.current !== false &&
          tile.el &&
          tile.el.tagName === "IMG" &&
          !tile.el.complete,
      ),
    );
    if (!stillLoading && !pending) stable++;
    else stable = 0;
    if (stable >= 3) break;
  } while (Date.now() - started < timeoutMs);
  await new Promise((r) =>
    requestAnimationFrame(() => requestAnimationFrame(r)),
  );
}
async function printMap() {
  if (printPreparing) return;
  printPreparing = true;
  $("printDate").textContent = "Dicetak: " + new Date().toLocaleString("id-ID");
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    map.closePopup();
    siapkanPetaCetak();
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    await tungguTilesCetak();
    window.print();
  } catch (err) {
    console.error("Gagal menyiapkan cetak:", err);
    pulihkanPetaSetelahCetak();
  } finally {
    printPreparing = false;
  }
}
$("printBtn").addEventListener("click", openPrintDialog);
$("printFromTools").addEventListener("click", openPrintDialog);
// Dukungan Ctrl+P atau menu Print Chrome di luar tombol WebGIS.
window.addEventListener("beforeprint", () => siapkanPetaCetak());
window.addEventListener("afterprint", pulihkanPetaSetelahCetak);

// Ekspor Excel (.xlsx) asli dengan format tabel tanpa dependensi eksternal.
// Memakai pembuat ZIP yang sudah digunakan tombol unduh semua GeoJSON.
function xlsxEscape(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}
function excelColumn(index) {
  let out = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}
function excelCell(ref, value, style = 4) {
  const number = typeof value === "number" && Number.isFinite(value);
  if (number) return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xlsxEscape(value)}</t></is></c>`;
}
function excelWorkbook(rows, headers, description) {
  // Ekspor tabel formal yang mudah dicetak: hitam/putih, header abu-abu, border tiap sel.
  const enc = new TextEncoder();
  const lastCol = excelColumn(headers.length - 1),
    lastRow = 6 + rows.length;
  const xmlRows = [];
  xmlRows.push(
    `<row r="1" ht="30" customHeight="1">${excelCell("A1", "REKAP STATISTIK BANGUNAN HARGOWILIS", 1)}</row>`,
  );
  xmlRows.push(
    `<row r="2" ht="20" customHeight="1">${excelCell("A2", "WebGIS Inventarisasi Bangunan - Kalurahan Hargowilis", 2)}</row>`,
  );
  xmlRows.push(
    `<row r="3" ht="20" customHeight="1">${excelCell("A3", description, 2)}</row>`,
  );
  xmlRows.push(
    `<row r="4" ht="26" customHeight="1">${excelCell("A4", "Catatan: Luas bangunan merupakan estimasi hasil digitasi, sedangkan luas wilayah ditampilkan sebagai informasi pendukung dan bukan acuan luas resmi/yuridis.", 13)}</row>`,
  );
  xmlRows.push('<row r="5" ht="9" customHeight="1"/>');
  xmlRows.push(
    `<row r="6" ht="37" customHeight="1">${headers.map((header, i) => excelCell(excelColumn(i) + "6", header, 3)).join("")}</row>`,
  );
  rows.forEach((row, index) => {
    const excelRow = 7 + index,
      tot = row[0] === "TOTAL";
    const cells = row
      .map((value, i) => {
        const numeric = i > 0 && typeof value === "number";
        const decimal = numeric && i >= headers.length - 3;
        const style = tot
          ? numeric
            ? decimal
              ? 12
              : 11
            : 10
          : numeric
            ? decimal
              ? 6
              : 5
            : 4;
        return excelCell(excelColumn(i) + excelRow, value, style);
      })
      .join("");
    xmlRows.push(
      `<row r="${excelRow}" ht="21" customHeight="1">${cells}</row>`,
    );
  });
  const widths = headers
    .map((head, i) => {
      const width =
        i === 0
          ? 23
          : i === 1
            ? 16
            : i >= headers.length - 3
              ? 27
              : Math.max(17, Math.min(24, head.length + 2));
      return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
    })
    .join("");
  const worksheet =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${lastCol}${Math.max(lastRow, 6)}"/>` +
    `<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A7" sqref="A7"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="18"/><cols>${widths}</cols><sheetData>${xmlRows.join("")}</sheetData>` +
    // Tidak memakai AutoFilter agar kepala tabel benar-benar bersih tanpa ikon dropdown.
    `<mergeCells count="4"><mergeCell ref="A1:${lastCol}1"/><mergeCell ref="A2:${lastCol}2"/><mergeCell ref="A3:${lastCol}3"/><mergeCell ref="A4:${lastCol}4"/></mergeCells>` +
    `<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>` +
    `<pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>` +
    `</worksheet>`;
  const font = (body) =>
    `<font>${body}<name val="Calibri"/><family val="2"/></font>`;
  const fonts = [
    font('<sz val="11"/><color rgb="FF222222"/>'),
    font('<sz val="15"/><b/><color rgb="FF1F1F1F"/>'),
    font('<sz val="10"/><color rgb="FF444444"/>'),
    font('<sz val="10"/><b/><color rgb="FF202020"/>'),
    font('<sz val="11"/><b/><color rgb="FF202020"/>'),
    font('<sz val="10"/><i/><color rgb="FF505050"/>'),
  ].join("");
  const fill = (hex) =>
    `<fill><patternFill patternType="solid"><fgColor rgb="${hex}"/><bgColor indexed="64"/></patternFill></fill>`;
  // Putih pada seluruh baris data; abu-abu sangat lembut hanya di header dan total.
  const fills =
    '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    [
      fill("FFFFFFFF"),
      fill("FFECECEC"),
      fill("FFFFFFFF"),
      fill("FFFFFFFF"),
      fill("FFF3F3F3"),
    ].join("");
  const side = '<color rgb="FF8F8F8F"/>';
  const borders =
    "<border><left/><right/><top/><bottom/><diagonal/></border>" +
    `<border><left style="thin">${side}</left><right style="thin">${side}</right><top style="thin">${side}</top><bottom style="thin">${side}</bottom><diagonal/></border>`;
  const xf = (fontId, fillId, borderId, numFmtId, extra = "") =>
    `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" ${extra}/></xf>`;
  const xfs = [
    xf(0, 2, 0, 0), // normal
    xf(1, 2, 0, 0), // judul
    xf(2, 2, 0, 0), // subjudul
    xf(3, 3, 1, 0, 'wrapText="1" horizontal="center"'), // header kotak abu-abu
    xf(0, 2, 1, 0), // teks data
    xf(0, 2, 1, 1, 'horizontal="right"'), // integer
    xf(0, 2, 1, 164, 'horizontal="right"'), // desimal
    xf(0, 2, 1, 0),
    xf(0, 2, 1, 1, 'horizontal="right"'),
    xf(0, 2, 1, 164, 'horizontal="right"'),
    xf(4, 6, 1, 0), // TOTAL teks
    xf(4, 6, 1, 1, 'horizontal="right"'),
    xf(4, 6, 1, 164, 'horizontal="right"'),
    xf(5, 2, 0, 0, 'wrapText="1"'), // catatan
  ].join("");
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts>` +
    `<fonts count="6">${fonts}</fonts><fills count="7">${fills}</fills><borders count="2">${borders}</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="14">${xfs}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbook =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="Statistik per Wilayah" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const wbRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const files = [
    ["[Content_Types].xml", contentTypes],
    ["_rels/.rels", rootRels],
    ["xl/workbook.xml", workbook],
    ["xl/_rels/workbook.xml.rels", wbRels],
    ["xl/worksheets/sheet1.xml", worksheet],
    ["xl/styles.xml", styles],
  ];
  const blob = zipStore(
    files.map(([name, xml]) => ({ name, bytes: enc.encode(xml) })),
  );
  return new Blob([blob], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
function exportStatisticsExcel() {
  const status = $("xlsxExportStatus");
  status.hidden = false;
  if (!loadedAtap) {
    status.textContent = "GeoJSON bangunan belum terbaca.";
    return;
  }
  try {
    status.textContent = "Membuat workbook Excel...";
    const classes = classNames();
    const headers = [
      "Wilayah",
      "Jumlah objek",
      ...classes.map((c) => "Jumlah " + c),
      "Luas bangunan perkiraan (m²)",
      "Luas wilayah informatif (m²)",
      "Luas wilayah informatif (ha)",
    ];
    const stats = summaryEntries();
    const rows = stats.map((e) => {
      const zone = dusunEntries.get(e.name),
        area = zone ? zoneArea(zone) : null;
      return [
        e.name,
        e.total,
        ...classes.map((c) => e.classes[c] || 0),
        Number(e.area.toFixed(2)),
        area === null ? "" : Number(area.toFixed(2)),
        area === null ? "" : Number((area / 10000).toFixed(2)),
      ];
    });
    const unmapped = analyticalItems().filter(
      (it) => !it.dusun || !allDusunNames().includes(it.dusun),
    );
    if (unmapped.length) {
      const byClass = new Map();
      unmapped.forEach((it) =>
        byClass.set(it.kelas, (byClass.get(it.kelas) || 0) + 1),
      );
      rows.push([
        "Tanpa wilayah",
        unmapped.length,
        ...classes.map((c) => byClass.get(c) || 0),
        Number(unmapped.reduce((sum, it) => sum + it.area, 0).toFixed(2)),
        "",
        "",
      ]);
    }
    const all = analyticalItems();
    rows.push([
      "TOTAL",
      all.length,
      ...classes.map((c) => all.filter((it) => it.kelas === c).length),
      Number(all.reduce((sum, it) => sum + it.area, 0).toFixed(2)),
      "",
      "",
    ]);
    const description = hasAdvancedFilter()
      ? `Filter aktif: Kelas ${advancedFilter.kelas || "semua"}; luas minimum ${advancedFilter.min ?? "—"} m²; maksimum ${advancedFilter.max ?? "—"} m²`
      : "Cakupan: seluruh klasifikasi dan seluruh rentang luas bangunan";
    downloadBlob(
      excelWorkbook(rows, headers, description),
      "Statistik_Bangunan_Hargowilis.xlsx",
    );
    status.textContent = `File Excel berisi ${rows.length} baris data dan ${headers.length} kolom berhasil dibuat.`;
  } catch (error) {
    status.textContent = "Gagal membuat Excel: " + error.message;
    console.error(error);
  }
}
$("exportStatsXlsx").addEventListener("click", exportStatisticsExcel);

// Unduh seluruh layer asli tanpa filter. ZIP dibuat di browser tanpa server/API tambahan.
const ALL_LAYER_FILES = [
  { key: "bangunan", path: PATH_ATAP, name: "atap_bangunan.geojson" },
  { key: "dusun", path: PATH_DUSUN, name: "Batas_Dusun_Hargowilis.geojson" },
  {
    key: "kalurahan",
    path: PATH_KALURAHAN,
    name: "Batas_Kalurahan_Hargowilis.geojson",
  },
];
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function rawLayer(file) {
  const res = await fetch(file.path, { cache: "no-store" });
  if (!res.ok)
    throw new Error(
      `${file.name}: HTTP ${res.status}. Periksa file dalam folder data.`,
    );
  return new Uint8Array(await res.arrayBuffer());
}
function crc32(bytes) {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let j = 0; j < 8; j++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ -1) >>> 0;
}
function zipStore(files) {
  const enc = new TextEncoder(),
    chunks = [],
    central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name),
      data = f.bytes,
      crc = crc32(data);
    const local = new Uint8Array(30 + name.length),
      d = new DataView(local.buffer);
    d.setUint32(0, 0x04034b50, true);
    d.setUint16(4, 20, true);
    d.setUint16(6, 0, true);
    d.setUint16(8, 0, true);
    d.setUint32(14, crc, true);
    d.setUint32(18, data.length, true);
    d.setUint32(22, data.length, true);
    d.setUint16(26, name.length, true);
    local.set(name, 30);
    chunks.push(local, data);
    const cen = new Uint8Array(46 + name.length),
      c = new DataView(cen.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, off, true);
    cen.set(name, 46);
    central.push(cen);
    off += local.length + data.length;
  }
  const centLen = central.reduce((n, b) => n + b.length, 0),
    end = new Uint8Array(22),
    e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, centLen, true);
  e.setUint32(16, off, true);
  return new Blob([...chunks, ...central, end], { type: "application/zip" });
}
document.querySelectorAll("[data-download-layer]").forEach((button) =>
  button.addEventListener("click", async () => {
    const file = ALL_LAYER_FILES.find(
      (f) => f.key === button.dataset.downloadLayer,
    );
    if (!file) return;
    const status = $("downloadStatus");
    status.hidden = false;
    status.textContent = `Menyiapkan ${file.name}...`;
    try {
      const bytes = await rawLayer(file);
      downloadBlob(
        new Blob([bytes], { type: "application/geo+json" }),
        file.name,
      );
      status.textContent = `${file.name} siap diunduh.`;
    } catch (err) {
      status.textContent = err.message;
      console.error(err);
    }
  }),
);
$("downloadAllLayers").addEventListener("click", async () => {
  const status = $("downloadStatus");
  status.hidden = false;
  status.textContent = "Menyiapkan ZIP tiga GeoJSON...";
  try {
    const files = await Promise.all(
      ALL_LAYER_FILES.map(async (f) => ({
        name: f.name,
        bytes: await rawLayer(f),
      })),
    );
    downloadBlob(zipStore(files), "Data_WebGIS_Hargowilis.zip");
    status.textContent = "ZIP tiga layer berhasil disiapkan.";
  } catch (err) {
    status.textContent = err.message;
    console.error(err);
  }
});

// FULLSCREEN PETA.
$("fullscreenBtn").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.querySelector(".mapwrap").requestFullscreen)
      await document.querySelector(".mapwrap").requestFullscreen();
    else alert("Browser ini tidak mendukung fullscreen.");
  } catch (err) {
    console.warn("Fullscreen tidak tersedia:", err);
  }
});
document.addEventListener("fullscreenchange", () => {
  $("fullscreenBtn").textContent = document.fullscreenElement
    ? "⛶ Keluar"
    : "⛶ Fullscreen";
  setTimeout(() => map.invalidateSize(), 120);
});

// EKSPOR GEOMETRI hasil pencarian/filter (bukan citra orthofoto).
$("exportGeojson").addEventListener("click", () => {
  if (!loadedAtap) {
    alert("Data bangunan belum tersedia.");
    return;
  }
  const q = $("searchInput").value.trim().toLocaleLowerCase("id-ID");
  const d = $("dusunFilter").value;
  const features = analyticalItems(d)
    .filter((it) => !q || it.searchText.includes(q))
    .map((it) => it.feature);
  if (!features.length) {
    alert("Tidak ada objek yang cocok dengan filter.");
    return;
  }
  const blob = new Blob(
    [JSON.stringify({ type: "FeatureCollection", features })],
    { type: "application/geo+json" },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "bangunan_hargowilis_hasil_filter.geojson";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

orthofoto.on("tileerror", (evt) => {
  // Missing PNG outside the orthophoto footprint can be normal.
  if (!window._tileWarned) {
    console.warn("Contoh tile PNG yang tidak tersedia:", evt.tile?.src);
    window._tileWarned = true;
  }
});
L.control.scale({ imperial: false, metric: true }).addTo(map);
updateLegend();
boot().catch((err) => {
  console.error("Inisialisasi WebGIS gagal:", err);
  window.WebGISLoading?.set("Peta mengalami kendala; periksa Console (F12)");
  const b = document.getElementById("loadingSkip");
  if (b) b.hidden = false;
});
