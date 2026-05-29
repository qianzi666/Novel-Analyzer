#!/usr/bin/env python3
"""Novel Analyzer — AI-powered novel analysis, storyboarding & image generation."""

import os
import sys
import json
import re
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
DOUBAO_MODEL = "doubao-seedream-5-0-260128"


# ═══════════════════════════════════════════════════════════════
#  DeepSeek 分析 Prompt
# ═══════════════════════════════════════════════════════════════

ANALYSIS_SYSTEM_PROMPT = """你是一位资深的影视策划与文学分析专家。请严格按以下 JSON 格式分析用户提供的小说文本，不要输出任何额外文字。

{
  "scene_analysis": {
    "segments": [
      {
        "id": 1,
        "title": "段落标题",
        "start_text": "该段起始的前30字",
        "summary": "内容概要"
      }
    ],
    "visual_style": {
      "overall_style": "整体适合的视觉风格，如赛博朋克、水墨中国风、写实、动画、新海诚风格等",
      "color_palette": "主色调描述",
      "mood": "情绪氛围描述",
      "film_reference": "可参考的影视作品风格"
    },
    "scenes_mentioned": [
      { "name": "场景名", "description": "场景描述", "mood": "场景氛围" }
    ],
    "characters_mentioned": [
      { "name": "角色名", "appearance": "外貌描述", "personality": "性格特征", "role": "在故事中的定位" }
    ]
  },
  "prompts": {
    "scene_prompts": [
      {
        "scene_name": "场景名称",
        "prompt": "详细的英文文生图提示词，包含主体、环境、光线、构图、风格，适合Stable Diffusion/Midjourney使用",
        "chinese_prompt": "对应的中文提示词"
      }
    ],
    "character_prompts": [
      {
        "name": "角色名",
        "front_view": "正面白底三视图英文提示词（full body, front view, back view, side view, white background, consistent character design）",
        "chinese_front_view": "对应的中文提示词"
      }
    ]
  },
  "storyboard": [
    {
      "shot": 1,
      "scene": "所属场景",
      "shot_type": "景别（远景/全景/中景/近景/特写）",
      "camera_movement": "运镜方式（固定/推/拉/摇/移/跟/升/降）",
      "composition": "构图说明（三分法/对称/引导线/框架构图等）",
      "lighting": "光影描述（自然光/侧光/逆光/戏剧光/高对比等）",
      "content": "画面内容描述",
      "duration_sec": 5,
      "audio_hint": "音效或配乐提示（可选）"
    }
  ]
}

重要约束：
1. scene_prompts 中的条目数量必须与 scene_analysis.scenes_mentioned 中的场景数量完全一致，每个场景都要有对应的提示词。
2. character_prompts 中的条目数量必须与 scene_analysis.characters_mentioned 中的人物数量完全一致，每个人物都要有对应的三视图提示词。
3. 每一条 prompt 和 front_view 都必须融入 visual_style 中确定的整体视觉风格、色调和氛围。

注意：
- 尽量多提取细节，不要遗漏场景和人物
- 场景提示词和角色提示词要足够详细，便于AI绘图
- 分镜要专业、有电影感
- 如果原文没有明确描述某些信息，根据上下文合理推断"""


# ═══════════════════════════════════════════════════════════════
#  路由
# ═══════════════════════════════════════════════════════════════

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/analyze", methods=["POST"])
def analyze():
    """分析小说文本"""
    data = request.get_json(force=True)
    text = data.get("text", "").strip()
    api_key = data.get("api_key", "").strip() or DEEPSEEK_API_KEY
    if api_key in ("BACKEND_KEY", ""):
        api_key = DEEPSEEK_API_KEY

    if not text:
        return jsonify({"error": "请输入小说文本"}), 400
    if len(text) < 50:
        return jsonify({"error": "文本太短，至少50个字符"}), 400
    if not api_key:
        return jsonify({"error": "请先配置 DeepSeek API Key"}), 400

    try:
        resp = requests.post(
            DEEPSEEK_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": "deepseek-chat",
                "messages": [
                    {"role": "system", "content": ANALYSIS_SYSTEM_PROMPT},
                    {"role": "user", "content": f"请分析以下小说文本：\n\n{text}"},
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
            image = _call_doubao(prompt, apikey)
            results.append({
                "name": name,
                "type": ptype,
                "image": image
            })
        except Exception as e:
            results.append({"name": name, "type": "error", "error": str(e)})

    return jsonify({"results": results})


def _call_doubao(prompt, api_key):
    """调用豆包/火山引擎图片生成 API — 16:9 横版"""
    payload = {
        "model": DOUBAO_MODEL,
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
    """Return backend key state to frontend (keys never leave the server)."""
    return jsonify({
        "has_deepseek": bool(DEEPSEEK_API_KEY),
        "has_doubao": bool(DOUBAO_API_KEY),
    })


@app.route("/api/reload-secrets", methods=["POST"])
def reload_secrets_route():
    """Reload secrets from encrypted file (called after user updates via CLI)."""
    _reload_secrets()
    return jsonify({
        "has_deepseek": bool(DEEPSEEK_API_KEY),
        "has_doubao": bool(DOUBAO_API_KEY),
    })


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    port = 5050
    print("╔══════════════════════════════════════════╗")
    print("║     📖  Novel Analyzer  v1.0            ║")
    print("╠══════════════════════════════════════════╣")
    print(f"║  🌐  http://127.0.0.1:{port}              ║")
    print("║  💡  输入小说 → AI分析 → 编辑 → 生成图片 ║")
    print("╚══════════════════════════════════════════╝")
    app.run(host="0.0.0.0", port=port, debug=True)
