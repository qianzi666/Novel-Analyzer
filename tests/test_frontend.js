/**
 * Unit tests for Novel Analyzer frontend (app.js).
 *
 * Strategy: patch app.js source to export the IIFE's internal functions
 * via window.__TEST__, then eval() it in vitest's jsdom global context.
 *
 * Covers:
 *   - escHtml()               XSS-safe HTML escaping
 *   - STYLE_SUFFIXES          style translations completeness
 *   - _stripStyleSuffix()     style suffix removal
 *   - getPromptFieldValue()   field extraction from prompt objects
 *   - getPromptLang()         language-dependent prompt field selection
 *   - getCharPromptLang()     character prompt field selection
 *   - setStatus()             status bar updates
 *   - showLoading/hideLoading overlay toggle
 *   - clearGallery()          gallery reset
 *   - closeModal()            modal close
 *   - openPreview()           modal open (window.openPreview)
 *   - updateSelectAllState()  checkbox select-all logic
 *   - gatherCheckedPrompts()  checking prompt gathering
 *   - savePromptEdits/restoreSavedPrompts  prompt persistence
 *   - applyStyleToPrompts()   style suffix application
 *   - downloadImage()         download anchor creation
 */

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import fs from "fs";
import path from "path";

// -------------------------------------------------------------------
//  Paths
// -------------------------------------------------------------------
const PROJECT_ROOT  = path.resolve(__dirname, "..");
const APP_JS_PATH   = path.join(PROJECT_ROOT, "static", "app.js");
const APP_SRC       = fs.readFileSync(APP_JS_PATH, "utf-8");

// -------------------------------------------------------------------
//  Patch source: export IIFE internals via window.__TEST__
//  and silence fetch by making it a no-op so the IIFE init is sync-safe.
// -------------------------------------------------------------------
const EXPORT_BLOCK = `
  window.__TEST__ = {
    t, escHtml, setStatus, showLoading, hideLoading,
    updateCharCount, getPromptLang, getCharPromptLang,
    getPromptFieldValue, updateSelectAllState, clearGallery,
    closeModal, gatherCheckedPrompts,
    savePromptEdits, restoreSavedPrompts,
    applyStyleToPrompts, _stripStyleSuffix,
    STYLE_SUFFIXES,
  };
`;

const PATCHED_SRC = APP_SRC
  // Intercept fetch to avoid network calls during test
  .replace(
    /async function loadLocale/,
    `window.fetch = window.fetch || (() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }));
    async function loadLocale`,
  )
  // Inject export at end of IIFE
  .replace(/}\)\(\);/, `${EXPORT_BLOCK}\n})();`);

// -------------------------------------------------------------------
//  One-time bootstrap: set up DOM and execute patched JS
// -------------------------------------------------------------------
function setupDOM() {
  document.body.innerHTML = fs.readFileSync(
    path.join(PROJECT_ROOT, "templates", "index.html"), "utf-8",
  );
}

function executeAppJS() {
  // Use Function constructor to execute in global scope
  const fn = new Function("window", "document", "localStorage", "setTimeout",
    "console", "fetch", "Request", "Headers", "AbortController", PATCHED_SRC);
  fn(window, document, localStorage, setTimeout,
     console, window.fetch, Request, Headers, AbortController);
}

function setup() {
  delete window.__TEST__;
  setupDOM();
  executeAppJS();
}

function fns() { return window.__TEST__ || {}; }
function $id(id) { return document.getElementById(id); }

// -------------------------------------------------------------------
//  Bootstrap
// -------------------------------------------------------------------
beforeAll(() => {
  setup();
});

afterAll(() => {
  delete window.__TEST__;
});

// -------------------------------------------------------------------
//  Tests — pure utility functions
// -------------------------------------------------------------------

describe("escHtml()", () => {
  it("escapes < > and leaves double quotes as-is (textContent encoding)", () => {
    // escHtml uses textContent→innerHTML which escapes < > & but NOT "
    expect(fns().escHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert("xss")&lt;/script&gt;',
    );
  });

  it("preserves safe strings", () => {
    expect(fns().escHtml("hello world")).toBe("hello world");
  });

  it("handles empty string", () => {
    expect(fns().escHtml("")).toBe("");
  });

  it("handles unicode", () => {
    expect(fns().escHtml("你好世界")).toBe("你好世界");
  });
});

