(function () {
  "use strict";

  // ──────── i18n ────────
  let currentLang = localStorage.getItem("na_lang") || "zh";
  let translations = {};

  function t(key, params) {
    let val = translations[key] || key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        val = val.replace(new RegExp("\\{" + k + "\\}", "g"), v);
      }
    }
    return val;
  }

  async function loadLocale(lang) {
    try {
      const resp = await fetch("/api/locales/" + lang);
      if (!resp.ok) throw new Error("locale not found");
      translations = await resp.json();
      currentLang = lang;
      localStorage.setItem("na_lang", lang);
      applyTranslations();
      // Update lang label on the switcher button
      document.getElementById("langLabel").textContent = translations["lang.name"] || lang;
      // Update active state in dropdown
      document.querySelectorAll(".lang-option").forEach((opt) => {
        opt.classList.toggle("active", opt.dataset.lang === lang);
      });
      // Update HTML lang attribute
      document.documentElement.lang = lang;
      // Refresh dynamic content if analysis data exists
      if (analysisData) {
        renderAnalysis(analysisData);
        if (savedPromptData) restoreSavedPrompts();
        // Re-apply the currently selected style
        if (currentStyle) {
          setTimeout(function() { applyStyleToPrompts(currentStyle); }, 50);
        }
      }
    } catch (e) {
      console.warn("Failed to load locale:", lang, e);
    }
  }

  function applyTranslations() {
    // data-i18n elements — replace textContent
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.dataset.i18n;
      const attr = el.dataset.i18nAttr;
      if (attr) {
        // Translate an attribute (title, placeholder, etc.)
        el.setAttribute(attr, t(key));
      } else {
        el.textContent = t(key);
      }
    });
    // Update input placeholders that need translation
    updatePlaceholders();
    // Update tab badges are handled by re-render
  }

  function updatePlaceholders() {
    const input = document.getElementById("novelInput");
    if (input) {
      input.placeholder = t("input.placeholder");
    }
  }

  // ──────── State ────────
  let analysisData = null;
  let originalScenePrompts = [];       // EN
  let originalCharPrompts = [];        // EN
  let originalScenePromptsCN = [];     // 中文
  let originalCharPromptsCN = [];      // 中文
  let originalScenePromptsES = [];     // ES
  let originalCharPromptsES = [];      // ES
  let currentStyle = null;
  let savedPromptData = null;

  // ──────── DOM ────────
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  const novelInput       = $("#novelInput");
  const charCount        = $("#charCount");
  const analyzeBtn       = $("#analyzeBtn");
  const generateBtn      = $("#generateBtn");
  const deepseekModel    = $("#deepseekModel");
  const doubaoModel      = $("#doubaoModel");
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

  // Analysis language selector
  const analysisLang  = $("#analysisLang");
  // Restore saved analysis language
  const savedAnalysisLang = localStorage.getItem("na_analysis_lang");
  if (savedAnalysisLang) analysisLang.value = savedAnalysisLang;
  analysisLang.addEventListener("change", function() {
    localStorage.setItem("na_analysis_lang", analysisLang.value);
    // Re-render prompts to show the correct language pair
    if (analysisData) {
      renderAnalysis(analysisData);
      if (savedPromptData) restoreSavedPrompts();
      if (currentStyle) {
        setTimeout(function() { applyStyleToPrompts(currentStyle); }, 50);
      }
    }
  });

  // Language switcher
  const langBtn       = $("#langBtn");
  const langDropdown  = $("#langDropdown");

  // ──────── Init ────────
  // Load locale first, then keys and config
  loadLocale(currentLang).then(function() {
    loadModelPrefs();
  });

  novelInput.addEventListener("input", updateCharCount);
  analyzeBtn.addEventListener("click", handleAnalyze);
  generateBtn.addEventListener("click", handleGenerate);
  deleteAllBtn.addEventListener("click", clearGallery);
  if (deepseekModel) {
    deepseekModel.addEventListener("change", function() {
      localStorage.setItem("na_ds_model", deepseekModel.value);
    });
  }
  if (doubaoModel) {
    doubaoModel.addEventListener("change", function() {
      localStorage.setItem("na_db_model", doubaoModel.value);
    });
  }

  // Auto-save prompts on input
  document.addEventListener("input", function(e) {
    if (e.target.matches(".prompt-card textarea")) {
      savePromptEdits();
    }
  });

  // Language switcher
  langBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    langDropdown.classList.toggle("hidden");
  });
  document.addEventListener("click", () => {
    langDropdown.classList.add("hidden");
  });
  langDropdown.addEventListener("click", (e) => {
    const opt = e.target.closest(".lang-option");
    if (!opt) return;
    const lang = opt.dataset.lang;
    loadLocale(lang);
    langDropdown.classList.add("hidden");
  });

  // Style picker
  const stylePickerGrid = $("#stylePickerGrid");
  if (stylePickerGrid) {
    stylePickerGrid.addEventListener("click", (e) => {
      const btn = e.target.closest(".style-btn");
      if (!btn) return;
      const style = btn.dataset.style;
      if (!style) return;
      // Update active state
      stylePickerGrid.querySelectorAll(".style-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentStyle = style;
      applyStyleToPrompts(style);
    });
  }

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
  function loadModelPrefs() {
    var ds = localStorage.getItem("na_ds_model");
    if (deepseekModel && ds && deepseekModel.querySelector('option[value="' + ds + '"]')) deepseekModel.value = ds;
    var db = localStorage.getItem("na_db_model");
    if (doubaoModel && db && doubaoModel.querySelector('option[value="' + db + '"]')) doubaoModel.value = db;
  }

  // ──────── UI Helpers ────────
  function setStatus(type, msg) {
    statusBadge.className = "status-badge " + type;
    statusBadge.textContent = msg;
    statusText.textContent = msg;
  }

  function showLoading(text) {
    loadingText.textContent = text;
    loadingOverlay.classList.remove("hidden");
  }

  function hideLoading() {
    loadingOverlay.classList.add("hidden");
  }

  function updateCharCount() {
    const count = novelInput.value.length;
    const suffix = t("input.charCount", { count: count });
    charCount.textContent = suffix;
  }

  function escHtml(s) {
    const d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }

  // ──────── Analyze ────────
  async function handleAnalyze() {
    const text = novelInput.value.trim();
    if (!text) { setStatus("error", t("status.error_noText")); return; }
    if (text.length < 50) { setStatus("error", t("status.error_tooShort")); return; }

    showLoading(t("loading.analyzing"));
    setStatus("busy", t("status.analyzing"));
    analyzeBtn.disabled = true;

    try {
      const prompt_lang = analysisLang ? analysisLang.value : "zh";
      const deepseek_model = deepseekModel ? deepseekModel.value : "flash";
      const resp = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, prompt_lang, deepseek_model }),
      });
      const data = await resp.json();
      if (data.error) { setStatus("error", data.error); hideLoading(); analyzeBtn.disabled = false; return; }
      analysisData = data;
      renderAnalysis(data);
      setStatus("online", t("status.analysisDone"));
    } catch (err) {
      setStatus("error", t("status.error_network"));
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
    var vs = data.scene_analysis?.visual_style;
    if (vs) {
      renderStyle(vs);
      $("#visualStyleSection").classList.remove("hidden");
    } else {
      $("#visualStyleSection").classList.add("hidden");
    }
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
    if (!style) { styleCard.textContent = t("analysis.notAvailable"); return; }
    styleCard.innerHTML = `
      <p><span class="style-label">${t("style.overall")}：</span>${escHtml(style.overall_style || "-")}</p>
      <p><span class="style-label">${t("style.palette")}：</span>${escHtml(style.color_palette || "-")}</p>
      <p><span class="style-label">${t("style.mood")}：</span>${escHtml(style.mood || "-")}</p>
      <p><span class="style-label">${t("style.filmRef")}：</span>${escHtml(style.film_reference || "-")}</p>
    `;
  }

  function renderScenes(scenes) {
    scenesList.innerHTML = scenes.map((s) => `
      <div class="info-card">
        <h5>${escHtml(s.name)}</h5>
        <div class="card-line"><span class="card-label">${t("card.description")}：</span>${escHtml(s.description)}</div>
        <div class="card-line"><span class="card-label">${t("card.mood")}：</span>${escHtml(s.mood)}</div>
      </div>
    `).join("");
  }

  function renderCharacters(chars) {
    charactersList.innerHTML = chars.map((c) => `
      <div class="info-card">
        <h5>${escHtml(c.name)}</h5>
        <div class="card-line"><span class="card-label">${t("card.appearance")}：</span>${escHtml(c.appearance)}</div>
        <div class="card-line"><span class="card-label">${t("card.personality")}：</span>${escHtml(c.personality)}</div>
        <div class="card-line"><span class="card-label">${t("card.role")}：</span>${escHtml(c.role)}</div>
      </div>
    `).join("");
  }

  // ── Prompts with checkboxes ──
  function getPromptLang() {
    var al = analysisLang ? analysisLang.value : "zh";
    if (al === "en") return {label: "prompt.scenePrompt", field: "prompt", sendField: "prompt"};
    if (al === "es") return {label: "prompt.spanishPrompt", field: "spanish_prompt", sendField: "spanish_prompt"};
    return {label: "prompt.chinesePrompt", field: "chinese_prompt", sendField: "chinese_prompt"};
  }

  function getCharPromptLang() {
    var al = analysisLang ? analysisLang.value : "zh";
    if (al === "en") return {label: "prompt.charFrontView", field: "front_view", sendField: "front_view"};
    if (al === "es") return {label: "prompt.spanishFrontView", field: "spanish_front_view", sendField: "spanish_front_view"};
    return {label: "prompt.chineseFrontView", field: "chinese_front_view", sendField: "chinese_front_view"};
  }

  function getPromptFieldValue(p, field) {
    if (field === "prompt") return p.prompt || "";
    if (field === "chinese_prompt") return p.chinese_prompt || "";
    if (field === "spanish_prompt") return p.spanish_prompt || "";
    if (field === "front_view") return p.front_view || "";
    if (field === "chinese_front_view") return p.chinese_front_view || "";
    if (field === "spanish_front_view") return p.spanish_front_view || "";
    return "";
  }

  function renderScenePrompts(prompts) {
    originalScenePrompts = prompts.map(function(p) { return {scene_name: p.scene_name, prompt: p.prompt, chinese_prompt: p.chinese_prompt}; });
    originalScenePromptsCN = prompts.map(function(p) { return {scene_name: p.scene_name, chinese_prompt: p.chinese_prompt}; });
    originalScenePromptsES = prompts.map(function(p) { return {scene_name: p.scene_name, spanish_prompt: p.spanish_prompt || ""}; });

    var pl = getPromptLang();

    scenePromptList.innerHTML = prompts.map(function(p, i) {
      var val = getPromptFieldValue(p, pl.field);
      return [
      '<div class="prompt-card" data-idx="' + i + '">',
        '<div class="prompt-card-header">',
          '<div class="prompt-card-header-left">',
            '<input type="checkbox" class="prompt-checkbox" checked data-name="' + escHtml(p.scene_name) + '">',
            '<span>' + escHtml(p.scene_name) + '</span>',
          '</div>',
        '</div>',
        '<div class="prompt-card-body">',
          '<label>' + t(pl.label) + '</label>',
          '<textarea data-field="' + pl.field + '" data-idx="' + i + '" data-type="scene">' + escHtml(val) + '</textarea>',
        '</div>',
      '</div>'].join("");
    }).join("");

    updateSelectAllState();
    document.querySelectorAll(".prompt-checkbox").forEach(function(cb) {
      cb.addEventListener("change", updateSelectAllState);
    });
  }

  function renderCharPrompts(prompts) {
    originalCharPrompts = prompts.map(function(p) { return {name: p.name, front_view: p.front_view, chinese_front_view: p.chinese_front_view}; });
    originalCharPromptsCN = prompts.map(function(p) { return {name: p.name, chinese_front_view: p.chinese_front_view}; });
    originalCharPromptsES = prompts.map(function(p) { return {name: p.name, spanish_front_view: p.spanish_front_view || ""}; });

    var pl = getCharPromptLang();

    charPromptList.innerHTML = prompts.map(function(p, i) {
      var val = getPromptFieldValue(p, pl.field);
      return [
      '<div class="prompt-card" data-idx="' + i + '">',
        '<div class="prompt-card-header">',
          '<div class="prompt-card-header-left">',
            '<input type="checkbox" class="prompt-checkbox" checked data-name="' + escHtml(p.name) + '">',
            '<span>' + escHtml(p.name) + '</span>',
          '</div>',
        '</div>',
        '<div class="prompt-card-body">',
          '<label>' + t(pl.label) + '</label>',
          '<textarea data-field="' + pl.field + '" data-idx="' + i + '" data-type="char">' + escHtml(val) + '</textarea>',
        '</div>',
      '</div>'].join("");
    }).join("");

    updateSelectAllState();
    document.querySelectorAll(".prompt-checkbox").forEach(function(cb) {
      cb.addEventListener("change", updateSelectAllState);
    });
  }

  var STYLE_SUFFIXES = {
    realistic: {en: "Realistic oil painting style, fine brushstrokes, natural lighting, rich texture detail", zh: "写实油画风格，细腻笔触，自然光影，丰富的纹理细节", es: "Estilo de pintura realista al óleo, pinceladas finas, iluminación natural, rico detalle de textura"},
    ghibli: {en: "Studio Ghibli animation style, soft dreamy colors, pastoral atmosphere, hand-drawn aesthetic", zh: "吉卜力动画风格，柔和梦幻色彩，田园氛围，手绘质感", es: "Estilo de animación Studio Ghibli, colores suaves y oníricos, atmósfera pastoral, estética dibujada a mano"},
    cyberpunk: {en: "Cyberpunk style, neon lighting, dark background, futuristic tech aesthetic, high contrast", zh: "赛博朋克风格，霓虹灯光，暗调背景，未来科技感，高对比度", es: "Estilo cyberpunk, iluminación de neón, fondo oscuro, estética tecnológica futurista, alto contraste"},
    inkwash: {en: "Chinese ink wash painting style, black-white-gray palette, negative space, brushstroke texture", zh: "水墨画风格，黑白灰基调，意境留白，毛笔笔触", es: "Estilo de tinta china, paleta blanco-negro-gris, espacio negativo, textura de pincel"},
    shinkai: {en: "Makoto Shinkai animation style, exquisite lighting, vivid blue skies, translucent atmosphere, beautiful scenery", zh: "新海诚动画风格，极致光影，湛蓝天穹，透明感，唯美场景", es: "Estilo de animación Makoto Shinkai, iluminación exquisita, cielos azules vívidos, atmósfera traslúcida, paisajes hermosos"},
    baroque: {en: "Baroque painting style, strong chiaroscuro, dramatic lighting, rich colors, Caravaggio-esque", zh: "巴洛克绘画风格，强烈的明暗对比，戏剧性光影，浓郁色彩，卡拉瓦乔式", es: "Estilo de pintura barroca, claro-oscuro intenso, iluminación dramática, colores ricos, al estilo Caravaggio"},
    photorealistic: {en: "Photorealistic style, hyper-detailed, natural material textures, realistic lighting and shadows", zh: "照片级写实风格，超精细细节，自然材质质感，逼真光影", es: "Estilo fotorrealista, hiperdetallado, texturas de materiales naturales, iluminación y sombras realistas"},
    noir: {en: "Film noir style, high-contrast black and white, hard shadows, smoky atmosphere, suspenseful mood", zh: "黑色电影风格，高对比黑白，硬朗阴影，烟雾弥漫，悬疑氛围", es: "Estilo de cine negro, blanco y negro de alto contraste, sombras duras, atmósfera ahumada, ambiente de suspense"},
    watercolor: {en: "Watercolor painting style, soft color washes, translucent layers, paper texture", zh: "水彩画风格，柔和的色彩晕染，半透明层次，纸张纹理", es: "Estilo de acuarela, lavados de color suaves, capas traslúcidas, textura de papel"},
    anime: {en: "Japanese anime style, cel shading, bold outlines, vibrant colors, expressive eyes, dynamic poses", zh: "日式动漫风格，赛璐珞上色，粗线条描边，鲜艳色彩，大眼睛表情丰富，动态姿势", es: "Estilo anime japonés, sombreado cel, contornos marcados, colores vibrantes, ojos expresivos, poses dinámicas"},
    cg: {en: "CG render style, 3D computer graphics, smooth surfaces, realistic materials, global illumination, high detail", zh: "CG渲染风格，三维电脑图形，光滑表面，真实材质，全局光照，高细节", es: "Estilo CG, gráficos 3D por computadora, superficies suaves, materiales realistas, iluminación global, alto detalle"},
    cartoon: {en: "American cartoon style, exaggerated features, thick outlines, flat colors, comic aesthetic, playful", zh: "美式卡通风格，夸张特征，粗轮廓线，平涂色彩，漫画美学，俏皮", es: "Estilo caricatura estadounidense, rasgos exagerados, contornos gruesos, colores planos, estética de cómic, divertido"},
  };

  // ──────── Save / Restore user edits ────────
  function savePromptEdits() {
    /* Only save fields whose textarea actually exists in the DOM.
       This prevents empty-string overrides when switching languages. */
    function _readFields(container, fieldNames) {
      var cards = container.querySelectorAll(".prompt-card");
      var result = [];
      cards.forEach(function(card) {
        var obj = {};
        fieldNames.forEach(function(f) {
          var ta = card.querySelector("textarea[data-field='" + f + "']");
          if (ta) obj[f] = ta.value;
        });
        result.push(obj);
      });
      return result;
    }

    savedPromptData = {
      scenes: _readFields(scenePromptList, ["prompt", "chinese_prompt", "spanish_prompt"]),
      chars:  _readFields(charPromptList,  ["front_view", "chinese_front_view", "spanish_front_view"]),
    };
  }

  function restoreSavedPrompts() {
    if (!savedPromptData) return;

    scenePromptList.querySelectorAll(".prompt-card").forEach(function(card, i) {
      if (!savedPromptData.scenes[i]) return;
      var fields = savedPromptData.scenes[i];
      Object.keys(fields).forEach(function(key) {
        var val = fields[key];
        if (!val) return; // skip empty fields
        var ta = card.querySelector("textarea[data-field='" + key + "']");
        if (ta) ta.value = val;
      });
    });

    charPromptList.querySelectorAll(".prompt-card").forEach(function(card, i) {
      if (!savedPromptData.chars[i]) return;
      var fields = savedPromptData.chars[i];
      Object.keys(fields).forEach(function(key) {
        var val = fields[key];
        if (!val) return; // skip empty fields
        var ta = card.querySelector("textarea[data-field='" + key + "']");
        if (ta) ta.value = val;
      });
    });
  }

  function _stripStyleSuffix(val) {
    /* Remove any known style suffix from the end of a prompt string.
       Only strips the LAST occurrence to avoid over-stripping. */
    if (!val) return val;
    for (var s in STYLE_SUFFIXES) {
      var suffixes = STYLE_SUFFIXES[s];
      for (var lang in suffixes) {
        var suffix = ", " + suffixes[lang];
        if (val.endsWith(suffix)) {
          return val.slice(0, -suffix.length);
        }
      }
    }
    return val;
  }

  function applyStyleToPrompts(style) {
    const sfx = STYLE_SUFFIXES[style];
    if (!sfx) return;

    /* Helper: get the language key for a given data-field */
    function _fieldLang(field) {
      if (field === "prompt" || field === "front_view") return "en";
      if (field.startsWith("chinese")) return "zh";
      if (field.startsWith("spanish")) return "es";
      return "en";
    }

    /* Strip old style from current textarea value, then append new one */
    scenePromptList.querySelectorAll(".prompt-card").forEach(function(card) {
      ["prompt", "chinese_prompt", "spanish_prompt"].forEach(function(field) {
        var ta = card.querySelector("textarea[data-field='" + field + "']");
        if (!ta) return;
        var base = _stripStyleSuffix(ta.value);
        ta.value = base + ", " + sfx[_fieldLang(field)];
      });
    });

    charPromptList.querySelectorAll(".prompt-card").forEach(function(card) {
      ["front_view", "chinese_front_view", "spanish_front_view"].forEach(function(field) {
        var ta = card.querySelector("textarea[data-field='" + field + "']");
        if (!ta) return;
        var base = _stripStyleSuffix(ta.value);
        ta.value = base + ", " + sfx[_fieldLang(field)];
      });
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
    var sceneCards = scenePromptList.querySelectorAll(".prompt-card");
    var charCards  = charPromptList.querySelectorAll(".prompt-card");
    var result = [];

    var pl = getPromptLang();
    var sceneField = pl.sendField;
    var charField = getCharPromptLang().sendField;

    sceneCards.forEach(function(card) {
      var cb = card.querySelector(".prompt-checkbox");
      if (!cb || !cb.checked) return;
      var ta = card.querySelector("textarea[data-field='" + sceneField + "']");
      var headerName = cb.dataset.name || "";
      result.push({
        scene_name: headerName,
        prompt: ta ? ta.value.trim() : "",
        type: "scene",
      });
    });

    charCards.forEach(function(card) {
      var cb = card.querySelector(".prompt-checkbox");
      if (!cb || !cb.checked) return;
      var ta = card.querySelector("textarea[data-field='" + charField + "']");
      var headerName = cb.dataset.name || "";
      result.push({
        name: headerName,
        front_view: ta ? ta.value.trim() : "",
        type: "character",
      });
    });

    return result;
  }

  // ──────── Generate Images ────────
  async function handleGenerate() {
    const checked = gatherCheckedPrompts();
    if (checked.length === 0) { setStatus("error", t("status.error_noPrompt")); return; }

    const sceneP = checked.filter((p) => p.type === "scene");
    const charP  = checked.filter((p) => p.type === "character");

    const total = checked.length;
    showLoading(t("loading.generating", { done: 0, total: total }));
    setStatus("busy", t("status.generating"));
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
            ${escHtml(t("gallery.pending"))}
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
          doubao_model: doubaoModel ? doubaoModel.value : "seedream45",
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
              <img src="${escHtml(r.image)}" alt="${escHtml(r.name)}" loading="lazy" onerror="this.parentElement.innerHTML='<span style=color:var(--text3);font-size:13px>${escHtml(t("gallery.loadFailed"))}</span>'">
            </div>
            <div class="gallery-item-footer">
              <span class="gallery-item-label">${escHtml(r.name)}</span>
              <div class="gallery-item-actions">
                <button class="gallery-action-btn preview-btn" onclick="window.openPreview('${escHtml(r.image)}', '${escHtml(r.name)}')" title="${escHtml(t("gallery.preview"))}">&#128269;</button>
                <button class="gallery-action-btn dl-btn" onclick="window.downloadImage('${escHtml(r.image)}', '${escHtml(r.name)}')" title="${escHtml(t("gallery.download"))}">&#11015;</button>
                <button class="gallery-action-btn delete-btn" onclick="this.closest('.gallery-item').remove(); updateGalleryBadge();" title="${escHtml(t("gallery.delete"))}">&#128465;</button>
              </div>
            </div>
          </div>`;
      }).join("");

      setStatus("online", t("status.generateDone", { count: results.length }));
    } catch (err) {
      setStatus("error", t("status.error_network"));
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
    previewTitle.textContent = name || t("modal.preview");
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
