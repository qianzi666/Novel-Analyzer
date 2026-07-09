#!/usr/bin/env python3
"""Novel Analyzer — AI-powered novel analysis, storyboarding & image generation."""

import os
import json
import threading
import webbrowser
from flask import Flask, render_template, request, jsonify, send_file
import requests

app = Flask(__name__)

# ── Load encrypted secrets (fallback: env vars) ──
try:
    from manage_secrets import read_secrets
    _s = read_secrets()
except Exception:
    _s = {}

DEEPSEEK_API_KEY = _s.get("deepseek", "") or os.environ.get("DEEPSEEK_API_KEY", "")
DOUBAO_API_KEY   = _s.get("doubao", "")   or os.environ.get("DOUBAO_API_KEY", "")

def _reload_secrets():
    """Reload keys from encrypted file (after user runs manage_secrets.py)."""
    global DEEPSEEK_API_KEY, DOUBAO_API_KEY
    try:
        from manage_secrets import read_secrets
        s = read_secrets()
        if s.get("deepseek"): DEEPSEEK_API_KEY = s["deepseek"]
        if s.get("doubao"):   DOUBAO_API_KEY = s["doubao"]
    except Exception:
        pass

DEEPSEEK_URL = "https://api.deepseek.com/chat/completions"

# ── Doubao (豆包/火山引擎) ──
DOUBAO_URL = "https://ark.cn-beijing.volces.com/api/v3/images/generations"
DOUBAO_MODEL = "doubao-seedream-4-5-251128"

# ── Model Configuration ──
# Add new models here following the same format
DEEPSEEK_MODELS = {
    "flash": {"label": "DeepSeek V4 Flash", "model": "deepseek-v4-flash"},
    "pro":   {"label": "DeepSeek V4 Pro",   "model": "deepseek-v4-pro"},
}

DOUBAO_MODELS = {
    "seedream4":  {"label": "Doubao Seedream 4.0", "model": "doubao-seedream-4-0-250828"},
    "seedream45": {"label": "Doubao Seedream 4.5", "model": "doubao-seedream-4-5-251128"},
    "seedream5":  {"label": "Doubao Seedream 5.0", "model": "doubao-seedream-5-0-260128"},
}


# ═══════════════════════════════════════════════════════════════
#  DeepSeek 分析 Prompt (language-aware)
# ═══════════════════════════════════════════════════════════════

PROMPTS_DIR = os.path.join(os.path.dirname(__file__), "locales", "prompts")

def _get_system_prompt(lang="zh"):
    """Load system prompt for the given language. Falls back to zh."""
    prompt_file = os.path.join(PROMPTS_DIR, f"{lang}.txt")
    if not os.path.isfile(prompt_file):
        prompt_file = os.path.join(PROMPTS_DIR, "zh.txt")
    with open(prompt_file, "r", encoding="utf-8") as f:
        return f.read()


# ═══════════════════════════════════════════════════════════════
#  路由
# ═══════════════════════════════════════════════════════════════

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/analyze", methods=["POST"])
def analyze():
    """分析小说文本（支持多语言输出）"""
    data = request.get_json(force=True)
    text = data.get("text", "").strip()
    prompt_lang = data.get("prompt_lang", "zh").strip()
    api_key = data.get("api_key", "").strip() or DEEPSEEK_API_KEY
    if api_key in ("BACKEND_KEY", ""):
        api_key = DEEPSEEK_API_KEY

    if not text:
        return jsonify({"error": "请输入小说文本"}), 400
    if len(text) < 50:
        return jsonify({"error": "文本太短，至少50个字符"}), 400
    if not api_key:
        return jsonify({"error": "请先配置 DeepSeek API Key"}), 400

    deepseek_model_id = data.get("deepseek_model", "flash").strip()
    deepseek_model = DEEPSEEK_MODELS.get(deepseek_model_id, {}).get("model", "deepseek-chat")

    system_prompt = _get_system_prompt(prompt_lang)

    # User prompt in the target language for better results
    user_prompts = {
        "zh": f"请分析以下小说文本：\n\n{text}",
        "en": f"Please analyze the following novel text:\n\n{text}",
        "es": f"Por favor analiza el siguiente texto de la novela:\n\n{text}",
    }
    user_content = user_prompts.get(prompt_lang, user_prompts["zh"])

    try:
        resp = requests.post(
            DEEPSEEK_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": deepseek_model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                ],
                "response_format": {"type": "json_object"},
                "max_tokens": 16384,
                "temperature": 0.3,
            },
            timeout=180,
        )

        if resp.status_code != 200:
            return jsonify({"error": f"DeepSeek API 错误: {resp.status_code}"}), 502

        result = resp.json()
        content = result["choices"][0]["message"]["content"]

        # Parse JSON from response
        analysis = json.loads(content)
        return jsonify(analysis)

    except json.JSONDecodeError:
        return jsonify({"error": "AI 返回格式异常，请重试"}), 500
    except requests.exceptions.Timeout:
        return jsonify({"error": "请求超时，请缩短文本或检查网络"}), 504
    except Exception as e:
        return jsonify({"error": f"服务器错误: {str(e)}"}), 500