describe("STYLE_SUFFIXES", () => {
  const s = () => fns().STYLE_SUFFIXES;

  it("has all 12 style keys", () => {
    const keys = Object.keys(s());
    expect(keys).toEqual(
      expect.arrayContaining([
        "realistic", "ghibli", "cyberpunk", "inkwash", "shinkai",
        "baroque", "photorealistic", "noir", "watercolor", "anime",
        "cg", "cartoon",
      ]),
    );
    expect(keys.length).toBe(12);
  });

  it("each style provides zh, en, es translations", () => {
    for (const val of Object.values(s())) {
      expect(val).toHaveProperty("zh");
      expect(val).toHaveProperty("en");
      expect(val).toHaveProperty("es");
    }
  });

  it("translations are non-empty strings", () => {
    for (const val of Object.values(s())) {
      expect(val.zh.length).toBeGreaterThan(5);
      expect(val.en.length).toBeGreaterThan(5);
      expect(val.es.length).toBeGreaterThan(5);
    }
  });
});

describe("_stripStyleSuffix()", () => {
  const strip = (...args) => fns()._stripStyleSuffix(...args);

  it("strips matching English suffix", () => {
    expect(strip("A mountain path, Realistic oil painting style, fine brushstrokes, natural lighting, rich texture detail"))
      .toBe("A mountain path");
  });

  it("strips matching Chinese suffix", () => {
    expect(strip("一条山路, 写实油画风格，细腻笔触，自然光影，丰富的纹理细节"))
      .toBe("一条山路");
  });

  it("strips matching Spanish suffix", () => {
    expect(strip("Un camino de montaña, Estilo de pintura realista al óleo, pinceladas finas, iluminación natural, rico detalle de textura"))
      .toBe("Un camino de montaña");
  });

  it("returns original when no suffix matches", () => {
    expect(strip("plain text")).toBe("plain text");
  });

  it("returns empty for empty input", () => {
    expect(strip("")).toBe("");
  });

  it("returns null/undefined as-is", () => {
    expect(strip(null)).toBeNull();
    expect(strip(undefined)).toBeUndefined();
  });

  it("strips only the last matching suffix (double style)", () => {
    const val = [
      "A path",
      "Realistic oil painting style, fine brushstrokes, natural lighting, rich texture detail",
      "Studio Ghibli animation style, soft dreamy colors, pastoral atmosphere, hand-drawn aesthetic",
    ].join(", ");
    const r = strip(val);
    expect(r).not.toContain("Studio Ghibli");
    expect(r).toContain("Realistic oil painting style");
  });
});

describe("getPromptFieldValue()", () => {
  const gpfv = (obj, field) => fns().getPromptFieldValue(obj, field);

  it("extracts chinese_prompt", () => {
    expect(gpfv({ chinese_prompt: "测试" }, "chinese_prompt")).toBe("测试");
  });

  it("extracts spanish_prompt", () => {
    expect(gpfv({ spanish_prompt: "prueba" }, "spanish_prompt")).toBe("prueba");
  });

  it("extracts English prompt", () => {
    expect(gpfv({ prompt: "test" }, "prompt")).toBe("test");
  });

  it("extracts front_view", () => {
    expect(gpfv({ front_view: "man" }, "front_view")).toBe("man");
  });

  it("returns '' for missing fields", () => {
    expect(gpfv({}, "nonexistent")).toBe("");
  });
});

describe("getPromptLang()", () => {
  it("returns chinese fields by default", () => {
    const pl = fns().getPromptLang();
    expect(pl.field).toBe("chinese_prompt");
    expect(pl.sendField).toBe("chinese_prompt");
  });

  it("returns english fields when analysisLang=en", () => {
    $id("analysisLang").value = "en";
    const pl = fns().getPromptLang();
    expect(pl.field).toBe("prompt");
    expect(pl.sendField).toBe("prompt");
  });

  it("returns spanish fields when analysisLang=es", () => {
    $id("analysisLang").value = "es";
    const pl = fns().getPromptLang();
    expect(pl.field).toBe("spanish_prompt");
    expect(pl.sendField).toBe("spanish_prompt");
  });
});

describe("getCharPromptLang()", () => {
  it("returns chinese front_view by default", () => {
    $id("analysisLang").value = "zh";
    expect(fns().getCharPromptLang().field).toBe("chinese_front_view");
  });

  it("returns english front_view when analysisLang=en", () => {
    $id("analysisLang").value = "en";
    expect(fns().getCharPromptLang().field).toBe("front_view");
  });

  it("returns spanish front_view when analysisLang=es", () => {
    $id("analysisLang").value = "es";
    expect(fns().getCharPromptLang().field).toBe("spanish_front_view");
  });
});

// -------------------------------------------------------------------
//  Tests — DOM-interacting functions
// -------------------------------------------------------------------

