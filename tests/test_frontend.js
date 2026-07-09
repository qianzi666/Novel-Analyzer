// Novel Analyzer 前端核心单元测试。
// 只测最关键的逻辑，模拟一人一天产出。

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "fs";
import path from "path";

const APP_SRC = fs.readFileSync(
  path.join(path.resolve(__dirname, ".."), "static", "app.js"), "utf-8",
);

const EXPORT = `window.__TEST__={t,escHtml,setStatus,showLoading,hideLoading,clearGallery,closeModal,gatherCheckedPrompts,applyStyleToPrompts,_stripStyleSuffix,STYLE_SUFFIXES};`;
const PATCHED = APP_SRC.replace(/}\)\(\);/, `${EXPORT}\n})();`);

function $(id) { return document.getElementById(id); }

beforeAll(() => {
  // document.write 重建完整文档
  document.write('<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body>'
    + '<div id="statusBadge" class="status-badge"></div>'
    + '<span id="statusText"></span>'
    + '<div id="loadingOverlay" class="hidden"><p id="loadingText"></p></div>'
    + '<div id="previewModal" class="hidden"><img id="previewImage" src=""><span id="previewTitle"></span></div>'
    + '<select id="analysisLang"><option value="zh" selected>中文</option><option value="en">English</option><option value="es">Español</option></select>'
    + '<div id="galleryGrid"></div><div id="galleryContent" class="hidden"></div><div id="galleryPlaceholder"></div>'
    + '<span id="galleryBadge">0</span>'
    + '<div id="scenePromptList"></div><div id="charPromptList"></div><div id="promptContent"></div>'
    + '<input type="checkbox" id="selectAllPrompts"><textarea id="novelInput"></textarea><span id="charCount">0</span>'
    + '<button id="analyzeBtn"></button><button id="generateBtn" disabled></button><button id="deleteAllImagesBtn"></button>'
    + '<select id="deepseekModel"><option value="flash">Flash</option></select>'
    + '<select id="doubaoModel"><option value="seedream45">4.5</option></select>'
    + '<div id="stylePickerGrid"></div><div id="langBtn"></div>'
    + '<div id="langDropdown" class="hidden"></div><div id="langLabel">中文</div>'
    + '<button id="closePreviewBtn"></button><button id="downloadBtn"></button>'
    + '<div id="promptBadge"></div><div id="storyboardBadge"></div><div id="tabBar"></div>'
    + '<div id="scenePlaceholder"></div><div id="sceneContent" class="hidden"></div>'
    + '<div id="segmentsList"></div><div id="styleCard"></div>'
    + '<div id="scenesList"></div><div id="charactersList"></div>'
    + '<div id="storyboardPlaceholder"></div><div id="storyboardContent" class="hidden"></div><div id="storyboardBody"></div>'
    + '</body></html>');
  document.close();

  window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  $("analysisLang").value = "zh";
  eval(PATCHED);
});

afterAll(() => { delete window.__TEST__; });

function f() { return window.__TEST__; }

// ──────── 核心测试 ────────

describe("工具函数", () => {
  it("escHtml 转义尖括号", () => {
    expect(f().escHtml('<script>alert(1)</script>'))
      .toBe("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("STYLE_SUFFIXES 12种风格都有三语翻译", () => {
    const keys = Object.keys(f().STYLE_SUFFIXES);
    expect(keys.length).toBe(12);
    for (const v of Object.values(f().STYLE_SUFFIXES)) {
      expect(v).toHaveProperty("zh");
      expect(v).toHaveProperty("en");
      expect(v).toHaveProperty("es");
    }
  });

  it("_stripStyleSuffix 去掉末尾风格后缀", () => {
    expect(f()._stripStyleSuffix(
      "a cat, Realistic oil painting style, fine brushstrokes, natural lighting, rich texture detail",
    )).toBe("a cat");
  });
});

describe("风格切换", () => {
  it("applyStyleToPrompts 给提示词加风格描述", () => {
    $("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <textarea data-field="chinese_prompt">一条山路</textarea>
        <textarea data-field="prompt">A mountain path</textarea>
      </div>`;
    f().applyStyleToPrompts("inkwash");
    const zh = $("scenePromptList").querySelector("textarea[data-field='chinese_prompt']").value;
    const en = $("scenePromptList").querySelector("textarea[data-field='prompt']").value;
    expect(zh).toContain("水墨画风格");
    expect(en).toContain("Chinese ink wash");
  });
});

describe("提示词收集", () => {
  it("gatherCheckedPrompts 只收勾选的", () => {
    $("scenePromptList").innerHTML = `
      <div class="prompt-card">
        <input type="checkbox" class="prompt-checkbox" checked data-name="场景1">
        <textarea data-field="chinese_prompt">山间小路</textarea>
      </div>
      <div class="prompt-card">
        <input type="checkbox" class="prompt-checkbox" data-name="场景2">
        <textarea data-field="chinese_prompt">跳过</textarea>
      </div>`;
    const r = f().gatherCheckedPrompts();
    expect(r.length).toBe(1);
    expect(r[0].scene_name).toBe("场景1");
    expect(r[0].prompt).toBe("山间小路");
  });
});

describe("UI 操作", () => {
  it("openPreview / closeModal 打开再关闭预览", () => {
    window.openPreview("https://x.com/img.png", "测试图");
    expect($("previewModal").classList.contains("hidden")).toBe(false);
    f().closeModal();
    expect($("previewModal").classList.contains("hidden")).toBe(true);
  });

  it("setStatus 更新状态栏", () => {
    f().setStatus("online", "就绪");
    expect($("statusBadge").className).toBe("status-badge online");
    expect($("statusText").textContent).toBe("就绪");
  });

  it("clearGallery 清空图片列表", () => {
    $("galleryGrid").innerHTML = "<div class='gallery-item'>A</div>";
    f().clearGallery();
    expect($("galleryGrid").children.length).toBe(0);
  });
});
