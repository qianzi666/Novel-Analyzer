(function () {
  "use strict";

  // ──────── State ────────
  let analysisData = null;

  // ──────── DOM ────────
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  const novelInput       = $("#novelInput");
  const charCount        = $("#charCount");
  const analyzeBtn       = $("#analyzeBtn");
  const generateBtn      = $("#generateBtn");
  const deepseekKey      = $("#deepseekKey");
  const doubaoKey        = $("#doubaoKey");
  const saveKeysBtn      = $("#saveKeysBtn");
  const statusBadge      = $("#statusBadge");
  const statusText       = $("#statusText");
  const tabBar           = $("#tabBar");
  const loadingOverlay   = $("#loadingOverlay");
  const loadingText      = $("#loadingText");

  // Scene
  const scenePlaceholder = $("#scenePlaceholder");
  const sceneContent     = $("#sceneContent");
  const segmentsList     = $("#segmentsList");
  const styleCard        = $("#styleCard");
  const scenesList       = $("#scenesList");
  const charactersList   = $("#charactersList");

  // Prompts
  const promptPlaceholder = $("#promptPlaceholder");
  const promptContent     = $("#promptContent");
  const scenePromptList   = $("#scenePromptList");
  const charPromptList    = $("#charPromptList");
  const selectAllCheckbox = $("#selectAllPrompts");

  // Storyboard
  const storyboardPlaceholder = $("#storyboardPlaceholder");
  const storyboardContent     = $("#storyboardContent");
  const storyboardBody        = $("#storyboardBody");

  // Gallery
  const galleryPlaceholder = $("#galleryPlaceholder");
  const galleryContent     = $("#galleryContent");
  const galleryGrid        = $("#galleryGrid");
  const deleteAllBtn       = $("#deleteAllImagesBtn");

  // Modal
  const previewModal   = $("#previewModal");
  const previewImage   = $("#previewImage");
  const previewTitle   = $("#previewTitle");
  const downloadBtn    = $("#downloadBtn");
  const closePreviewBtn = $("#closePreviewBtn");

  // Badges
  const promptBadge     = $("#promptBadge");
  const storyboardBadge = $("#storyboardBadge");
  const galleryBadge    = $("#galleryBadge");

  // ──────── Init ────────
  loadKeys();
  fetchBackendConfig();

  novelInput.addEventListener("input", updateCharCount);
  analyzeBtn.addEventListener("click", handleAnalyze);
  generateBtn.addEventListener("click", handleGenerate);
  saveKeysBtn.addEventListener("click", saveKeys);
  deleteAllBtn.addEventListener("click", clearGallery);

  // Tab switching
  tabBar.addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab) return;
    $$(".tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    $$(".tab-content").forEach((c) => c.classList.remove("active"));
    const tabMap = { scene: "Scene", prompts: "Prompts", storyboard: "Storyboard", gallery: "Gallery" };
    document.getElementById("tab" + tabMap[tab.dataset.tab]).classList.add("active");
  });

  // Ctrl+Enter to analyze
  novelInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.ctrlKey) handleAnalyze();
  });

  // Select all / deselect all
  selectAllCheckbox.addEventListener("change", () => {
    const checked = selectAllCheckbox.checked;
    document.querySelectorAll(".prompt-checkbox").forEach((cb) => cb.checked = checked);
  });

  // Preview modal
  closePreviewBtn.addEventListener("click", closeModal);
  previewModal.addEventListener("click", (e) => {
    if (e.target.closest(".modal-content")) return;
    closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  // Download button in modal
  downloadBtn.addEventListener("click", () => {
    const url = previewImage.src;
    const name = previewTitle.textContent.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, "_");
    downloadImage(url, name);
  });

  // ──────── API Keys ────────
  function loadKeys() {
    // Load from localStorage (user's own manual overrides)
    const dk = localStorage.getItem("na_deepseek_key");
    const db = localStorage.getItem("na_doubao_key");
    deepseekKey.value = dk || "";
    doubaoKey.value = db || "";
    deepseekKey.placeholder = "DeepSeek API Key (留空使用后端密钥)";
    doubaoKey.placeholder = "豆包 API Key (留空使用后端密钥)";
  }

  function fetchBackendConfig() {
    fetch("/api/config")
      .then((r) => r.json())
      .then((cfg) => {
        if (cfg.has_deepseek && !deepseekKey.value) {
          deepseekKey.value = "BACKEND_KEY";
          deepseekKey.placeholder = "后端已配置 (留空自动使用)";
          deepseekKey.disabled = true;
        }
        if (cfg.has_doubao && !doubaoKey.value) {
          doubaoKey.value = "BACKEND_KEY";
          doubaoKey.placeholder = "后端已配置 (留空自动使用)";
          doubaoKey.disabled = true;
        }
      })
      .catch(() => {}); // silently fail; user can type keys manually
  }
  function saveKeys() {
    const dk = deepseekKey.value.trim();
    const db = doubaoKey.value.trim();
    // If using backend key, don't save placeholder to localStorage
    if (dk === "BACKEND_KEY") {
      localStorage.removeItem("na_deepseek_key");
    } else {
      localStorage.setItem("na_deepseek_key", dk);
    }
    if (db === "BACKEND_KEY") {
      localStorage.removeItem("na_doubao_key");
    } else {
      localStorage.setItem("na_doubao_key", db);
    }
    setStatus("online", "Keys 已保存");
  }

  function getDeepseekKey() {
    const v = deepseekKey.value.trim();
    if (v === "BACKEND_KEY" || v === "") return "BACKEND_KEY";
    return v;
  }

  function getDoubaoKey() {
    const v = doubaoKey.value.trim();
    if (v === "BACKEND_KEY" || v === "") return "BACKEND_KEY";
    return v;
  }
  // (moved above)

  // ──────── UI Helpers ────────
  function setStatus(type, msg) {
    statusBadge.className = "status-badge " + type;
    statusBadge.textContent = msg;
    statusText.textContent = msg;
  }
  function showLoading(text) { loadingText.textContent = text; loadingOverlay.classList.remove("hidden"); }
  function hideLoading()      { loadingOverlay.classList.add("hidden"); }
  function updateCharCount()  { charCount.textContent = novelInput.value.length + " 字"; }
  function escHtml(s) { const d = document.createElement("div"); d.textContent = s; return d.innerHTML; }

  // ──────── Analyze ────────
  async function handleAnalyze() {
    const text = novelInput.value.trim();
    if (!text) { setStatus("error", "请输入小说文本"); return; }
    if (text.length < 50) { setStatus("error", "文本至少50字"); return; }
    const apiKey = getDeepseekKey();
    if (!apiKey) { setStatus("error", "请配置 DeepSeek API Key"); return; }

    showLoading("AI 分析中... (约 10-60 秒)");
    setStatus("busy", "分析中...");
    analyzeBtn.disabled = true;

    try {
      const resp = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, api_key: apiKey }),
      });
      const data = await resp.json();
      if (data.error) { setStatus("error", data.error); hideLoading(); analyzeBtn.disabled = false; return; }
      analysisData = data;
      renderAnalysis(data);
      setStatus("online", "分析完成");
    } catch (err) {
      setStatus("error", "网络错误");
    }
    hideLoading();
    analyzeBtn.disabled = false;
  }

  // ──────── Render Analysis ────────
  function renderAnalysis(data) {
    // Scene tab
    scenePlaceholder.classList.add("hidden");
    sceneContent.classList.remove("hidden");
    renderSegments(data.scene_analysis?.segments || []);
    renderStyle(data.scene_analysis?.visual_style);
    renderScenes(data.scene_analysis?.scenes_mentioned || []);
    renderCharacters(data.scene_analysis?.characters_mentioned || []);

    // Prompts tab
    const sp = data.prompts?.scene_prompts || [];
    const cp = data.prompts?.character_prompts || [];
    if (sp.length > 0 || cp.length > 0) {
      promptPlaceholder.classList.add("hidden");
      promptContent.classList.remove("hidden");
      renderScenePrompts(sp);
      renderCharPrompts(cp);
      promptBadge.textContent = (sp.length + cp.length);
    }

    // Storyboard
    const sb = data.storyboard || [];
    if (sb.length > 0) {
      storyboardPlaceholder.classList.add("hidden");
      storyboardContent.classList.remove("hidden");
      renderStoryboard(sb);
      storyboardBadge.textContent = sb.length;
    }

    generateBtn.disabled = false;
  }

  function renderSegments(segments) {
    segmentsList.innerHTML = segments.map((s) => `
      <div class="segment-card">
        <div class="segment-card-header">
          <span class="segment-id">#${s.id}</span>
          <span class="segment-title">${escHtml(s.title)}</span>
        </div>
        <div class="segment-text">${escHtml(s.start_text)}</div>
        <div class="segment-summary">${escHtml(s.summary)}</div>
      </div>
    `).join("");
  }

  function renderStyle(style) {
    if (!style) { styleCard.textContent = "无数据分析"; return; }
    styleCard.innerHTML = `
      <p><span class="style-label">视觉风格：</span>${escHtml(style.overall_style || "-")}</p>
      <p><span class="style-label">色调：</span>${escHtml(style.color_palette || "-")}</p>
      <p><span class="style-label">氛围：</span>${escHtml(style.mood || "-")}</p>
      <p><span class="style-label">参考作品：</span>${escHtml(style.film_reference || "-")}</p>
    `;
  }

  function renderScenes(scenes) {
    scenesList.innerHTML = scenes.map((s) => `
      <div class="info-card">
        <h5>${escHtml(s.name)}</h5>
        <div class="card-line"><span class="card-label">描述：</span>${escHtml(s.description)}</div>
        <div class="card-line"><span class="card-label">氛围：</span>${escHtml(s.mood)}</div>
      </div>
    `).join("");
  }

  function renderCharacters(chars) {
    charactersList.innerHTML = chars.map((c) => `
      <div class="info-card">
        <h5>${escHtml(c.name)}</h5>
        <div class="card-line"><span class="card-label">外貌：</span>${escHtml(c.appearance)}</div>
        <div class="card-line"><span class="card-label">性格：</span>${escHtml(c.personality)}</div>
        <div class="card-line"><span class="card-label">定位：</span>${escHtml(c.role)}</div>
      </div>
    `).join("");
  }

  // ── Prompts with checkboxes ──
  function renderScenePrompts(prompts) {
    scenePromptList.innerHTML = prompts.map((p, i) => {
      const promptId = "sp-" + i;
      const chineseId = "spc-" + i;
      return `
      <div class="prompt-card" data-idx="${i}">
        <div class="prompt-card-header">
          <div class="prompt-card-header-left">
            <input type="checkbox" class="prompt-checkbox" checked data-name="${escHtml(p.scene_name)}">
            <span>${escHtml(p.scene_name)}</span>
          </div>
          <button class="lang-toggle" data-target="${promptId}">EN/中</button>
        </div>
        <div class="prompt-card-body">
          <label>文生图提示词 (EN)：</label>
          <textarea id="${promptId}" data-field="prompt">${escHtml(p.prompt)}</textarea>
          <label>文生图提示词 (中文)：</label>
          <textarea id="${chineseId}" data-field="chinese_prompt">${escHtml(p.chinese_prompt)}</textarea>
        </div>
      </div>`;
    }).join("");

    // Toggle "selectAll" state
    updateSelectAllState();
    // Wire checkboxes to update selectAll
    document.querySelectorAll(".prompt-checkbox").forEach((cb) => {
      cb.addEventListener("change", updateSelectAllState);
    });
  }

  function renderCharPrompts(prompts) {
    charPromptList.innerHTML = prompts.map((p, i) => {
      const enId = "cp-" + i;
      const cnId = "cpc-" + i;
      return `
      <div class="prompt-card" data-idx="${i}">
        <div class="prompt-card-header">
          <div class="prompt-card-header-left">
            <input type="checkbox" class="prompt-checkbox" checked data-name="${escHtml(p.name)}">
            <span>${escHtml(p.name)}</span>
          </div>
          <button class="lang-toggle" data-target="${enId}">EN/中</button>
        </div>
        <div class="prompt-card-body">
          <label>三视图提示词 (EN)：</label>
          <textarea id="${enId}" data-field="front_view">${escHtml(p.front_view)}</textarea>
          <label>三视图提示词 (中文)：</label>
          <textarea id="${cnId}" data-field="chinese_front_view">${escHtml(p.chinese_front_view)}</textarea>
        </div>
      </div>`;
    }).join("");

    updateSelectAllState();
    document.querySelectorAll(".prompt-checkbox").forEach((cb) => {
      cb.addEventListener("change", updateSelectAllState);
    });
  }

  function updateSelectAllState() {
    const all = document.querySelectorAll(".prompt-checkbox");
    const checked = document.querySelectorAll(".prompt-checkbox:checked");
    if (all.length === 0) return;
    selectAllCheckbox.checked = all.length === checked.length;
    selectAllCheckbox.indeterminate = checked.length > 0 && checked.length < all.length;
  }

  // ── Storyboard ──
  function renderStoryboard(shots) {
    storyboardBody.innerHTML = shots.map((s) => `
      <tr>
        <td contenteditable="true">${s.shot}</td>
        <td contenteditable="true">${escHtml(s.scene || "")}</td>
        <td contenteditable="true">${escHtml(s.shot_type || "")}</td>
        <td contenteditable="true">${escHtml(s.camera_movement || "")}</td>
        <td contenteditable="true">${escHtml(s.composition || "")}</td>
        <td contenteditable="true">${escHtml(s.lighting || "")}</td>
        <td contenteditable="true">${escHtml(s.content || "")}</td>
        <td contenteditable="true">${s.duration_sec ?? ""}</td>
        <td contenteditable="true">${escHtml(s.audio_hint || "")}</td>
      </tr>
    `).join("");
  }

  // ──────── Gather checked prompts ────────
  function gatherCheckedPrompts() {
    const sceneCards = scenePromptList.querySelectorAll(".prompt-card");
    const charCards  = charPromptList.querySelectorAll(".prompt-card");
    const result = [];

    sceneCards.forEach((card) => {
      const cb = card.querySelector(".prompt-checkbox");
      if (!cb || !cb.checked) return;
      const en = card.querySelector("textarea[data-field='prompt']");
      const headerName = cb.dataset.name || "";
      result.push({
        scene_name: headerName,
        prompt: en ? en.value.trim() : "",
        type: "scene",
      });
    });

    charCards.forEach((card) => {
      const cb = card.querySelector(".prompt-checkbox");
      if (!cb || !cb.checked) return;
      const en = card.querySelector("textarea[data-field='front_view']");
      const headerName = cb.dataset.name || "";
      result.push({
        name: headerName,
        front_view: en ? en.value.trim() : "",
        type: "character",
      });
    });

    return result;
  }

  // ──────── Generate Images ────────
  async function handleGenerate() {
    const apiKey = getDoubaoKey();
    if (!apiKey) { setStatus("error", "请先配置豆包 API Key"); return; }

    const checked = gatherCheckedPrompts();
    if (checked.length === 0) { setStatus("error", "请至少勾选一个提示词"); return; }

    const sceneP = checked.filter((p) => p.type === "scene");
    const charP  = checked.filter((p) => p.type === "character");

    const total = checked.length;
    showLoading(`正在生成图片... (0/${total})`);
    setStatus("busy", "生成中...");
    generateBtn.disabled = true;

    // Show gallery tab
    const galleryTab = document.querySelector('[data-tab="gallery"]');
    if (galleryTab) galleryTab.click();
    galleryPlaceholder.classList.add("hidden");
    galleryContent.classList.remove("hidden");

    // Add pending placeholders
    galleryGrid.innerHTML = checked.map((p) => {
      const name = p.scene_name || p.name || "unknown";
      return `
        <div class="gallery-item pending" data-name="${escHtml(name)}">
          <div class="gallery-img-wrap" style="display:flex;align-items:center;justify-content:center;color:var(--text3);font-size:13px;">
            排队中...
          </div>
          <div class="gallery-item-footer">
            <span class="gallery-item-label">${escHtml(name)}</span>
          </div>
        </div>`;
    }).join("");

    try {
      const resp = await fetch("/api/generate-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scene_prompts: sceneP,
          character_prompts: charP,
          api_key: apiKey,
        }),
      });

      const data = await resp.json();
      const results = data.results || [];
      galleryBadge.textContent = results.length;

      galleryGrid.innerHTML = results.map((r) => {
        if (r.error) {
          return `<div class="gallery-item"><div class="gallery-item-error">${escHtml(r.name)}: ${escHtml(r.error)}</div></div>`;
        }
        return `
          <div class="gallery-item" data-url="${escHtml(r.image)}" data-name="${escHtml(r.name)}">
            <div class="gallery-img-wrap" onclick="window.openPreview('${escHtml(r.image)}', '${escHtml(r.name)}')">
              <img src="${escHtml(r.image)}" alt="${escHtml(r.name)}" loading="lazy" onerror="this.parentElement.innerHTML='<span style=color:var(--text3);font-size:13px>加载失败</span>'">
            </div>
            <div class="gallery-item-footer">
              <span class="gallery-item-label">${escHtml(r.name)}</span>
              <div class="gallery-item-actions">
                <button class="gallery-action-btn preview-btn" onclick="window.openPreview('${escHtml(r.image)}', '${escHtml(r.name)}')" title="放大预览">&#128269;</button>
                <button class="gallery-action-btn dl-btn" onclick="window.downloadImage('${escHtml(r.image)}', '${escHtml(r.name)}')" title="下载">&#11015;</button>
                <button class="gallery-action-btn delete-btn" onclick="this.closest('.gallery-item').remove(); updateGalleryBadge();" title="删除">&#128465;</button>
              </div>
            </div>
          </div>`;
      }).join("");

      setStatus("online", `生成完成 (${results.length} 张)`);
    } catch (err) {
      setStatus("error", "生成失败");
    }
    hideLoading();
    generateBtn.disabled = false;
  }

  function updateGalleryBadge() {
    const items = galleryGrid.querySelectorAll(".gallery-item");
    galleryBadge.textContent = items.length;
    if (items.length === 0) {
      galleryContent.classList.add("hidden");
      galleryPlaceholder.classList.remove("hidden");
    }
  }

  function clearGallery() {
    galleryGrid.innerHTML = "";
    galleryContent.classList.add("hidden");
    galleryPlaceholder.classList.remove("hidden");
    galleryBadge.textContent = "0";
  }

  // ──────── Preview modal ────────
  window.openPreview = function (url, name) {
    previewImage.src = url;
    previewTitle.textContent = name || "预览";
    previewModal.classList.remove("hidden");
    downloadBtn.dataset.url = url;
    downloadBtn.dataset.name = name || "image";
  };

  function closeModal() {
    previewModal.classList.add("hidden");
    previewImage.src = "";
  }

  // ──────── Download image ────────
  window.downloadImage = function (url, name) {
    const a = document.createElement("a");
    a.href = url;
    a.download = (name || "image").replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, "_") + ".png";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

})();