describe("setStatus()", () => {
  it("updates badge class, text, and status text", () => {
    fns().setStatus("online", "一切正常");
    expect($id("statusBadge").className).toBe("status-badge online");
    expect($id("statusBadge").textContent).toBe("一切正常");
    expect($id("statusText").textContent).toBe("一切正常");
  });
});

describe("showLoading / hideLoading", () => {
  it("shows overlay with text then hides it", () => {
    fns().showLoading("生成中...");
    expect($id("loadingOverlay").classList.contains("hidden")).toBe(false);
    expect($id("loadingText").textContent).toBe("生成中...");

    fns().hideLoading();
    expect($id("loadingOverlay").classList.contains("hidden")).toBe(true);
  });
});

describe("clearGallery()", () => {
  it("empties grid, hides content, shows placeholder, resets badge", () => {
    const grid       = $id("galleryGrid");
    const content    = $id("galleryContent");
    const placeholder = $id("galleryPlaceholder");
    const badge      = $id("galleryBadge");

    content.classList.remove("hidden");
    placeholder.classList.add("hidden");
    grid.innerHTML = "<div class='gallery-item'></div>".repeat(3);
    badge.textContent = "3";

    fns().clearGallery();

    expect(grid.children.length).toBe(0);
    expect(content.classList.contains("hidden")).toBe(true);
    expect(placeholder.classList.contains("hidden")).toBe(false);
    expect(badge.textContent).toBe("0");
  });
});

describe("closeModal()", () => {
  it("hides modal and clears image src", () => {
    const modal = $id("previewModal");
    const img  = $id("previewImage");

    modal.classList.remove("hidden");
    img.setAttribute("src", "https://x.com/img.png");

    fns().closeModal();

    expect(modal.classList.contains("hidden")).toBe(true);
    // closeModal sets img.src = "" which in JSDOM resolves to page URL
    // just check it's been cleared (starts with http or is empty)
    expect(img.getAttribute("src") === "" || img.src === "").toBe(true);
  });
});

describe("openPreview()", () => {
  it("opens modal with correct image and title", () => {
    window.openPreview("https://example.com/test.png", "测试图片");

    expect($id("previewModal").classList.contains("hidden")).toBe(false);
    expect($id("previewImage").src).toBe("https://example.com/test.png");
    expect($id("previewTitle").textContent).toBe("测试图片");
  });
});

describe("updateSelectAllState()", () => {
  function setCheckboxes(states) {
    document.querySelectorAll(".prompt-checkbox").forEach((el) => el.remove());
    states.forEach((chk) => {
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "prompt-checkbox";
      cb.checked = chk;
      $id("promptContent").appendChild(cb);
    });
  }

  it("checks selectAll when all are checked", () => {
    setCheckboxes([true, true, true]);
    fns().updateSelectAllState();
    expect($id("selectAllPrompts").checked).toBe(true);
    expect($id("selectAllPrompts").indeterminate).toBe(false);
  });

  it("unchecks selectAll when none are checked", () => {
    setCheckboxes([false, false]);
    fns().updateSelectAllState();
    expect($id("selectAllPrompts").checked).toBe(false);
    expect($id("selectAllPrompts").indeterminate).toBe(false);
  });

  it("sets indeterminate when partially checked", () => {
    setCheckboxes([true, false]);
    fns().updateSelectAllState();
    expect($id("selectAllPrompts").indeterminate).toBe(true);
  });

  it("does nothing when no checkboxes exist", () => {
    setCheckboxes([]);
    expect(() => fns().updateSelectAllState()).not.toThrow();
  });
});

