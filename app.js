(() => {
  "use strict";

  const PALETTE = [
    "#6366f1",
    "#0ea5e9",
    "#10b981",
    "#f59e0b",
    "#ec4899",
    "#8b5cf6",
    "#14b8a6",
    "#f43f5e",
  ];

  const API_KEY_STORAGE = "mindmap_ai_openai_key";
  const THEME_STORAGE = "mindmap_ai_theme";

  const SAMPLE_PARAGRAPH =
    "Photosynthesis is the process by which green plants convert light energy into chemical energy using sunlight, water, and carbon dioxide. " +
    "Chlorophyll is the green pigment found in chloroplasts that absorbs sunlight. " +
    "The process happens in two main stages: light-dependent reactions and the Calvin cycle. " +
    "During the light reaction, plants split water molecules to release oxygen. " +
    "During the Calvin cycle, carbon dioxide is converted into glucose sugar. " +
    "For example, leaves, algae, and some bacteria perform photosynthesis to produce food. " +
    "This process helps maintain oxygen levels in the atmosphere and supports nearly all life on Earth.";

  const state = {
    currentMap: null, // { id, title, prompt, source, root, created_at, updated_at }
    savedMaps: [],
    selectedId: null,
    dirty: false,
    viewMode: "mindmap", // 'mindmap' | 'notes'
    layoutMode: "radial", // 'radial' | 'right'
    view: { x: 0, y: 0, scale: 1 },
    editingNodeId: null,
    serverHealth: { openai_configured: false, openai_model: "gpt-4o-mini" },
    layoutCache: { nodes: [], edges: [], bounds: null },
  };

  // DOM refs
  const el = {
    sidebar: document.getElementById("sidebar"),
    toggleSidebarBtn: document.getElementById("toggleSidebarBtn"),
    mapTitleInput: document.getElementById("mapTitleInput"),
    unsavedDot: document.getElementById("unsavedDot"),
    viewMindMapBtn: document.getElementById("viewMindMapBtn"),
    viewNotesBtn: document.getElementById("viewNotesBtn"),
    notesView: document.getElementById("notesView"),
    notesTitle: document.getElementById("notesTitle"),
    notesSubtitle: document.getElementById("notesSubtitle"),
    notesGrid: document.getElementById("notesGrid"),
    copyNotesBtn: document.getElementById("copyNotesBtn"),
    downloadNotesBtn: document.getElementById("downloadNotesBtn"),
    printNotesBtn: document.getElementById("printNotesBtn"),
    zoomToolbar: document.querySelector(".zoom-toolbar"),
    shortcutHint: document.querySelector(".shortcut-hint"),
    modeBadgeBtn: document.getElementById("modeBadgeBtn"),
    modeBadgeText: document.getElementById("modeBadgeText"),
    saveBtn: document.getElementById("saveBtn"),
    exportBtn: document.getElementById("exportBtn"),
    exportMenu: document.getElementById("exportMenu"),
    settingsBtn: document.getElementById("settingsBtn"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeIconMoon: document.getElementById("themeIconMoon"),
    themeIconSun: document.getElementById("themeIconSun"),
    topicInput: document.getElementById("topicInput"),
    styleSelect: document.getElementById("styleSelect"),
    depthSelect: document.getElementById("depthSelect"),
    generateBtn: document.getElementById("generateBtn"),
    generateBtnLabel: document.getElementById("generateBtnLabel"),
    savedCountBadge: document.getElementById("savedCountBadge"),
    newBlankBtn: document.getElementById("newBlankBtn"),
    searchMapsInput: document.getElementById("searchMapsInput"),
    savedMapsList: document.getElementById("savedMapsList"),
    noticeBanner: document.getElementById("noticeBanner"),
    noticeText: document.getElementById("noticeText"),
    dismissNoticeBtn: document.getElementById("dismissNoticeBtn"),
    canvasViewport: document.getElementById("canvasViewport"),
    canvasWorld: document.getElementById("canvasWorld"),
    edgesSvg: document.getElementById("edgesSvg"),
    nodesLayer: document.getElementById("nodesLayer"),
    emptyState: document.getElementById("emptyState"),
    nodeActionBar: document.getElementById("nodeActionBar"),
    actionAddChild: document.getElementById("actionAddChild"),
    actionExpandAi: document.getElementById("actionExpandAi"),
    actionEditNode: document.getElementById("actionEditNode"),
    actionDeleteNode: document.getElementById("actionDeleteNode"),
    layoutToggleBtn: document.getElementById("layoutToggleBtn"),
    zoomOutBtn: document.getElementById("zoomOutBtn"),
    zoomInBtn: document.getElementById("zoomInBtn"),
    zoomLabel: document.getElementById("zoomLabel"),
    fitViewBtn: document.getElementById("fitViewBtn"),
    inspectorDrawer: document.getElementById("inspectorDrawer"),
    closeInspectorBtn: document.getElementById("closeInspectorBtn"),
    inspectorLabel: document.getElementById("inspectorLabel"),
    inspectorNote: document.getElementById("inspectorNote"),
    colorPalette: document.getElementById("colorPalette"),
    inspectorAddChildBtn: document.getElementById("inspectorAddChildBtn"),
    inspectorExpandBtn: document.getElementById("inspectorExpandBtn"),
    inspectorDeleteBtn: document.getElementById("inspectorDeleteBtn"),
    settingsModal: document.getElementById("settingsModal"),
    closeSettingsBtn: document.getElementById("closeSettingsBtn"),
    serverKeyStatus: document.getElementById("serverKeyStatus"),
    apiKeyInput: document.getElementById("apiKeyInput"),
    clearApiKeyBtn: document.getElementById("clearApiKeyBtn"),
    saveApiKeyBtn: document.getElementById("saveApiKeyBtn"),
    toastContainer: document.getElementById("toastContainer"),
  };

  // ---------------- Helpers ----------------
  function uid() {
    return Math.random().toString(36).slice(2, 10);
  }

  function getBrowserApiKey() {
    return (localStorage.getItem(API_KEY_STORAGE) || "").trim();
  }

  function toast(message, type = "info") {
    const div = document.createElement("div");
    div.className = `toast ${type}`;
    div.textContent = message;
    el.toastContainer.appendChild(div);
    setTimeout(() => div.remove(), 3400);
  }

  function setNotice(text) {
    if (!text) {
      el.noticeBanner.classList.add("hidden");
      return;
    }
    el.noticeText.textContent = text;
    el.noticeBanner.classList.remove("hidden");
  }

  function markDirty(isDirty = true) {
    state.dirty = isDirty;
    el.unsavedDot.classList.toggle("hidden", !isDirty);
  }

  function relativeTime(iso) {
    if (!iso) return "";
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  async function apiFetch(path, options = {}) {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        detail = body.detail || detail;
      } catch (_) {}
      throw new Error(detail);
    }
    return res.json();
  }

  // Tree helpers
  function findNode(node, id, parent = null, path = []) {
    if (!node) return null;
    const nextPath = [...path, node.label];
    if (node.id === id) return { node, parent, path: nextPath };
    for (const child of node.children || []) {
      const hit = findNode(child, id, node, nextPath);
      if (hit) return hit;
    }
    return null;
  }

  function removeNodeById(parent, id) {
    if (!parent || !parent.children) return false;
    const idx = parent.children.findIndex((c) => c.id === id);
    if (idx !== -1) {
      parent.children.splice(idx, 1);
      return true;
    }
    return false;
  }

  function countTreeNodes(node) {
    if (!node) return 0;
    let total = 1;
    for (const c of node.children || []) total += countTreeNodes(c);
    return total;
  }

  function applyColorSubtree(node, color) {
    node.color = color;
    for (const c of node.children || []) applyColorSubtree(c, color);
  }

  // ---------------- Theme ----------------
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_STORAGE, theme);
    const dark = theme === "dark";
    el.themeIconMoon.classList.toggle("hidden", dark);
    el.themeIconSun.classList.toggle("hidden", !dark);
  }

  // ---------------- API Status ----------------
  function updateModeBadge() {
    const hasKey = state.serverHealth.openai_configured || Boolean(getBrowserApiKey());
    el.modeBadgeBtn.classList.toggle("is-openai", hasKey);
    if (state.serverHealth.openai_configured) {
      el.modeBadgeText.textContent = `OpenAI (${state.serverHealth.openai_model})`;
    } else if (getBrowserApiKey()) {
      el.modeBadgeText.textContent = "OpenAI (Browser Key)";
    } else {
      el.modeBadgeText.textContent = "Smart Fallback Mode";
    }
  }

  async function loadHealth() {
    try {
      state.serverHealth = await apiFetch("/api/health");
      updateModeBadge();
    } catch (_) {
      el.modeBadgeText.textContent = "Backend Offline";
    }
  }

  // ---------------- Saved Maps CRUD ----------------
  async function loadSavedMaps(query = "") {
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
      state.savedMaps = await apiFetch(`/api/maps${qs}`);
      el.savedCountBadge.textContent = state.savedMaps.length;
      renderSavedList();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function renderSavedList() {
    el.savedMapsList.innerHTML = "";
    if (!state.savedMaps.length) {
      const empty = document.createElement("div");
      empty.className = "list-empty";
      empty.textContent = el.searchMapsInput.value.trim()
        ? "No matching mind maps."
        : "No saved mind maps yet. Generate one above!";
      el.savedMapsList.appendChild(empty);
      return;
    }

    for (const item of state.savedMaps) {
      const row = document.createElement("div");
      row.className = `map-item ${state.currentMap?.id === item.id ? "active" : ""}`;
      row.addEventListener("click", () => openMap(item.id));

      const main = document.createElement("div");
      main.className = "map-item-main";

      const title = document.createElement("div");
      title.className = "map-item-title";
      title.textContent = item.title;

      const meta = document.createElement("div");
      meta.className = "map-item-meta";

      const tag = document.createElement("span");
      tag.className = `source-tag ${item.source}`;
      tag.textContent = item.source === "openai" ? "OpenAI" : item.source === "fallback" ? "Smart" : "Manual";

      const info = document.createElement("span");
      info.textContent = `${item.node_count} nodes · ${relativeTime(item.updated_at)}`;

      meta.append(tag, info);
      main.append(title, meta);

      const delBtn = document.createElement("button");
      delBtn.className = "map-item-del";
      delBtn.title = "Delete mind map";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteMapById(item.id, item.title);
      });

      row.append(main, delBtn);
      el.savedMapsList.appendChild(row);
    }
  }

  async function openMap(mapId) {
    try {
      const data = await apiFetch(`/api/maps/${mapId}`);
      state.currentMap = data;
      state.selectedId = data.root?.id || null;
      el.mapTitleInput.value = data.title;
      markDirty(false);
      setNotice("");
      renderAll();
      fitToView();
      renderSavedList();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function saveCurrentMap() {
    if (!state.currentMap) return;
    const title = el.mapTitleInput.value.trim() || state.currentMap.root?.label || "Untitled Mind Map";
    state.currentMap.title = title;

    try {
      el.saveBtn.disabled = true;
      let saved;
      if (state.currentMap.id) {
        saved = await apiFetch(`/api/maps/${state.currentMap.id}`, {
          method: "PUT",
          body: JSON.stringify({ title, root: state.currentMap.root }),
        });
      } else {
        saved = await apiFetch("/api/maps", {
          method: "POST",
          body: JSON.stringify({
            title,
            prompt: state.currentMap.prompt || title,
            source: state.currentMap.source || "manual",
            root: state.currentMap.root,
          }),
        });
      }
      state.currentMap = saved;
      markDirty(false);
      toast("Saved to database", "success");
      await loadSavedMaps(el.searchMapsInput.value);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      el.saveBtn.disabled = false;
    }
  }

  async function deleteMapById(mapId, title) {
    if (!confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      await apiFetch(`/api/maps/${mapId}`, { method: "DELETE" });
      if (state.currentMap?.id === mapId) {
        state.currentMap = null;
        state.selectedId = null;
        el.mapTitleInput.value = "Untitled Mind Map";
        markDirty(false);
        renderAll();
      }
      toast("Mind map deleted");
      await loadSavedMaps(el.searchMapsInput.value);
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function createBlankMap() {
    const root = {
      id: uid(),
      label: "Central Idea",
      note: "Double-click to rename, or press Tab to add a branch.",
      color: "#4f46e5",
      collapsed: false,
      children: [
        { id: uid(), label: "Main Branch 1", note: "", color: PALETTE[0], collapsed: false, children: [] },
        { id: uid(), label: "Main Branch 2", note: "", color: PALETTE[1], collapsed: false, children: [] },
        { id: uid(), label: "Main Branch 3", note: "", color: PALETTE[2], collapsed: false, children: [] },
      ],
    };
    state.currentMap = {
      id: "",
      title: "New Mind Map",
      prompt: "",
      source: "manual",
      root,
    };
    state.selectedId = root.id;
    el.mapTitleInput.value = "New Mind Map";
    markDirty(true);
    setNotice("Blank map created. Click Save (Ctrl+S) to store it in SQLite.");
    renderAll();
    fitToView();
    renderSavedList();
  }

  // ---------------- AI Generate & Expand ----------------
  async function generateMindMap(overrideTopic = null, overrideStyle = null) {
    const topic = (overrideTopic ?? el.topicInput.value).trim();
    if (!topic) {
      toast("Please enter a topic or notes first.", "error");
      el.topicInput.focus();
      return;
    }
    if (overrideTopic) el.topicInput.value = overrideTopic;
    if (overrideStyle) el.styleSelect.value = overrideStyle;

    el.generateBtn.disabled = true;
    el.generateBtnLabel.textContent = "Generating…";

    try {
      const data = await apiFetch("/api/generate", {
        method: "POST",
        body: JSON.stringify({
          topic,
          depth: Number(el.depthSelect.value),
          style: el.styleSelect.value,
          api_key: getBrowserApiKey() || null,
          save: true,
        }),
      });
      state.currentMap = data;
      state.selectedId = data.root?.id || null;
      el.mapTitleInput.value = data.title;
      markDirty(false);
      setNotice(data.notice || "");
      renderAll();
      fitToView();
      await loadSavedMaps(el.searchMapsInput.value);
      toast(
        data.source === "openai"
          ? "Generated with OpenAI & saved!"
          : "Generated with smart fallback & saved!",
        "success"
      );
    } catch (err) {
      toast(err.message, "error");
    } finally {
      el.generateBtn.disabled = false;
      el.generateBtnLabel.textContent = "Generate Short Notes";
    }
  }

  async function expandSelectedNode() {
    if (!state.currentMap || !state.selectedId) return;
    const found = findNode(state.currentMap.root, state.selectedId);
    if (!found) return;
    const { node, path } = found;

    el.actionExpandAi.disabled = true;
    el.inspectorExpandBtn.disabled = true;
    el.actionExpandAi.textContent = "Expanding…";

    try {
      const res = await apiFetch("/api/expand", {
        method: "POST",
        body: JSON.stringify({
          map_title: state.currentMap.title,
          node_label: node.label,
          path,
          existing_children: (node.children || []).map((c) => c.label),
          api_key: getBrowserApiKey() || null,
        }),
      });
      const color = node.color && node.id !== state.currentMap.root.id
        ? node.color
        : PALETTE[(node.children || []).length % PALETTE.length];
      node.collapsed = false;
      node.children = node.children || [];
      for (const child of res.children || []) {
        child.color = color;
        node.children.push(child);
      }
      if (res.notice) setNotice(res.notice);
      markDirty(true);
      renderAll();
      toast(`Added ${res.children.length} sub-nodes`, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      el.actionExpandAi.disabled = false;
      el.inspectorExpandBtn.disabled = false;
      el.actionExpandAi.textContent = "✦ AI Expand";
    }
  }

  // ---------------- Layout Engine ----------------
  function estimateSize(node, depth) {
    const label = node.label || "";
    const note = node.note || "";
    if (depth === 0) {
      const width = Math.min(250, Math.max(160, label.length * 9.5 + 48));
      const lines = Math.max(1, Math.ceil((label.length * 9) / (width - 36)));
      const noteLines = note ? Math.min(2, Math.ceil((note.length * 6.1) / (width - 36))) : 0;
      return { w: width, h: 32 + lines * 22 + noteLines * 15 };
    }
    const maxW = depth === 1 ? 215 : 195;
    const minW = depth === 1 ? 132 : 112;
    const width = Math.min(maxW, Math.max(minW, label.length * 7.6 + 34));
    const lines = Math.max(1, Math.ceil((label.length * 7.2) / (width - 28)));
    const noteLines = note ? Math.min(2, Math.ceil((note.length * 5.7) / (width - 28))) : 0;
    return { w: width, h: 20 + lines * 18 + (noteLines ? 5 + noteLines * 14 : 0) };
  }

  function computeLayout(root) {
    const H_GAP = 68;
    const V_GAP = 16;
    const nodes = [];
    const edges = [];

    function measureSubtree(node, depth) {
      const size = estimateSize(node, depth);
      const visibleChildren = node.collapsed ? [] : node.children || [];
      const childMetrics = visibleChildren.map((c) => measureSubtree(c, depth + 1));
      const childrenTotalH = childMetrics.length
        ? childMetrics.reduce((acc, m) => acc + m.subtreeH, 0) + V_GAP * (childMetrics.length - 1)
        : 0;
      return {
        node,
        depth,
        w: size.w,
        h: size.h,
        subtreeH: Math.max(size.h, childrenTotalH),
        childrenTotalH,
        childMetrics,
      };
    }

    function placeSubtree(metric, x, centerY, side, color) {
      const myColor = metric.depth === 0 ? "#4f46e5" : metric.node.color || color || PALETTE[0];
      const top = centerY - metric.h / 2;
      const placed = {
        ...metric,
        x,
        y: top,
        cy: centerY,
        side,
        color: myColor,
      };
      nodes.push(placed);

      let cursorY = centerY - metric.childrenTotalH / 2;
      for (const cm of metric.childMetrics) {
        const childCenterY = cursorY + cm.subtreeH / 2;
        const childX = side === "right" ? x + metric.w + H_GAP : x - H_GAP - cm.w;
        const childPlaced = placeSubtree(cm, childX, childCenterY, side, myColor);
        edges.push({
          from: placed,
          to: childPlaced,
          side,
          color: childPlaced.color,
        });
        cursorY += cm.subtreeH + V_GAP;
      }
      return placed;
    }

    const rootSize = estimateSize(root, 0);
    const rootChildren = root.collapsed ? [] : root.children || [];
    const rootPlaced = {
      node: root,
      depth: 0,
      w: rootSize.w,
      h: rootSize.h,
      x: -rootSize.w / 2,
      y: -rootSize.h / 2,
      cy: 0,
      side: "center",
      color: "#4f46e5",
    };
    nodes.push(rootPlaced);

    const rightList = [];
    const leftList = [];
    rootChildren.forEach((child, i) => {
      if (state.layoutMode === "right") {
        rightList.push({ child, idx: i });
      } else if (i % 2 === 0) {
        rightList.push({ child, idx: i });
      } else {
        leftList.push({ child, idx: i });
      }
    });

    function layoutSide(items, side) {
      if (!items.length) return;
      const metrics = items.map((it) => ({
        metric: measureSubtree(it.child, 1),
        color: it.child.color || PALETTE[it.idx % PALETTE.length],
      }));
      const totalH =
        metrics.reduce((sum, m) => sum + m.metric.subtreeH, 0) + V_GAP * 1.6 * (metrics.length - 1);
      let cursorY = -totalH / 2;
      for (const m of metrics) {
        const cy = cursorY + m.metric.subtreeH / 2;
        const x =
          side === "right"
            ? rootPlaced.x + rootPlaced.w + H_GAP * 1.15
            : rootPlaced.x - H_GAP * 1.15 - m.metric.w;
        const placedChild = placeSubtree(m.metric, x, cy, side, m.color);
        edges.push({
          from: rootPlaced,
          to: placedChild,
          side,
          color: placedChild.color,
        });
        cursorY += m.metric.subtreeH + V_GAP * 1.6;
      }
    }

    layoutSide(rightList, "right");
    layoutSide(leftList, "left");

    // Compute bounds
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }

    return {
      nodes,
      edges,
      bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
    };
  }

  function buildEdgePath(edge) {
    const x1 = edge.side === "right" ? edge.from.x + edge.from.w : edge.from.x;
    const y1 = edge.from.cy;
    const x2 = edge.side === "right" ? edge.to.x : edge.to.x + edge.to.w;
    const y2 = edge.to.cy;
    const dx = Math.abs(x2 - x1) * 0.52;
    const cx1 = edge.side === "right" ? x1 + dx : x1 - dx;
    const cx2 = edge.side === "right" ? x2 - dx : x2 + dx;
    return `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
  }

  // ---------------- Render ----------------
  function applyViewTransform() {
    el.canvasWorld.style.transform = `translate(${state.view.x}px, ${state.view.y}px) scale(${state.view.scale})`;
    el.zoomLabel.textContent = `${Math.round(state.view.scale * 100)}%`;
  }

  function fitToView() {
    if (!state.layoutCache.bounds) return;
    const { minX, minY, width, height } = state.layoutCache.bounds;
    const rect = el.canvasViewport.getBoundingClientRect();
    const pad = 80;
    const scaleX = (rect.width - pad * 2) / Math.max(width, 1);
    const scaleY = (rect.height - pad * 2) / Math.max(height, 1);
    const scale = Math.max(0.28, Math.min(1.15, Math.min(scaleX, scaleY)));
    state.view.scale = scale;
    state.view.x = (rect.width - width * scale) / 2 - minX * scale;
    state.view.y = (rect.height - height * scale) / 2 - minY * scale;
    applyViewTransform();
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    const isNotes = mode === "notes";
    el.viewMindMapBtn.classList.toggle("active", !isNotes);
    el.viewNotesBtn.classList.toggle("active", isNotes);
    el.viewMindMapBtn.setAttribute("aria-selected", String(!isNotes));
    el.viewNotesBtn.setAttribute("aria-selected", String(isNotes));
    renderAll();
    if (!isNotes && state.currentMap) fitToView();
  }

  function renderShortNotesView() {
    const root = state.currentMap.root;
    el.notesTitle.textContent = state.currentMap.title || root.label;
    el.notesSubtitle.textContent = root.note || `${countTreeNodes(root)} points summarized for quick revision.`;
    el.notesGrid.innerHTML = "";

    const branches = root.children || [];
    if (!branches.length) {
      const empty = document.createElement("div");
      empty.className = "list-empty";
      empty.textContent = "No points yet. Switch to Mind Map to add branches, or paste text on the left.";
      el.notesGrid.appendChild(empty);
      return;
    }

    branches.forEach((branch, idx) => {
      const color = branch.color || PALETTE[idx % PALETTE.length];
      const card = document.createElement("article");
      card.className = "note-card";
      card.style.setProperty("--card-color", color);

      const head = document.createElement("div");
      head.className = "note-card-head";
      const titleWrap = document.createElement("div");
      const h2 = document.createElement("h2");
      h2.className = "note-card-title";
      h2.textContent = branch.label;
      titleWrap.appendChild(h2);
      if (branch.note) {
        const desc = document.createElement("p");
        desc.className = "note-card-desc";
        desc.textContent = branch.note;
        titleWrap.appendChild(desc);
      }
      head.appendChild(titleWrap);
      card.appendChild(head);

      const ul = document.createElement("ul");
      ul.className = "note-list";

      for (const child of branch.children || []) {
        const li = document.createElement("li");
        li.className = "note-item";
        const strong = document.createElement("strong");
        strong.textContent = child.label;
        li.appendChild(strong);
        if (child.note) {
          const span = document.createElement("span");
          span.className = "note-desc";
          span.textContent = ` — ${child.note}`;
          li.appendChild(span);
        }
        if (child.children && child.children.length > 0) {
          const subUl = document.createElement("ul");
          subUl.className = "note-sublist";
          for (const grand of child.children) {
            const subLi = document.createElement("li");
            subLi.textContent = grand.note ? `${grand.label}: ${grand.note}` : grand.label;
            subUl.appendChild(subLi);
          }
          li.appendChild(subUl);
        }
        ul.appendChild(li);
      }

      card.appendChild(ul);

      const addBtn = document.createElement("button");
      addBtn.className = "note-add-btn";
      addBtn.textContent = "+ Add Point";
      addBtn.addEventListener("click", () => {
        const label = prompt(`Add a short point under "${branch.label}":`);
        if (!label || !label.trim()) return;
        const note = prompt("Optional 1-line note (leave blank to skip):") || "";
        branch.children = branch.children || [];
        branch.children.push({
          id: uid(),
          label: label.trim(),
          note: note.trim(),
          color,
          collapsed: false,
          children: [],
        });
        markDirty(true);
        renderAll();
      });
      card.appendChild(addBtn);

      el.notesGrid.appendChild(card);
    });
  }

  function renderAll() {
    const hasMap = Boolean(state.currentMap && state.currentMap.root);
    const isNotes = state.viewMode === "notes";
    el.emptyState.classList.toggle("hidden", hasMap);
    el.canvasViewport.classList.toggle("hidden", !hasMap || isNotes);
    el.notesView.classList.toggle("hidden", !hasMap || !isNotes);
    if (el.zoomToolbar) el.zoomToolbar.classList.toggle("hidden", !hasMap || isNotes);
    if (el.shortcutHint) el.shortcutHint.classList.toggle("hidden", !hasMap || isNotes);
    el.saveBtn.disabled = !hasMap;

    if (!hasMap) {
      el.nodesLayer.innerHTML = "";
      el.edgesSvg.innerHTML = "";
      el.nodeActionBar.classList.add("hidden");
      el.inspectorDrawer.classList.add("hidden");
      return;
    }

    if (isNotes) {
      el.nodeActionBar.classList.add("hidden");
      el.inspectorDrawer.classList.add("hidden");
      renderShortNotesView();
      return;
    }

    const layout = computeLayout(state.currentMap.root);
    state.layoutCache = layout;

    // Edges SVG
    const svgNS = "http://www.w3.org/2000/svg";
    el.edgesSvg.innerHTML = "";
    for (const edge of layout.edges) {
      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", buildEdgePath(edge));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", edge.color);
      path.setAttribute("stroke-width", edge.from.depth === 0 ? "2.6" : "2");
      path.setAttribute("stroke-opacity", edge.from.depth === 0 ? "0.85" : "0.62");
      path.setAttribute("stroke-linecap", "round");
      el.edgesSvg.appendChild(path);
    }

    // Nodes HTML
    el.nodesLayer.innerHTML = "";
    for (const item of layout.nodes) {
      const { node } = item;
      const div = document.createElement("div");
      div.className = `mm-node depth-${Math.min(item.depth, 4)} ${state.selectedId === node.id ? "selected" : ""}`;
      div.style.left = `${item.x}px`;
      div.style.top = `${item.y}px`;
      div.style.width = `${item.w}px`;
      div.style.height = `${item.h}px`;
      div.style.setProperty("--node-color", item.color);
      div.dataset.nodeId = node.id;

      if (state.editingNodeId === node.id) {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "inline-edit-input";
        input.value = node.label;
        const finish = (commit) => {
          if (commit) {
            const val = input.value.trim();
            if (val && val !== node.label) {
              node.label = val;
              if (item.depth === 0) {
                el.mapTitleInput.value = val;
                state.currentMap.title = val;
              }
              markDirty(true);
            }
          }
          state.editingNodeId = null;
          renderAll();
        };
        input.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter") finish(true);
          if (e.key === "Escape") finish(false);
        });
        input.addEventListener("blur", () => finish(true));
        div.appendChild(input);
        setTimeout(() => {
          input.focus();
          input.select();
        }, 0);
      } else {
        const labelEl = document.createElement("div");
        labelEl.className = "mm-node-label";
        labelEl.textContent = node.label;
        div.appendChild(labelEl);

        if (node.note) {
          const noteEl = document.createElement("div");
          noteEl.className = "mm-node-note";
          noteEl.textContent = node.note;
          div.appendChild(noteEl);
        }
      }

      // Collapse button
      if (item.depth > 0 && node.children && node.children.length > 0) {
        const toggle = document.createElement("button");
        toggle.className = `collapse-toggle side-${item.side} ${node.collapsed ? "is-collapsed" : ""}`;
        toggle.title = node.collapsed ? "Expand branch" : "Collapse branch";
        toggle.textContent = node.collapsed ? String(node.children.length) : "−";
        toggle.addEventListener("click", (e) => {
          e.stopPropagation();
          node.collapsed = !node.collapsed;
          markDirty(true);
          renderAll();
        });
        div.appendChild(toggle);
      }

      div.addEventListener("click", (e) => {
        e.stopPropagation();
        state.selectedId = node.id;
        renderAll();
      });

      div.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        state.selectedId = node.id;
        state.editingNodeId = node.id;
        renderAll();
      });

      el.nodesLayer.appendChild(div);
    }

    // Floating quick bar + Inspector sync
    const selectedFound = state.selectedId ? findNode(state.currentMap.root, state.selectedId) : null;
    el.nodeActionBar.classList.toggle("hidden", !selectedFound);
    if (selectedFound) {
      const isRoot = selectedFound.node.id === state.currentMap.root.id;
      el.actionDeleteNode.classList.toggle("hidden", isRoot);
      el.inspectorDeleteBtn.classList.toggle("hidden", isRoot);
      if (!el.inspectorDrawer.classList.contains("hidden")) {
        syncInspector(selectedFound.node);
      }
    } else {
      el.inspectorDrawer.classList.add("hidden");
    }

    applyViewTransform();
  }

  function syncInspector(node) {
    el.inspectorLabel.value = node.label || "";
    el.inspectorNote.value = node.note || "";
    el.colorPalette.innerHTML = "";
    for (const c of PALETTE) {
      const sw = document.createElement("button");
      sw.type = "button";
      sw.className = `swatch ${node.color === c ? "active" : ""}`;
      sw.style.background = c;
      sw.title = c;
      sw.addEventListener("click", () => {
        applyColorSubtree(node, c);
        markDirty(true);
        renderAll();
        syncInspector(node);
      });
      el.colorPalette.appendChild(sw);
    }
  }

  function addChildToSelected() {
    if (!state.currentMap || !state.selectedId) return;
    const found = findNode(state.currentMap.root, state.selectedId);
    if (!found) return;
    const parent = found.node;
    parent.collapsed = false;
    parent.children = parent.children || [];
    const color = parent.id === state.currentMap.root.id
      ? PALETTE[parent.children.length % PALETTE.length]
      : parent.color || PALETTE[0];
    const newChild = {
      id: uid(),
      label: "New Idea",
      note: "",
      color,
      collapsed: false,
      children: [],
    };
    parent.children.push(newChild);
    state.selectedId = newChild.id;
    state.editingNodeId = newChild.id;
    markDirty(true);
    renderAll();
  }

  function deleteSelectedNode() {
    if (!state.currentMap || !state.selectedId) return;
    if (state.selectedId === state.currentMap.root.id) return;
    const found = findNode(state.currentMap.root, state.selectedId);
    if (!found || !found.parent) return;
    removeNodeById(found.parent, found.node.id);
    state.selectedId = found.parent.id;
    el.inspectorDrawer.classList.add("hidden");
    markDirty(true);
    renderAll();
  }

  // ---------------- Exports ----------------
  function slugify(str) {
    return (str || "mindmap")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "mindmap";
  }

  function downloadBlob(content, mime, filename) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function nodeToMarkdown(node, depth = 0) {
    const indent = "  ".repeat(Math.max(0, depth - 1));
    let out = depth === 0 ? `# ${node.label}\n` : `${indent}- **${node.label}**`;
    if (node.note) {
      out += depth === 0 ? `\n${node.note}\n` : ` — ${node.note}`;
    }
    out += "\n";
    for (const child of node.children || []) {
      out += nodeToMarkdown(child, depth + 1);
    }
    return out;
  }

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function exportSvg() {
    if (!state.layoutCache.bounds) return;
    const { minX, minY, width, height } = state.layoutCache.bounds;
    const pad = 40;
    const vbX = minX - pad;
    const vbY = minY - pad;
    const vbW = width + pad * 2;
    const vbH = height + pad * 2;

    const paths = state.layoutCache.edges
      .map(
        (e) =>
          `<path d="${buildEdgePath(e)}" fill="none" stroke="${e.color}" stroke-width="${
            e.from.depth === 0 ? 2.6 : 2
          }" stroke-opacity="0.8" stroke-linecap="round"/>`
      )
      .join("\n");

    const rects = state.layoutCache.nodes
      .map((n) => {
        const isRoot = n.depth === 0;
        const fill = isRoot ? "#4f46e5" : "#ffffff";
        const stroke = isRoot ? "#4f46e5" : n.color;
        const textFill = isRoot ? "#ffffff" : "#111827";
        const ty = n.y + n.h / 2 + 4;
        const tx = isRoot ? n.x + n.w / 2 : n.x + 14;
        const anchor = isRoot ? "middle" : "start";
        return `
          <rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${isRoot ? 14 : 10}" fill="${fill}" stroke="${stroke}" stroke-width="${isRoot ? 0 : 2}"/>
          <text x="${tx}" y="${ty}" fill="${textFill}" font-family="Inter, Arial, sans-serif" font-size="${isRoot ? 15 : 12.5}" font-weight="${isRoot ? 700 : 600}" text-anchor="${anchor}">${escapeXml(n.node.label)}</text>
        `;
      })
      .join("\n");

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${Math.ceil(vbW)}" height="${Math.ceil(vbH)}">
      <rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="#f6f7fb"/>
      ${paths}
      ${rects}
    </svg>`;
    downloadBlob(svg, "image/svg+xml;charset=utf-8", `${slugify(state.currentMap.title)}.svg`);
  }

  function handleExport(type) {
    el.exportMenu.classList.add("hidden");
    if (!state.currentMap) {
      toast("Nothing to export yet.", "error");
      return;
    }
    if (type === "json") {
      downloadBlob(
        JSON.stringify(state.currentMap, null, 2),
        "application/json",
        `${slugify(state.currentMap.title)}.json`
      );
    } else if (type === "markdown") {
      downloadBlob(
        nodeToMarkdown(state.currentMap.root),
        "text/markdown;charset=utf-8",
        `${slugify(state.currentMap.title)}.md`
      );
    } else if (type === "svg") {
      exportSvg();
    }
    toast(`Exported as ${type.toUpperCase()}`, "success");
  }

  // ---------------- Pan & Zoom ----------------
  let isPanning = false;
  let panStart = { x: 0, y: 0, viewX: 0, viewY: 0 };

  el.canvasViewport.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".mm-node") || e.target.closest(".collapse-toggle")) return;
    isPanning = true;
    panStart = { x: e.clientX, y: e.clientY, viewX: state.view.x, viewY: state.view.y };
    el.canvasViewport.classList.add("panning");
    el.canvasViewport.setPointerCapture(e.pointerId);
  });

  el.canvasViewport.addEventListener("pointermove", (e) => {
    if (!isPanning) return;
    state.view.x = panStart.viewX + (e.clientX - panStart.x);
    state.view.y = panStart.viewY + (e.clientY - panStart.y);
    applyViewTransform();
  });

  el.canvasViewport.addEventListener("pointerup", () => {
    isPanning = false;
    el.canvasViewport.classList.remove("panning");
  });

  el.canvasViewport.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = el.canvasViewport.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextScale = Math.max(0.25, Math.min(2.2, state.view.scale * factor));
    const ratio = nextScale / state.view.scale;
    state.view.x = mx - (mx - state.view.x) * ratio;
    state.view.y = my - (my - state.view.y) * ratio;
    state.view.scale = nextScale;
    applyViewTransform();
  }, { passive: false });

  // ---------------- Events ----------------
  el.toggleSidebarBtn.addEventListener("click", () => {
    el.sidebar.classList.toggle("collapsed");
    setTimeout(fitToView, 220);
  });

  el.mapTitleInput.addEventListener("input", () => {
    if (!state.currentMap) return;
    state.currentMap.title = el.mapTitleInput.value;
    markDirty(true);
  });

  el.saveBtn.addEventListener("click", saveCurrentMap);
  el.generateBtn.addEventListener("click", () => generateMindMap());
  el.newBlankBtn.addEventListener("click", createBlankMap);
  el.dismissNoticeBtn.addEventListener("click", () => setNotice(""));

  el.viewMindMapBtn.addEventListener("click", () => setViewMode("mindmap"));
  el.viewNotesBtn.addEventListener("click", () => setViewMode("notes"));

  el.copyNotesBtn.addEventListener("click", async () => {
    if (!state.currentMap) return;
    try {
      await navigator.clipboard.writeText(nodeToMarkdown(state.currentMap.root));
      toast("Short notes copied to clipboard!", "success");
    } catch (_) {
      toast("Could not copy automatically — try Download .md", "error");
    }
  });
  el.downloadNotesBtn.addEventListener("click", () => handleExport("markdown"));
  el.printNotesBtn.addEventListener("click", () => window.print());

  el.topicInput.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      generateMindMap();
    }
  });

  let searchTimer = null;
  el.searchMapsInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadSavedMaps(el.searchMapsInput.value), 180);
  });

  document.querySelectorAll(".chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.sample === "photosynthesis") {
        generateMindMap(SAMPLE_PARAGRAPH, btn.dataset.style || "short_notes");
      } else {
        generateMindMap(btn.dataset.topic, btn.dataset.style);
      }
    });
  });

  el.exportBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    el.exportMenu.classList.toggle("hidden");
  });

  el.exportMenu.querySelectorAll("button[data-export]").forEach((btn) => {
    btn.addEventListener("click", () => handleExport(btn.dataset.export));
  });

  document.addEventListener("click", () => {
    el.exportMenu.classList.add("hidden");
  });

  el.themeToggleBtn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "light" ? "dark" : "light");
  });

  el.layoutToggleBtn.addEventListener("click", () => {
    state.layoutMode = state.layoutMode === "radial" ? "right" : "radial";
    renderAll();
    fitToView();
    toast(`Layout: ${state.layoutMode === "radial" ? "Balanced Radial" : "Left-to-Right"}`);
  });

  el.zoomInBtn.addEventListener("click", () => {
    state.view.scale = Math.min(2.2, state.view.scale * 1.15);
    applyViewTransform();
  });

  el.zoomOutBtn.addEventListener("click", () => {
    state.view.scale = Math.max(0.25, state.view.scale / 1.15);
    applyViewTransform();
  });

  el.fitViewBtn.addEventListener("click", fitToView);

  // Node action bar
  el.actionAddChild.addEventListener("click", addChildToSelected);
  el.actionExpandAi.addEventListener("click", expandSelectedNode);
  el.actionEditNode.addEventListener("click", () => {
    if (!state.currentMap || !state.selectedId) return;
    const found = findNode(state.currentMap.root, state.selectedId);
    if (!found) return;
    el.inspectorDrawer.classList.remove("hidden");
    syncInspector(found.node);
    el.inspectorLabel.focus();
  });
  el.actionDeleteNode.addEventListener("click", deleteSelectedNode);

  // Inspector
  el.closeInspectorBtn.addEventListener("click", () => el.inspectorDrawer.classList.add("hidden"));
  el.inspectorLabel.addEventListener("input", () => {
    const found = findNode(state.currentMap?.root, state.selectedId);
    if (!found) return;
    found.node.label = el.inspectorLabel.value;
    if (found.node.id === state.currentMap.root.id) {
      el.mapTitleInput.value = found.node.label;
      state.currentMap.title = found.node.label;
    }
    markDirty(true);
    renderAll();
  });
  el.inspectorNote.addEventListener("input", () => {
    const found = findNode(state.currentMap?.root, state.selectedId);
    if (!found) return;
    found.node.note = el.inspectorNote.value;
    markDirty(true);
    renderAll();
  });
  el.inspectorAddChildBtn.addEventListener("click", addChildToSelected);
  el.inspectorExpandBtn.addEventListener("click", expandSelectedNode);
  el.inspectorDeleteBtn.addEventListener("click", deleteSelectedNode);

  // Settings Modal
  function openSettings() {
    el.apiKeyInput.value = getBrowserApiKey();
    el.serverKeyStatus.textContent = state.serverHealth.openai_configured
      ? `Server status: OPENAI_API_KEY is configured in .env (model: ${state.serverHealth.openai_model}).`
      : `Server status: No OPENAI_API_KEY found in .env — using built-in smart fallback generator.`;
    el.settingsModal.classList.remove("hidden");
  }
  el.settingsBtn.addEventListener("click", openSettings);
  el.modeBadgeBtn.addEventListener("click", openSettings);
  el.closeSettingsBtn.addEventListener("click", () => el.settingsModal.classList.add("hidden"));
  el.settingsModal.addEventListener("click", (e) => {
    if (e.target === el.settingsModal) el.settingsModal.classList.add("hidden");
  });
  el.saveApiKeyBtn.addEventListener("click", () => {
    const val = el.apiKeyInput.value.trim();
    if (val) localStorage.setItem(API_KEY_STORAGE, val);
    else localStorage.removeItem(API_KEY_STORAGE);
    updateModeBadge();
    el.settingsModal.classList.add("hidden");
    toast(val ? "OpenAI key saved in browser" : "Using server default / fallback", "success");
  });
  el.clearApiKeyBtn.addEventListener("click", () => {
    localStorage.removeItem(API_KEY_STORAGE);
    el.apiKeyInput.value = "";
    updateModeBadge();
    toast("Browser API key cleared");
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const tag = (e.target.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea" || tag === "select";

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveCurrentMap();
      return;
    }
    if (typing || !state.currentMap || !state.selectedId) return;

    if (e.key === "Tab") {
      e.preventDefault();
      addChildToSelected();
    } else if (e.key === "Enter") {
      e.preventDefault();
      state.editingNodeId = state.selectedId;
      renderAll();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelectedNode();
    }
  });

  window.addEventListener("resize", () => {
    if (state.currentMap) applyViewTransform();
  });

  // ---------------- Init ----------------
  async function init() {
    applyTheme(localStorage.getItem(THEME_STORAGE) || "light");
    await loadHealth();
    await loadSavedMaps();
    if (state.savedMaps.length > 0) {
      await openMap(state.savedMaps[0].id);
    } else {
      renderAll();
    }
  }

  init();
})();