@app.route("/api/generate-images", methods=["POST"])
def generate_images():
    """根据编辑后的提示词生成图片（调用豆包API）"""
    data = request.get_json(force=True)
    doubao_model_id = data.get("doubao_model", "seedream45").strip()
    doubao_model = DOUBAO_MODELS.get(doubao_model_id, {}).get("model", DOUBAO_MODEL)

    apikey = data.get("api_key", "").strip() or DOUBAO_API_KEY

    # If frontend sent a placeholder, use backend key
    if apikey in ("BACKEND_KEY", ""):
        apikey = DOUBAO_API_KEY

    if not apikey:
        return jsonify({"error": "请先配置豆包 API Key"}), 400

    scene_prompts = data.get("scene_prompts", [])
    character_prompts = data.get("character_prompts", [])
    all_prompts = scene_prompts + character_prompts

    if not all_prompts:
        return jsonify({"error": "没有需要生成的提示词"}), 400

    results = []

    for item in all_prompts:
        prompt = item.get("prompt", "") or item.get("front_view", "")
        name = item.get("scene_name", "") or item.get("name", "unknown")
        ptype = item.get("type", "scene")

        if not prompt:
            continue

        try:
            image = _call_doubao(prompt, apikey, doubao_model)
            results.append({
                "name": name,
                "type": ptype,
                "image": image
            })
        except Exception as e:
            results.append({"name": name, "type": "error", "error": str(e)})

    return jsonify({"results": results})


def _call_doubao(prompt, api_key, model_name=None):
    """调用豆包/火山引擎图片生成 API — 16:9 横版"""
    payload = {
        "model": model_name or DOUBAO_MODEL,
        "prompt": prompt,
        "n": 1,
        "size": "2560x1440",
        "sequential_image_generation": "disabled",
        "response_format": "url",
        "stream": False,
        "watermark": True,
    }

    resp = requests.post(
        DOUBAO_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=120,
    )

    if resp.status_code != 200:
        raise Exception(f"豆包 API 返回 {resp.status_code}: {resp.text}")

    result = resp.json()
    image_url = result["data"][0].get("url") or result["data"][0].get("b64_json", "")
    return image_url


@app.route("/api/image-proxy", methods=["GET"])
def image_proxy():
    """代理加载豆包返回的图片URL（解决跨域问题）"""
    url = request.args.get("url", "")
    if not url:
        return "missing url", 400
    try:
        resp = requests.get(url, timeout=30)
        return resp.content, resp.status_code, {"Content-Type": resp.headers.get("Content-Type", "image/png")}
    except Exception as e:
        return str(e), 500


@app.route("/api/config", methods=["GET"])
def config():
    """Return backend key state + available models."""
    return jsonify({
        "has_deepseek": bool(DEEPSEEK_API_KEY),
        "has_doubao": bool(DOUBAO_API_KEY),
        "deepseek_models": DEEPSEEK_MODELS,
        "doubao_models": DOUBAO_MODELS,
    })


@app.route("/api/reload-secrets", methods=["POST"])
def reload_secrets_route():
    """Reload secrets from encrypted file (called after user updates via CLI)."""
    _reload_secrets()
    return jsonify({
        "has_deepseek": bool(DEEPSEEK_API_KEY),
        "has_doubao": bool(DOUBAO_API_KEY),
    })


@app.route("/api/locales/<lang>", methods=["GET"])
def serve_locale(lang):
    """Serve locale JSON for the given language code."""
    locales_dir = os.path.join(os.path.dirname(__file__), "locales")
    locale_file = os.path.join(locales_dir, f"{lang}.json")
    if not os.path.isfile(locale_file):
        return jsonify({"error": "Locale not found"}), 404
    return send_file(locale_file, mimetype="application/json; charset=utf-8")


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    port = 5050
    print("Novel Analyzer v1.0")
    print(f"Open http://127.0.0.1:{port}")
    print("Flow: paste novel text -> analyze -> edit prompts -> generate images")
    # Auto-open browser after server starts (skip Flask debug reload)
    if not os.environ.get("WERKZEUG_RUN_MAIN"):
        threading.Timer(1.0, lambda: webbrowser.open(f"http://127.0.0.1:{port}")).start()
    app.run(host="0.0.0.0", port=port, debug=True)
