(() => {
  "use strict";

  const MAX_FILE_BYTES = 128 * 1024 * 1024;
  const categories = ["Images", "Videos", "Documents", "Audio", "Archives", "Other"];
  const categoryColors = ["#5d9cff", "#a381ff", "#42d5ca", "#ffad72", "#eb78ac", "#8492a8"];
  const categoryIcons = { Images: "▧", Videos: "▷", Documents: "▤", Audio: "♫", Archives: "▣", Other: "◌" };
  const state = { files: [], activities: [], scanning: false, cancel: false, charts: {}, cleanupSelection: new Set(), actualFreed: 0, folderName: "" };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const byId = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtSize = bytes => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / 1024 ** index;
    return `${value.toLocaleString(undefined, { maximumFractionDigits: index ? 1 : 0 })} ${units[index]}`;
  };
  const extension = name => {
    const match = String(name).match(/\.([^.]+)$/);
    return match ? match[1].toLowerCase() : "file";
  };
  const categoryOf = file => {
    const ext = extension(file.name);
    const type = (file.type || "").toLowerCase();
    if (type.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "heic", "avif"].includes(ext)) return "Images";
    if (type.startsWith("video/") || ["mp4", "mov", "mkv", "webm", "avi", "m4v"].includes(ext)) return "Videos";
    if (type.startsWith("audio/") || ["mp3", "wav", "aac", "flac", "ogg", "m4a"].includes(ext)) return "Audio";
    if (["zip", "rar", "7z", "tar", "gz", "bz2"].includes(ext) || type.includes("zip")) return "Archives";
    if (["pdf", "doc", "docx", "txt", "rtf", "odt", "xls", "xlsx", "ppt", "pptx", "csv", "md"].includes(ext) || type.startsWith("text/")) return "Documents";
    return "Other";
  };
  const mimeType = file => file.type || ({
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
    pdf: "application/pdf", txt: "text/plain", mp3: "audio/mpeg", mp4: "video/mp4"
  }[extension(file.name)] || "application/octet-stream");
  const bytesOf = file => file.file.size;
  const scannedFiles = () => state.files.filter(item => !item.removed && item.hash);
  const pendingScanFiles = () => state.files.filter(item => !item.removed && !item.hash);
  const duplicateGroups = () => {
    const sizes = new Map();
    for (const item of scannedFiles()) {
      if (!sizes.has(item.file.size)) sizes.set(item.file.size, []);
      sizes.get(item.file.size).push(item);
    }
    const duplicates = [];
    for (const sizeGroup of sizes.values()) {
      if (sizeGroup.length < 2) continue;
      const hashes = new Map();
      for (const item of sizeGroup) {
        if (!item.hash) continue;
        if (!hashes.has(item.hash)) hashes.set(item.hash, []);
        hashes.get(item.hash).push(item);
      }
      duplicates.push(...[...hashes.values()].filter(group => group.length > 1));
    }
    return duplicates.map(group => group.sort((a, b) => a.file.name.localeCompare(b.file.name)));
  };
  const fingerprintKey = item => `${item.file.size}:${item.hash}`;
  const stats = () => {
    const files = scannedFiles();
    const groups = duplicateGroups();
    const duplicateCopies = groups.reduce((sum, group) => sum + group.length - 1, 0);
    const savings = groups.reduce((sum, group) => sum + group.slice(1).reduce((n, item) => n + bytesOf(item), 0), 0);
    return { files, groups, duplicateCopies, savings, total: files.reduce((sum, item) => sum + bytesOf(item), 0), unique: files.reduce((sum, item) => sum + bytesOf(item), 0) - savings };
  };
  const recordActivity = (title, detail, kind = "normal") => {
    state.activities.unshift({ title, detail, kind, date: new Date() });
    if (state.activities.length > 250) state.activities.length = 250;
  };
  const addActivity = (title, detail, kind = "normal") => {
    recordActivity(title, detail, kind);
    renderActivity();
  };
  const toast = (message, isError = false) => {
    const node = document.createElement("div");
    node.className = `toast${isError ? " error" : ""}`;
    node.textContent = message;
    byId("toastRegion").append(node);
    setTimeout(() => node.remove(), 4400);
  };
  const timeLabel = date => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
  const shortName = name => name.length > 42 ? `${name.slice(0, 20)}…${name.slice(-17)}` : name;
  const glyph = file => extension(file.name).slice(0, 4);
  const fileDescription = item => `${fmtSize(item.file.size)} · ${mimeType(item.file)}`;

  function navigate(page) {
    if (!byId(`page-${page}`)) page = "dashboard";
    $$(".page").forEach(el => el.classList.toggle("active", el.id === `page-${page}`));
    $$(".nav-link").forEach(el => el.classList.toggle("active", el.dataset.page === page));
    const active = $(`.nav-link[data-page="${page}"]`);
    byId("crumb").textContent = active ? active.textContent.trim() : "Dashboard";
    history.replaceState(null, "", `#${page}`);
    $(".sidebar").classList.remove("open");
    renderPage(page);
  }
  function renderPage(page) {
    if (page === "dashboard") renderDashboard();
    if (page === "scan") renderQueue();
    if (page === "duplicates") renderDuplicates();
    if (page === "hashes") renderHashes();
    if (page === "organizer") renderOrganizer();
    if (page === "storage") renderStorage();
    if (page === "large") renderLarge();
    if (page === "cleanup") renderCleanup();
    if (page === "reports") renderReports();
  }
  function renderAll() {
    renderDashboard();
    renderQueue();
    renderDuplicates();
    renderHashes();
    renderOrganizer();
    renderStorage();
    renderLarge();
    renderCleanup();
    renderReports();
  }
  function drawChart(id, type, labels, values, colors, emptyId, legendId) {
    const canvas = byId(id);
    if (!canvas || !window.Chart) {
      if (emptyId) { byId(emptyId).style.display = "grid"; byId(emptyId).textContent = "Charts need an internet connection to load."; }
      return;
    }
    const empty = byId(emptyId);
    const hasData = values.some(v => v > 0);
    empty.style.display = hasData ? "none" : "grid";
    if (state.charts[id]) { state.charts[id].destroy(); delete state.charts[id]; }
    if (!hasData) { if (legendId) byId(legendId).innerHTML = ""; return; }
    state.charts[id] = new Chart(canvas, {
      type,
      data: { labels, datasets: [{ data: values, backgroundColor: colors, borderColor: "#111a2a", borderWidth: 3, borderRadius: type === "bar" ? 5 : 0, hoverOffset: 5 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { backgroundColor: "#1a263b", titleColor: "#fff", bodyColor: "#c5d0e0", borderColor: "#34435c", borderWidth: 1, padding: 9, callbacks: { label: context => `${context.label}: ${id === "countDetailChart" ? context.raw : fmtSize(context.raw)}` } } },
        scales: type === "bar" ? { x: { ticks: { color: "#8794aa", font: { size: 9 } }, grid: { display: false } }, y: { ticks: { color: "#75839a", font: { size: 8 }, callback: value => fmtSize(value) }, grid: { color: "#28344a" }, border: { display: false } } } : {},
        cutout: type === "doughnut" ? "68%" : 0
      }
    });
    if (legendId) byId(legendId).innerHTML = labels.map((label, i) => `<span class="legend-item"><i class="legend-dot" style="background:${colors[i]}"></i>${esc(label)}</span>`).join("");
  }
  function categoryTotals(files) {
    return categories.map(category => files.filter(item => categoryOf(item.file) === category).reduce((sum, item) => sum + bytesOf(item), 0));
  }
  function renderDashboard() {
    const s = stats();
    byId("stat-files").textContent = s.files.length.toLocaleString();
    byId("stat-size").textContent = fmtSize(s.total);
    byId("stat-dupes").textContent = s.duplicateCopies.toLocaleString();
    byId("stat-groups").textContent = s.groups.length.toLocaleString();
    byId("stat-savings").textContent = fmtSize(s.savings);
    byId("stat-unique").textContent = (s.files.length - s.duplicateCopies).toLocaleString();
    drawChart("storageChart", "doughnut", categories, categoryTotals(s.files), categoryColors, "storageChartEmpty", "storageLegend");
    const dupesByType = categories.map(category => s.groups.reduce((sum, group) => sum + group.slice(1).filter(item => categoryOf(item.file) === category).length, 0));
    drawChart("duplicateChart", "doughnut", categories, dupesByType, categoryColors, "duplicateChartEmpty", "duplicateLegend");
    renderActivity();
  }
  function renderActivity() {
    const recent = state.activities.slice(0, 5);
    const all = state.activities;
    const html = list => list.length ? list.map(event => `<div class="activity-row"><span class="activity-mark ${event.kind}">${event.kind === "success" ? "✓" : event.kind === "warning" ? "!" : "·"}</span><div class="activity-copy"><strong>${esc(event.title)}</strong><small>${esc(event.detail)}</small></div><span class="activity-time">${timeLabel(event.date)}</span></div>`).join("") : `<div class="empty-inline">No activity yet. Start a scan to see events here.</div>`;
    byId("recentActivity").innerHTML = html(recent);
    byId("activityLog").innerHTML = html(all);
  }
  function makeItem(file, extras = {}) {
    return { id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, file, hash: null, status: "Queued", error: "", removed: false, handle: null, rootHandle: null, relativePath: file.webkitRelativePath || file.name, ...extras };
  }
  function addFiles(fileList, options = {}) {
    const incoming = [...fileList];
    if (!incoming.length) return;
    for (const file of incoming) {
      const item = file.file ? file : makeItem(file);
      state.files.push(item);
      recordActivity("File added to scan", `${item.file.name} · ${fmtSize(item.file.size)}`);
    }
    renderActivity();
    if (options.folderName) state.folderName = options.folderName;
    else if (incoming.some(file => file.webkitRelativePath)) state.folderName = incoming[0].webkitRelativePath.split("/")[0];
    renderQueue();
    renderAll();
    toast(`${incoming.length} file${incoming.length === 1 ? "" : "s"} added to the scan queue.`);
  }
  function renderFolderSummary() {
    const summary = byId("folderSummary");
    if (!state.folderName) {
      summary.hidden = true;
      summary.textContent = "";
      return;
    }
    const folderFiles = state.files.filter(item => !item.removed && (item.rootHandle || item.relativePath.includes("/")));
    summary.hidden = false;
    summary.innerHTML = `<span>▣</span><div><strong>Folder: ${esc(state.folderName)}</strong><small>${folderFiles.length} file${folderFiles.length === 1 ? "" : "s"} detected, including nested contents where supported</small></div>`;
  }
  function renderQueue() {
    const queue = state.files;
    byId("queueCount").textContent = queue.length;
    byId("startScan").disabled = state.scanning || pendingScanFiles().length === 0;
    byId("cancelScan").disabled = !state.scanning;
    byId("clearQueue").disabled = state.scanning || queue.length === 0;
    byId("queueList").innerHTML = queue.length ? queue.map(item => `<div class="queue-row"><span class="file-glyph">${esc(glyph(item.file))}</span><div><div class="file-name" title="${esc(item.file.name)}">${esc(item.file.name)}</div><div class="file-sub">${esc(fileDescription(item))}${item.relativePath && item.relativePath !== item.file.name ? ` · ${esc(item.relativePath)}` : ""}</div></div><span class="queue-status ${item.hash ? "done" : item.status === "Error" || item.error ? "error" : ""}">${item.hash ? "SHA-256 ready" : esc(item.error || item.status)}</span><button class="remove-row" data-remove="${esc(item.id)}" aria-label="Remove ${esc(item.file.name)}">×</button></div>`).join("") : `<div class="empty-state"><span>▤</span><strong>Your file list is empty</strong><p>Select files, a folder, or drop files above.</p></div>`;
    renderFolderSummary();
  }
  async function hashFile(file) {
    if (!window.crypto || !crypto.subtle) throw new Error("Web Crypto is unavailable. Use a secure browser context (HTTPS or localhost).");
    if (file.size > MAX_FILE_BYTES) throw new Error("File exceeds the 128 MiB safe hashing limit.");
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  }
  async function startScan() {
    if (state.scanning) return;
    const pending = pendingScanFiles();
    if (!pending.length) return;
    state.scanning = true;
    state.cancel = false;
    byId("startScan").disabled = true;
    byId("cancelScan").disabled = false;
    addActivity("Scanning started", `${pending.length} file${pending.length === 1 ? "" : "s"} queued`);
    let completed = 0;
    for (const item of pending) {
      if (state.cancel) break;
      item.status = "Hashing with SHA-256";
      item.error = "";
      renderQueue();
      byId("scanStatus").textContent = `Hashing ${shortName(item.file.name)}`;
      try {
        item.hash = await hashFile(item.file);
        item.status = "Hashed";
        addActivity("SHA-256 generated", `${item.file.name} · ${item.hash.slice(0, 16)}…`, "success");
        const group = scannedFiles().filter(other => other.file.size === item.file.size && other.hash === item.hash);
        if (group.length === 2) addActivity("Exact duplicate detected", `${group.map(other => other.file.name).join(" and ")}`, "warning");
      } catch (error) {
        item.status = "Error";
        item.error = error.message || "Hashing failed";
        addActivity("Hashing failed", `${item.file.name} · ${item.error}`, "warning");
      }
      completed++;
      byId("progressBar").style.width = `${Math.round(completed / pending.length * 100)}%`;
      byId("progressText").textContent = `${Math.round(completed / pending.length * 100)}%`;
      renderAll();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    state.scanning = false;
    byId("scanStatus").textContent = state.cancel ? `Scan cancelled · ${completed} file${completed === 1 ? "" : "s"} processed` : `Scan complete · ${completed} file${completed === 1 ? "" : "s"} processed`;
    byId("cancelScan").disabled = true;
    const categorized = categories.map(category => {
      const count = scannedFiles().filter(item => categoryOf(item.file) === category).length;
      return count ? `${category}: ${count}` : "";
    }).filter(Boolean);
    if (categorized.length) addActivity("Files categorized", categorized.join(" · "), "success");
    renderAll();
    if (state.cancel) toast("Scan cancelled. Completed hashes are kept; remaining files are still queued.");
    else toast("Scan complete. Duplicate groups are based on matching SHA-256 hashes.");
  }
  function selectOptions(selector, values, firstLabel) {
    const select = byId(selector);
    const previous = select.value;
    select.innerHTML = `<option value="">${firstLabel}</option>${values.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
    if (values.includes(previous)) select.value = previous;
  }
  function renderDuplicates() {
    const s = stats();
    const search = byId("duplicateSearch").value.trim().toLowerCase();
    const type = byId("duplicateTypeFilter").value;
    const sort = byId("duplicateSort").value;
    const typeOptions = [...new Set(s.files.map(item => extension(item.file.name)))].sort();
    selectOptions("duplicateTypeFilter", typeOptions, "All file types");
    if (type && typeOptions.includes(type)) byId("duplicateTypeFilter").value = type;
    let groups = s.groups.filter(group => {
      const byType = !type || group.some(item => extension(item.file.name) === type);
      const bySearch = !search || group.some(item => `${item.file.name} ${item.hash} ${item.relativePath}`.toLowerCase().includes(search));
      return byType && bySearch;
    });
    groups.sort((a, b) => sort === "size-asc" ? bytesOf(a[0]) - bytesOf(b[0]) : sort === "name" ? a[0].file.name.localeCompare(b[0].file.name) : sort === "date" ? (b[0].file.lastModified || 0) - (a[0].file.lastModified || 0) : bytesOf(b[0]) - bytesOf(a[0]));
    byId("duplicateSummary").textContent = `${groups.length} group${groups.length === 1 ? "" : "s"} · ${s.duplicateCopies} extra copies`;
    const html = groups.map((group, index) => {
      const checked = group.some(item => state.cleanupSelection.has(item.id));
      const id = `duplicate-${index}`;
      return `<article class="group-card" id="${id}"><div class="group-head" data-collapse="${id}"><span class="group-number">${String(index + 1).padStart(2, "0")}</span><div class="group-title"><strong>${esc(group[0].file.name)}</strong><small>${group.length} files · ${esc(categoryOf(group[0].file))} · ${fmtSize(bytesOf(group[0]))} each</small></div><span class="group-size">${fmtSize(bytesOf(group[0]) * (group.length - 1))} extra</span><span class="copies-badge">${group.length} copies</span><span class="group-chevron">⌄</span></div><div class="group-body"><div class="group-hash">SHA-256 · ${esc(group[0].hash)}</div><button class="group-select-all" data-select-group="${esc(fingerprintKey(group[0]))}">${checked ? "Group has selected copies" : "Select copies for cleanup"}</button>${group.map(item => `<div class="duplicate-file"><input class="file-select cleanup-checkbox" type="checkbox" data-cleanup="${esc(item.id)}" ${state.cleanupSelection.has(item.id) ? "checked" : ""} aria-label="Select ${esc(item.file.name)} for cleanup"><span class="file-glyph">${esc(glyph(item.file))}</span><div><div class="file-name" title="${esc(item.file.name)}">${esc(item.file.name)}</div><div class="file-sub">${esc(mimeType(item.file))} · ${fmtSize(bytesOf(item))}</div></div><span class="file-location" title="${esc(item.relativePath)}">${esc(item.relativePath || "Location not available")}</span><button class="row-action" data-preview="${esc(item.id)}">Preview</button></div>`).join("")}</div></article>`;
    }).join("");
    byId("duplicateGroups").innerHTML = html || `<div class="panel empty-state"><span>⧉</span><strong>${s.groups.length ? "No matching groups" : "No exact duplicates found"}</strong><p>${s.groups.length ? "Try a different search or file type." : "Scan files to look for matching SHA-256 fingerprints."}</p></div>`;
    renderSimilarNames(s.files);
    $$("#duplicateGroups .cleanup-checkbox").forEach(input => input.addEventListener("change", () => {
      if (input.checked) state.cleanupSelection.add(input.dataset.cleanup);
      else state.cleanupSelection.delete(input.dataset.cleanup);
      renderCleanup();
    }));
  }
  function normalizedFilename(name) {
    return String(name).toLowerCase().replace(/\.[^.]+$/, "").replace(/(?:[_\s.-](?:copy|final|final\d*|duplicate|dup|backup|old|new|v\d+|\(\d+\)))+$/g, "").replace(/[_\s.-]+/g, " ").trim();
  }
  function renderSimilarNames(files) {
    const groups = new Map();
    for (const item of files) {
      const normalized = normalizedFilename(item.file.name);
      if (normalized.length < 3) continue;
      groups.set(normalized, [...(groups.get(normalized) || []), item]);
    }
    const matches = [...groups.entries()].filter(([, group]) => group.length > 1);
    byId("similarNames").innerHTML = matches.length ? matches.map(([name, group]) => {
      const hashesMatch = group.every(item => item.hash === group[0].hash);
      return `<article class="group-card"><div class="group-head"><span class="group-number">≈</span><div class="group-title"><strong>${esc(name)}</strong><small>${group.length} filenames share a normalized name</small></div><span class="copies-badge">${hashesMatch ? "Same content" : "Names only"}</span></div><div class="group-body">${group.map(item => `<div class="duplicate-file"><span class="file-glyph">${esc(glyph(item.file))}</span><div><div class="file-name">${esc(item.file.name)}</div><div class="file-sub">${fmtSize(bytesOf(item))} · ${hashesMatch ? "SHA-256 matches" : "Different or unverified SHA-256"}</div></div><span class="file-location">${esc(item.relativePath)}</span><button class="row-action" data-preview="${esc(item.id)}">Preview</button></div>`).join("")}</div></article>`;
    }).join("") : `<div class="panel empty-state"><span>≈</span><strong>No similar filenames found</strong><p>Scanned names like “report”, “report_copy”, or “report_final” will appear here. This check is separate from hash matches.</p></div>`;
  }
  function renderHashes() {
    const files = scannedFiles();
    const hashed = files.filter(item => item.hash);
    const previousA = byId("compareA").value;
    const previousB = byId("compareB").value;
    const options = hashed.map(item => `<option value="${esc(item.id)}">${esc(item.file.name)} · ${fmtSize(bytesOf(item))}</option>`).join("");
    byId("compareA").innerHTML = `<option value="">Choose first file</option>${options}`;
    byId("compareB").innerHTML = `<option value="">Choose second file</option>${options}`;
    if (hashed.some(item => item.id === previousA)) byId("compareA").value = previousA;
    if (hashed.some(item => item.id === previousB)) byId("compareB").value = previousB;
    byId("hashList").innerHTML = files.length ? files.map(item => {
      const isDupe = duplicateGroups().some(group => group.some(file => file.id === item.id));
      const stateLabel = isDupe ? "Exact duplicate" : "Unique content";
      const fingerprint = item.hash;
      return `<article class="hash-card"><div class="hash-card-top"><div><strong>${esc(item.file.name)}</strong><br><small>${fmtSize(bytesOf(item))} · ${esc(mimeType(item.file))} · ${esc(categoryOf(item.file))}</small></div><span class="hash-state">${esc(stateLabel)}</span></div><div class="hash-value">${esc(fingerprint)}</div></article>`;
    }).join("") : `<div class="panel empty-state"><span>⌘</span><strong>No hashes generated yet</strong><p>Scan files to see their full SHA-256 fingerprints.</p></div>`;
  }
  function renderOrganizer() {
    const files = scannedFiles();
    const activeCategory = byId("organizerCategory").value;
    const search = byId("organizerSearch").value.trim().toLowerCase();
    selectOptions("organizerCategory", categories, "All categories");
    if (categories.includes(activeCategory)) byId("organizerCategory").value = activeCategory;
    const category = byId("organizerCategory").value;
    const sort = byId("organizerSort").value;
    const counts = categories.map(name => ({ name, count: files.filter(item => categoryOf(item.file) === name).length, size: files.filter(item => categoryOf(item.file) === name).reduce((sum, item) => sum + bytesOf(item), 0) }));
    byId("categoryTiles").innerHTML = counts.map(c => `<button class="category-tile ${category === c.name ? "selected" : ""}" data-category="${esc(c.name)}"><span>${categoryIcons[c.name]}</span><strong>${c.name}</strong><small>${c.count} files · ${fmtSize(c.size)}</small></button>`).join("");
    let visible = files.filter(item => (!category || categoryOf(item.file) === category) && (!search || `${item.file.name} ${mimeType(item.file)}`.toLowerCase().includes(search)));
    visible.sort((a, b) => sort === "size-desc" ? bytesOf(b) - bytesOf(a) : sort === "type" ? extension(a.file.name).localeCompare(extension(b.file.name)) : sort === "date" ? (b.file.lastModified || 0) - (a.file.lastModified || 0) : a.file.name.localeCompare(b.file.name));
    const rows = visible.map(item => `<tr><td class="filename-cell" title="${esc(item.file.name)}">${esc(item.file.name)}</td><td><span class="category-tag">${esc(categoryOf(item.file))}</span></td><td>${esc(extension(item.file.name).toUpperCase())}</td><td>${fmtSize(bytesOf(item))}</td><td><span class="status-tag ${duplicateGroups().some(group => group.some(f => f.id === item.id)) ? "duplicate" : ""}">${duplicateGroups().some(group => group.some(f => f.id === item.id)) ? "Duplicate" : "Unique"}</span></td><td><button class="row-action" data-preview="${esc(item.id)}">Preview</button></td></tr>`).join("");
    byId("organizerRows").innerHTML = rows;
    byId("organizerEmpty").style.display = visible.length ? "none" : "flex";
    byId("organizerCount").textContent = `${visible.length} file${visible.length === 1 ? "" : "s"}`;
  }
  function renderStorage() {
    const s = stats();
    byId("storageTotal").textContent = fmtSize(s.total);
    byId("storageUnique").textContent = fmtSize(s.unique);
    byId("storageOverhead").textContent = fmtSize(s.savings);
    byId("storageSavings").textContent = fmtSize(s.savings);
    drawChart("storageDetailChart", "doughnut", categories, categoryTotals(s.files), categoryColors, "storageDetailEmpty");
    drawChart("countDetailChart", "bar", categories, categories.map(c => s.files.filter(item => categoryOf(item.file) === c).length), categoryColors, "countDetailEmpty");
    const largest = [...s.files].sort((a, b) => bytesOf(b) - bytesOf(a)).slice(0, 5);
    byId("storageLargest").innerHTML = largest.length ? largest.map((item, i) => `<div class="compact-row"><span class="compact-rank">${i + 1}</span><div class="compact-info"><strong>${esc(item.file.name)}</strong><small>${esc(categoryOf(item.file))}</small></div><span class="compact-size">${fmtSize(bytesOf(item))}</span></div>`).join("") : `<div class="empty-inline">No scanned files yet.</div>`;
    const largestGroups = [...s.groups].sort((a, b) => bytesOf(b[0]) * (b.length - 1) - bytesOf(a[0]) * (a.length - 1)).slice(0, 5);
    byId("storageGroups").innerHTML = largestGroups.length ? largestGroups.map((group, i) => `<div class="compact-row"><span class="compact-rank">${i + 1}</span><div class="compact-info"><strong>${esc(group[0].file.name)}</strong><small>${group.length} copies · ${esc(categoryOf(group[0].file))}</small></div><span class="compact-size">${fmtSize(bytesOf(group[0]) * (group.length - 1))}</span></div>`).join("") : `<div class="empty-inline">No duplicate groups to show.</div>`;
  }
  function renderLarge() {
    const files = scannedFiles();
    const category = byId("largeCategory").value;
    const search = byId("largeSearch").value.trim().toLowerCase();
    selectOptions("largeCategory", categories, "All categories");
    if (categories.includes(category)) byId("largeCategory").value = category;
    let visible = files.filter(item => (!category || categoryOf(item.file) === category) && (!search || item.file.name.toLowerCase().includes(search)));
    visible.sort((a, b) => byId("largeSort").value === "size-asc" ? bytesOf(a) - bytesOf(b) : bytesOf(b) - bytesOf(a));
    byId("largeCount").textContent = `${visible.length} file${visible.length === 1 ? "" : "s"}`;
    byId("largeList").innerHTML = visible.length ? visible.map((item, i) => `<div class="large-row"><span class="large-rank">${String(i + 1).padStart(2, "0")}</span><div><div class="file-name" title="${esc(item.file.name)}">${esc(item.file.name)}</div><div class="file-sub">${esc(mimeType(item.file))}</div></div><span class="large-category">${esc(categoryOf(item.file))}</span><strong class="large-size">${fmtSize(bytesOf(item))}</strong><button class="row-action" data-preview="${esc(item.id)}" aria-label="Preview ${esc(item.file.name)}">↗</button></div>`).join("") : `<div class="panel empty-state"><span>↗</span><strong>No scanned files yet</strong><p>Scan some files to find the largest ones.</p></div>`;
  }
  function renderCleanup() {
    const groups = duplicateGroups();
    const eligible = new Set(groups.flatMap(group => group.map(item => item.id)));
    for (const id of [...state.cleanupSelection]) if (!eligible.has(id)) state.cleanupSelection.delete(id);
    let selected = state.files.filter(item => state.cleanupSelection.has(item.id));
    const byHash = new Map();
    selected.forEach(item => byHash.set(fingerprintKey(item), [...(byHash.get(fingerprintKey(item)) || []), item]));
    let savings = 0;
    for (const [hash, items] of byHash) {
      const group = groups.find(g => fingerprintKey(g[0]) === hash);
      if (group && items.length >= group.length) savings += group.slice(1).reduce((n, item) => n + bytesOf(item), 0);
      else savings += items.reduce((n, item) => n + bytesOf(item), 0);
    }
    byId("cleanupSelectionCount").textContent = `${selected.length} file${selected.length === 1 ? "" : "s"} selected`;
    byId("cleanupSavings").textContent = `${fmtSize(savings)} potential savings`;
    byId("confirmCleanup").disabled = selected.length === 0 || state.scanning;
    byId("downloadSelectedZip").disabled = selected.length === 0 || state.scanning;
    byId("cleanupGroups").innerHTML = groups.length ? groups.map((group, index) => {
      const checkedCount = group.filter(item => state.cleanupSelection.has(item.id)).length;
      return `<article class="cleanup-group"><div class="cleanup-group-title"><strong>Group ${String(index + 1).padStart(2, "0")} · ${esc(group[0].file.name)}</strong><span>${fmtSize(bytesOf(group[0]))} each · ${checkedCount} selected</span></div>${group.map(item => {
        return `<div class="cleanup-copy"><input type="checkbox" class="cleanup-checkbox" data-cleanup="${esc(item.id)}" ${state.cleanupSelection.has(item.id) ? "checked" : ""} aria-label="Select ${esc(item.file.name)}"><span class="file-glyph">${esc(glyph(item.file))}</span><div><div class="file-name">${esc(item.file.name)}</div><div class="file-sub">${esc(item.relativePath)} · ${fmtSize(bytesOf(item))}</div></div><span class="keep-label ${state.cleanupSelection.has(item.id) ? "hidden" : ""}">KEEP COPY</span></div>`;
      }).join("")}</article>`;
    }).join("") : `<div class="panel empty-state"><span>✳</span><strong>No duplicate copies to clean up</strong><p>Run a scan to identify exact duplicate groups.</p></div>`;
    $$("#cleanupGroups .cleanup-checkbox").forEach(input => input.addEventListener("change", () => {
      if (input.checked) state.cleanupSelection.add(input.dataset.cleanup);
      else state.cleanupSelection.delete(input.dataset.cleanup);
      renderCleanup();
    }));
  }
  function renderReports() {
    const s = stats();
    byId("reportFileCount").textContent = s.files.length.toLocaleString();
    byId("reportSavings").textContent = fmtSize(s.savings);
  }
  function findItem(id) { return state.files.find(item => item.id === id); }
  function showPreview(id) {
    const item = findItem(id);
    if (!item) return;
    byId("previewTitle").textContent = item.file.name;
    byId("previewMeta").textContent = `${fmtSize(item.file.size)} · ${mimeType(item.file)} · ${item.hash ? `SHA-256 ${item.hash}` : "Not hashed"}`;
    const body = byId("previewBody");
    body.replaceChildren();
    const ext = extension(item.file.name);
    const blob = item.file;
    const url = URL.createObjectURL(blob);
    let element;
    if (categoryOf(item.file) === "Images") { element = document.createElement("img"); element.src = url; element.alt = item.file.name; }
    else if (categoryOf(item.file) === "Videos") { element = document.createElement("video"); element.src = url; element.controls = true; }
    else if (categoryOf(item.file) === "Audio") { element = document.createElement("audio"); element.src = url; element.controls = true; }
    else if (ext === "pdf" && navigator.pdfViewerEnabled !== false) { element = document.createElement("iframe"); element.src = url; element.title = item.file.name; }
    else if (["txt", "md", "csv", "json", "log"].includes(ext) || (item.file.type || "").startsWith("text/")) {
      element = document.createElement("pre");
      blob.text().then(text => { element.textContent = text.length > 500000 ? `${text.slice(0, 500000)}\n\n[Preview truncated at 500,000 characters]` : text; });
    } else {
      element = document.createElement("div");
      element.className = "preview-unsupported";
      element.textContent = "A preview is not available for this file type. Your original file is unchanged.";
    }
    body.append(element);
    byId("previewDialog").showModal();
    byId("previewDialog").dataset.url = url;
  }
  function compareHashes() {
    const a = findItem(byId("compareA").value);
    const b = findItem(byId("compareB").value);
    const result = byId("compareResult");
    if (!a || !b) { result.className = "compare-result different"; result.textContent = "Select two files with generated hashes to compare."; return; }
    if (a.id === b.id) { result.className = "compare-result different"; result.textContent = "Choose two different files to compare."; return; }
    const same = a.hash === b.hash && a.file.size === b.file.size;
    result.className = `compare-result ${same ? "match" : "different"}`;
    result.textContent = same ? "EXACT DUPLICATE DETECTED. Both files have the same complete SHA-256 hash and file size." : "DIFFERENT FILE CONTENTS. The files have different SHA-256 hashes or sizes.";
  }
  function selectedCleanupItems() { return state.files.filter(item => state.cleanupSelection.has(item.id)); }
  async function createZip(items, filename = "filewise-selected-files.zip") {
    if (!window.JSZip) throw new Error("The ZIP library could not load. Connect to the internet and reload, or use a browser with JSZip available.");
    const zip = new JSZip();
    const usedPaths = new Set();
    items.forEach(item => {
      let path = item.relativePath || item.file.name;
      if (usedPaths.has(path)) {
        const dot = path.lastIndexOf(".");
        const base = dot > path.lastIndexOf("/") ? path.slice(0, dot) : path;
        const suffix = dot > path.lastIndexOf("/") ? path.slice(dot) : "";
        let copy = 2;
        while (usedPaths.has(`${base}_copy${copy}${suffix}`)) copy++;
        path = `${base}_copy${copy}${suffix}`;
      }
      usedPaths.add(path);
      zip.file(path, item.file);
    });
    const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 5 } });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function cleanupPlan() {
    const selected = selectedCleanupItems();
    const selectedByHash = new Map();
    selected.forEach(item => selectedByHash.set(fingerprintKey(item), [...(selectedByHash.get(fingerprintKey(item)) || []), item]));
    const invalid = [...selectedByHash].filter(([hash, items]) => {
      const group = duplicateGroups().find(g => fingerprintKey(g[0]) === hash);
      return !group || items.length >= group.length;
    });
    const deletable = selected.filter(item => item.rootHandle && item.relativePath);
    return { selected, invalid, deletable, downloadable: selected };
  }
  function openCleanupReview() {
    const plan = cleanupPlan();
    if (!plan.selected.length) return;
    if (plan.invalid.length) {
      toast("Keep at least one unselected copy in every duplicate group.", true);
      return;
    }
    const unremovable = plan.selected.length - plan.deletable.length;
    const body = byId("cleanupDialogBody");
    body.innerHTML = `<div class="confirm-summary"><strong>${plan.selected.length} selected file${plan.selected.length === 1 ? "" : "s"}</strong><br>${fmtSize(plan.selected.reduce((sum, item) => sum + bytesOf(item), 0))} selected · ${plan.deletable.length} eligible for folder-permission deletion${unremovable ? ` · ${unremovable} upload/unsupported file${unremovable === 1 ? "" : "s"} cannot be deleted here` : ""}</div><p class="confirm-note">To continue, grant write access to the selected folder when prompted. A failed or denied deletion is not counted as freed space. You can download selected files as a ZIP from the cleanup center instead.</p>`;
    byId("doCleanup").disabled = plan.deletable.length === 0;
    byId("doCleanup").textContent = plan.deletable.length ? "Confirm and delete" : "Deletion unavailable";
    byId("cleanupDialog").showModal();
  }
  async function executeCleanup() {
    const plan = cleanupPlan();
    if (plan.invalid.length || !plan.deletable.length) { toast("No selected files are eligible for safe deletion.", true); return; }
    const roots = [...new Set(plan.deletable.map(item => item.rootHandle))];
    const confirmButton = byId("doCleanup");
    confirmButton.disabled = true;
    let removed = 0;
    let freed = 0;
    addActivity("Cleanup confirmed", `${plan.selected.length} selected file${plan.selected.length === 1 ? "" : "s"} · ${fmtSize(plan.selected.reduce((sum, item) => sum + bytesOf(item), 0))} selected`, "warning");
    try {
      for (const root of roots) {
        const permission = await root.requestPermission({ mode: "readwrite" });
        if (permission !== "granted") throw new Error("Folder write permission was not granted. No files in that folder were removed.");
      }
      for (const root of roots) {
        const rootItems = plan.deletable.filter(item => item.rootHandle === root);
        for (const item of rootItems) {
          try {
            await removeEntryAtPath(root, item.relativePath);
            item.removed = true;
            removed++;
            freed += bytesOf(item);
            state.actualFreed += bytesOf(item);
            state.cleanupSelection.delete(item.id);
          } catch (error) {
            addActivity("Cleanup deletion failed", `${item.file.name} · ${error.message || "Permission or file-system error"}`, "warning");
          }
        }
      }
      byId("cleanupDialog").close();
      renderAll();
      addActivity("Cleanup completed", `${removed} file${removed === 1 ? "" : "s"} deleted · ${fmtSize(freed)} logical file bytes removed`, "success");
      if (removed) toast(`${removed} file${removed === 1 ? "" : "s"} deleted successfully. Removed file bytes: ${fmtSize(freed)}.`);
      else toast("No files were deleted. No storage is reported as freed.", true);
    } catch (error) {
      if (removed) {
        byId("cleanupDialog").close();
        renderAll();
        toast(`${removed} file${removed === 1 ? "" : "s"} deleted before cleanup stopped. Reported freed: ${fmtSize(freed)}.`, true);
        addActivity("Cleanup partially completed", `${removed} file${removed === 1 ? "" : "s"} deleted · ${fmtSize(freed)} logical file bytes removed · ${error.message || "Some deletions failed"}`, "warning");
      } else {
        toast(error.message || "Cleanup was not completed.", true);
        addActivity("Cleanup not completed", error.message || "Permission or file-system error", "warning");
      }
    } finally { confirmButton.disabled = false; }
  }
  async function removeEntryAtPath(root, path) {
    const parts = path.split("/").filter(Boolean);
    if (!parts.length) throw new Error("Invalid file path.");
    let parent = root;
    for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part);
    await parent.removeEntry(parts[parts.length - 1]);
  }
  async function downloadPdfReport() {
    const s = stats();
    const date = new Date();
    if (!window.jspdf || !window.jspdf.jsPDF) {
      toast("PDF library unavailable. Connect to the internet and reload to download the PDF report.", true);
      return;
    }
    const doc = new window.jspdf.jsPDF();
    const margin = 16;
    let y = 20;
    doc.setFillColor(12, 19, 34); doc.rect(0, 0, 210, 297, "F");
    doc.setTextColor(112, 174, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("FILEWISE · LOCAL STORAGE REPORT", margin, y);
    y += 14; doc.setTextColor(242, 246, 255); doc.setFontSize(21); doc.text("Scan summary", margin, y);
    y += 9; doc.setTextColor(158, 173, 195); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(`Generated ${date.toLocaleString()}`, margin, y);
    y += 15; doc.setDrawColor(49, 65, 91); doc.line(margin, y, 194, y); y += 10;
    const rows = [
      ["Files scanned", String(s.files.length)],
      ["Unique files", String(s.files.length - s.duplicateCopies)],
      ["Duplicate groups found", String(s.groups.length)],
      ["Extra duplicate copies", String(s.duplicateCopies)],
      ["Potential storage savings", fmtSize(s.savings)],
      ["File bytes successfully removed (logical)", fmtSize(state.actualFreed)]
    ];
    for (const [label, value] of rows) {
      doc.setTextColor(161, 175, 197); doc.text(label, margin, y);
      doc.setTextColor(239, 244, 252); doc.setFont("helvetica", "bold"); doc.text(value, 194, y, { align: "right" });
      doc.setFont("helvetica", "normal"); y += 9;
    }
    y += 6; doc.setTextColor(112, 174, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("File-type breakdown", margin, y); y += 9;
    for (const category of categories) {
      const selected = s.files.filter(item => categoryOf(item.file) === category);
      if (!selected.length) continue;
      doc.setTextColor(161, 175, 197); doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      doc.text(`${category} · ${selected.length} file${selected.length === 1 ? "" : "s"} · ${fmtSize(selected.reduce((n, item) => n + bytesOf(item), 0))}`, margin, y);
      y += 8;
    }
    y += 7; doc.setDrawColor(49, 65, 91); doc.line(margin, y, 194, y); y += 9;
    doc.setTextColor(132, 150, 176); doc.setFontSize(8);
    const note = doc.splitTextToSize("Potential savings are estimates based on extra exact-match copies; they are not actual space freed. The removed-file byte total uses original logical file sizes after successful permitted deletion; actual available disk space may differ due to filesystem and storage-device behavior. Files are scanned locally.", 178);
    doc.text(note, margin, y);
    doc.save("filewise-cleanup-report.pdf");
    addActivity("PDF report downloaded", `${s.files.length} files · ${fmtSize(s.savings)} potential savings`, "success");
    toast("Cleanup report downloaded.");
  }
  async function collectDirectoryHandle(directory, rootHandle, prefix, output, failures) {
    for await (const [name, handle] of directory.entries()) {
      const path = prefix ? `${prefix}/${name}` : name;
      try {
        if (handle.kind === "directory") await collectDirectoryHandle(handle, rootHandle, path, output, failures);
        else {
          const file = await handle.getFile();
          output.push(makeItem(file, { handle, rootHandle, relativePath: path }));
        }
      } catch (error) {
        failures.push(`${path}: ${error.message || "Access denied"}`);
      }
    }
  }
  async function collectDroppedHandle(handle, output, failures) {
    if (handle.kind === "directory") {
      await collectDirectoryHandle(handle, handle, "", output, failures);
      return handle.name;
    }
    const file = await handle.getFile();
    output.push(makeItem(file));
    return "";
  }
  function readWebkitFile(entry) {
    return new Promise((resolve, reject) => entry.file(resolve, () => reject(new Error(`Could not read ${entry.name}`))));
  }
  async function collectWebkitEntry(entry, output, failures) {
    if (entry.isFile) {
      try {
        const file = await readWebkitFile(entry);
        output.push(makeItem(file, { relativePath: entry.fullPath.replace(/^\/+/, "") }));
      } catch (error) { failures.push(error.message); }
      return "";
    }
    if (!entry.isDirectory) return "";
    const rootName = entry.name;
    const reader = entry.createReader();
    let entries;
    do {
      try {
        entries = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      } catch (error) {
        failures.push(`${entry.name}: ${error.message || "Could not read folder"}`);
        return rootName;
      }
      for (const child of entries) await collectWebkitEntry(child, output, failures);
    } while (entries.length);
    return rootName;
  }
  async function handleDrop(event) {
    event.preventDefault();
    const output = [];
    const failures = [];
    const folderNames = new Set();
    const items = [...(event.dataTransfer.items || [])].filter(item => item.kind === "file");
    if (!items.length) {
      const dropped = [...(event.dataTransfer.files || [])];
      if (dropped.length) {
        addFiles(dropped);
        navigate("scan");
      } else toast("This browser did not provide access to the dropped files or folder. Try Select Files or Select Folder.", true);
      return;
    }
    const descriptors = items.map(item => ({
      handlePromise: typeof item.getAsFileSystemHandle === "function" ? item.getAsFileSystemHandle() : null,
      entry: typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null,
      file: item.getAsFile()
    }));
    for (const descriptor of descriptors) {
      try {
        let handleError = "";
        if (descriptor.handlePromise) {
          let handle = null;
          try { handle = await descriptor.handlePromise; }
          catch (error) { handleError = error.message || "Folder access was denied"; }
          if (handle) {
            const name = await collectDroppedHandle(handle, output, failures);
            if (name) folderNames.add(name);
            continue;
          }
        }
        if (descriptor.entry) {
          const name = await collectWebkitEntry(descriptor.entry, output, failures);
          if (name) folderNames.add(name);
          continue;
        }
        if (descriptor.file) {
          output.push(makeItem(descriptor.file));
          continue;
        }
        failures.push(handleError || "Browser did not provide access to this dropped item");
      } catch (error) { failures.push(error.message || "Could not access a dropped item"); }
    }
    if (output.length) {
      addFiles(output, { folderName: [...folderNames].join(", ") });
      navigate("scan");
    }
    if (failures.length) toast(`Some dropped items could not be read: ${failures.slice(0, 3).join("; ")}`, true);
    else if (!output.length) toast("No readable files were found in the dropped items.", true);
  }
  function attachDropzone(dropzone) {
    dropzone.addEventListener("dragover", event => { event.preventDefault(); dropzone.classList.add("drag-over"); });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag-over"));
    dropzone.addEventListener("drop", event => {
      dropzone.classList.remove("drag-over");
      handleDrop(event).catch(error => toast(`Could not read dropped items: ${error.message || "Access failed"}`, true));
    });
  }
  async function pickDirectory() {
    if (state.scanning) {
      toast("Wait for the current scan to finish before adding another folder.", true);
      return;
    }
    if (window.showDirectoryPicker) {
      try {
        const root = await window.showDirectoryPicker({ mode: "read" });
        const output = [];
        const failures = [];
        await collectDirectoryHandle(root, root, "", output, failures);
        state.folderName = root.name;
        if (output.length) {
          addFiles(output, { folderName: root.name });
          addActivity("Folder added to scan", `${root.name} · ${output.length} file${output.length === 1 ? "" : "s"}`);
        } else {
          renderQueue();
          toast(failures.length ? `Could not read files in “${root.name}”: ${failures.slice(0, 3).join("; ")}` : `No files found inside “${root.name}”.`);
        }
        navigate("scan");
        if (failures.length) toast(`Some folder contents could not be read: ${failures.slice(0, 3).join("; ")}`, true);
      } catch (error) {
        if (error.name !== "AbortError") toast(`Could not read the selected folder: ${error.message}`, true);
      }
    } else {
      const input = byId("folderInput");
      if (!("webkitdirectory" in input)) {
        toast("Folder selection is not supported in this browser. Use Select Files or drag files from File Explorer.", true);
        return;
      }
      input.click();
    }
  }
  function bindEvents() {
    $$(".nav-link").forEach(link => link.addEventListener("click", event => { event.preventDefault(); navigate(link.dataset.page); }));
    $$("[data-go]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.go)));
    byId("mobileMenu").addEventListener("click", () => $(".sidebar").classList.toggle("open"));
    const selectFiles = () => {
      if (state.scanning) { toast("Wait for the current scan to finish before adding files.", true); return; }
      byId("fileInput").click();
    };
    byId("browseFiles").addEventListener("click", selectFiles);
    byId("dashboardBrowseFiles").addEventListener("click", selectFiles);
    byId("browseFolder").addEventListener("click", pickDirectory);
    byId("dashboardBrowseFolder").addEventListener("click", pickDirectory);
    byId("fileInput").addEventListener("change", event => {
      if (event.target.files.length) { addFiles(event.target.files); navigate("scan"); }
      event.target.value = "";
    });
    byId("folderInput").addEventListener("change", event => {
      const files = [...event.target.files];
      if (files.length) {
        const folderName = files[0].webkitRelativePath.split("/")[0];
        addFiles(files, { folderName });
        addActivity("Folder added to scan", `${folderName} · ${files.length} file${files.length === 1 ? "" : "s"}`);
        navigate("scan");
      } else if (event.target.value) toast("No readable files were returned from that folder.", true);
      event.target.value = "";
    });
    attachDropzone(byId("dropzone"));
    attachDropzone(byId("dashboardDropzone"));
    byId("startScan").addEventListener("click", startScan);
    byId("cancelScan").addEventListener("click", () => { state.cancel = true; byId("scanStatus").textContent = "Finishing current file before cancellation…"; });
    byId("clearQueue").addEventListener("click", () => { if (!state.scanning) { state.files = []; state.folderName = ""; state.cleanupSelection.clear(); renderAll(); } });
    byId("queueList").addEventListener("click", event => {
      const button = event.target.closest("[data-remove]");
      if (!button || state.scanning) return;
      const item = findItem(button.dataset.remove);
      state.files = state.files.filter(other => other.id !== button.dataset.remove);
      state.cleanupSelection.delete(button.dataset.remove);
      if (item) addActivity("File removed from queue", item.file.name);
      renderAll();
    });
    ["duplicateSearch", "duplicateTypeFilter", "duplicateSort"].forEach(id => byId(id).addEventListener(id === "duplicateSearch" ? "input" : "change", renderDuplicates));
    byId("duplicateGroups").addEventListener("click", event => {
      const collapse = event.target.closest("[data-collapse]");
      if (collapse && !event.target.closest("button")) byId(collapse.dataset.collapse).classList.toggle("collapsed");
      const selectGroup = event.target.closest("[data-select-group]");
      if (selectGroup) {
        const group = duplicateGroups().find(g => fingerprintKey(g[0]) === selectGroup.dataset.selectGroup);
        if (group) group.slice(1).forEach(item => state.cleanupSelection.add(item.id));
        renderCleanup(); renderDuplicates();
      }
    });
    byId("compareButton").addEventListener("click", compareHashes);
    ["organizerSearch", "organizerCategory", "organizerSort"].forEach(id => byId(id).addEventListener(id === "organizerSearch" ? "input" : "change", renderOrganizer));
    byId("categoryTiles").addEventListener("click", event => {
      const tile = event.target.closest("[data-category]");
      if (!tile) return;
      byId("organizerCategory").value = byId("organizerCategory").value === tile.dataset.category ? "" : tile.dataset.category;
      renderOrganizer();
    });
    ["largeSearch", "largeCategory", "largeSort"].forEach(id => byId(id).addEventListener(id === "largeSearch" ? "input" : "change", renderLarge));
    ["duplicateGroups", "organizerRows", "largeList"].forEach(id => byId(id).addEventListener("click", event => {
      const button = event.target.closest("[data-preview]");
      if (button) showPreview(button.dataset.preview);
    }));
    byId("confirmCleanup").addEventListener("click", openCleanupReview);
    byId("downloadSelectedZip").addEventListener("click", async () => {
      const selected = selectedCleanupItems();
      if (!selected.length) return;
      try {
        await createZip(selected);
        addActivity("Selected files archived", `${selected.length} selected file${selected.length === 1 ? "" : "s"} downloaded as ZIP`, "success");
        toast("Selected copies are being downloaded as a ZIP.");
      } catch (error) { toast(error.message || "Could not create ZIP archive.", true); }
    });
    byId("doCleanup").addEventListener("click", executeCleanup);
    byId("cancelCleanupDialog").addEventListener("click", () => byId("cleanupDialog").close());
    byId("closeCleanup").addEventListener("click", () => byId("cleanupDialog").close());
    byId("closePreview").addEventListener("click", () => byId("previewDialog").close());
    byId("previewDialog").addEventListener("close", () => {
      const url = byId("previewDialog").dataset.url;
      if (url) URL.revokeObjectURL(url);
      byId("previewBody").replaceChildren();
    });
    byId("cleanupGroups").addEventListener("change", event => {
      const input = event.target.closest("[data-cleanup]");
      if (!input) return;
      if (input.checked) state.cleanupSelection.add(input.dataset.cleanup);
      else state.cleanupSelection.delete(input.dataset.cleanup);
      renderCleanup();
    });
    byId("downloadReport").addEventListener("click", downloadPdfReport);
    byId("clearActivity").addEventListener("click", () => { state.activities = []; renderActivity(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape") $(".sidebar").classList.remove("open"); });
    window.addEventListener("hashchange", () => navigate(location.hash.slice(1)));
  }
  function init() {
    bindEvents();
    renderAll();
    const initial = location.hash.slice(1);
    if (initial && byId(`page-${initial}`)) navigate(initial);
    if (!crypto.subtle) toast("Secure context required for SHA-256. Open over HTTPS or localhost.", true);
  }
  init();
})();