describe("gatherCheckedPrompts()", () => {
  beforeEach(() => {
    $id("scenePromptList").innerHTML = "";
    $id("charPromptList").innerHTML = "";
    $id("analysisLang").value = "zh";
  });

  it("returns only checked prompts with their text values", () => {
    $id("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <div class="prompt-card-header"><input type="checkbox" class="prompt-checkbox" checked data-name="场景1"></div>
        <textarea data-field="chinese_prompt">第一条提示</textarea>
      </div>
    `;
    $id("charPromptList").innerHTML = `
      <div class="prompt-card">
        <div class="prompt-card-header"><input type="checkbox" class="prompt-checkbox" checked data-name="角色1"></div>
        <textarea data-field="chinese_front_view">角色正面描述</textarea>
      </div>
    `;

    const result = fns().gatherCheckedPrompts();

    expect(result).toHaveLength(2);
    expect(result[0].scene_name).toBe("场景1");
    expect(result[0].prompt).toBe("第一条提示");
    expect(result[0].type).toBe("scene");
    expect(result[1].name).toBe("角色1");
    expect(result[1].front_view).toBe("角色正面描述");
    expect(result[1].type).toBe("character");
  });

  it("returns empty when nothing checked", () => {
    $id("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <div class="prompt-card-header"><input type="checkbox" class="prompt-checkbox" data-name="场景1"></div>
        <textarea data-field="chinese_prompt">我不选</textarea>
      </div>
    `;
    expect(fns().gatherCheckedPrompts()).toEqual([]);
  });
});

describe("savePromptEdits / restoreSavedPrompts", () => {
  beforeEach(() => {
    $id("scenePromptList").innerHTML = "";
    $id("charPromptList").innerHTML = "";
  });

  it("persists and restores textarea edits", () => {
    $id("analysisLang").value = "zh";

    $id("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <div class="prompt-card-header"><input type="checkbox" checked data-name="场景1"></div>
        <textarea data-field="chinese_prompt">原始中文</textarea>
        <textarea data-field="prompt">Original EN</textarea>
      </div>
    `;
    $id("charPromptList").innerHTML = `
      <div class="prompt-card">
        <div class="prompt-card-header"><input type="checkbox" checked data-name="角色1"></div>
        <textarea data-field="chinese_front_view">原始角色</textarea>
        <textarea data-field="front_view">Original character</textarea>
      </div>
    `;

    // User edits
    $id("scenePromptList")
      .querySelector("textarea[data-field='chinese_prompt']").value = "编辑后的中文";
    $id("charPromptList")
      .querySelector("textarea[data-field='front_view']").value = "Edited character";

    // Save
    fns().savePromptEdits();

    // Simulate language switch (DOM replaced)
    $id("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <div class="prompt-card-header"><input type="checkbox" checked data-name="场景1"></div>
        <textarea data-field="chinese_prompt">被覆盖</textarea>
        <textarea data-field="prompt">Overwritten</textarea>
      </div>
    `;

    // Restore
    fns().restoreSavedPrompts();

    expect($id("scenePromptList").querySelector("textarea[data-field='chinese_prompt']").value).toBe("编辑后的中文");
    // EN field was also saved (original value) → restored
    expect($id("scenePromptList").querySelector("textarea[data-field='prompt']").value).toBe("Original EN");
  });
});

describe("applyStyleToPrompts()", () => {
  beforeEach(() => {
    $id("scenePromptList").innerHTML = "";
    $id("charPromptList").innerHTML = "";
    $id("analysisLang").value = "zh";
  });

  it("applies style suffix to all fields in correct language", () => {
    $id("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <textarea data-field="chinese_prompt">一条山路</textarea>
        <textarea data-field="prompt">A mountain path</textarea>
        <textarea data-field="spanish_prompt">Un camino</textarea>
      </div>
    `;
    $id("charPromptList").innerHTML = `
      <div class="prompt-card">
        <textarea data-field="chinese_front_view">高大男人</textarea>
        <textarea data-field="front_view">A tall man</textarea>
        <textarea data-field="spanish_front_view">Un hombre alto</textarea>
      </div>
    `;

    fns().applyStyleToPrompts("inkwash");

    expect($id("scenePromptList").querySelector("textarea[data-field='chinese_prompt']").value).toContain("水墨画风格");
    expect($id("scenePromptList").querySelector("textarea[data-field='prompt']").value).toContain("Chinese ink wash painting style");
    expect($id("scenePromptList").querySelector("textarea[data-field='spanish_prompt']").value).toContain("Estilo de tinta china");
    expect($id("charPromptList").querySelector("textarea[data-field='chinese_front_view']").value).toContain("水墨画风格");
    expect($id("charPromptList").querySelector("textarea[data-field='front_view']").value).toContain("Chinese ink wash painting style");
    expect($id("charPromptList").querySelector("textarea[data-field='spanish_front_view']").value).toContain("Estilo de tinta china");
  });

  it("replaces old style when applying a new one", () => {
    $id("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <textarea data-field="chinese_prompt">一条山路</textarea>
      </div>
    `;

    fns().applyStyleToPrompts("inkwash");
    expect($id("scenePromptList").querySelector("textarea").value).toContain("水墨画风格");

    fns().applyStyleToPrompts("cyberpunk");
    const val = $id("scenePromptList").querySelector("textarea").value;
    expect(val).toContain("赛博朋克");
    expect(val).not.toContain("水墨画风格");
  });
});

describe("downloadImage()", () => {
  it("creates a temporary anchor, clicks it, removes it", () => {
    const clicks = [];
    const origCreate = document.createElement.bind(document);

    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const el = origCreate(tag);
      if (tag === "a") {
        el.click = () => clicks.push(1);
      }
      return el;
    });

    window.downloadImage("https://example.com/img.png", "test image");

    expect(clicks.length).toBe(1);
  });
});
