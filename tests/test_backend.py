"""Novel Analyzer 核心单元测试。

只测最重要的路径，模拟一个人一天能写出的量。
"""

import json
import os
import sys

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, PROJECT_ROOT)

import pytest


@pytest.fixture
def client():
    from app import app as flask_app
    flask_app.config["TESTING"] = True
    with flask_app.test_client() as c:
        yield c


# ──────── Prompt 加载 ────────

class TestPromptLoading:
    def test_loads_zh(self):
        from app import _get_system_prompt
        assert len(_get_system_prompt("zh")) > 50

    def test_fallback_when_missing(self):
        from app import _get_system_prompt
        assert len(_get_system_prompt("xx")) > 50

    def test_zh_and_en_differ(self):
        from app import _get_system_prompt
        assert _get_system_prompt("zh") != _get_system_prompt("en")


# ──────── Doubao API 调用 ────────

class TestDoubaoCall:
    def test_returns_image_url(self, requests_mock):
        from app import _call_doubao
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            json={"data": [{"url": "https://cdn.example.com/img.png"}]},
        )
        url = _call_doubao("a cat", "ark-key")
        assert url == "https://cdn.example.com/img.png"

    def test_raises_on_http_error(self, requests_mock):
        from app import _call_doubao
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            status_code=401, text="unauthorized",
        )
        with pytest.raises(Exception, match="豆包 API 返回 401"):
            _call_doubao("test", "bad-key")


# ──────── API 路由 ────────

class TestHealth:
    def test_health(self, client):
        assert client.get("/api/health").status_code == 200


class TestConfig:
    def test_models(self, client):
        data = client.get("/api/config").get_json()
        assert "flash" in data["deepseek_models"]
        assert "seedream45" in data["doubao_models"]


class TestLocales:
    @pytest.mark.parametrize("lang", ["zh", "en", "es"])
    def test_valid(self, client, lang):
        assert client.get(f"/api/locales/{lang}").status_code == 200


class TestAnalyze:
    SAMPLE = "从前有座山，山里有座庙。庙里有个老和尚。" * 10

    def test_requires_text(self, client):
        assert client.post("/api/analyze", json={"text": ""}).status_code == 400

    def test_rejects_short_text(self, client):
        assert client.post("/api/analyze", json={"text": "短"}).status_code == 400

    def test_requires_key(self, client, mocker):
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "")
        assert client.post("/api/analyze", json={"text": self.SAMPLE}).status_code == 400

    def test_success(self, client, requests_mock, mocker):
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "sk-test")
        requests_mock.post(
            "https://api.deepseek.com/chat/completions",
            json={"choices": [{"message": {"content": json.dumps({
                "scene_analysis": {"segments": [{"id": 1}]},
                "prompts": {"scene_prompts": [], "character_prompts": []},
                "storyboard": [],
            })}}]},
        )
        resp = client.post("/api/analyze", json={"text": self.SAMPLE})
        assert resp.status_code == 200
        assert "scene_analysis" in resp.get_json()


class TestGenerateImages:
    def test_requires_key(self, client, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "")
        resp = client.post("/api/generate-images", json={
            "scene_prompts": [{"scene_name": "开场", "prompt": "test", "type": "scene"}],
            "character_prompts": [],
        })
        assert resp.status_code == 400

    def test_generates(self, client, requests_mock, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            json={"data": [{"url": "https://x.com/img.png"}]},
        )
        resp = client.post("/api/generate-images", json={
            "scene_prompts": [{"scene_name": "开场", "prompt": "test", "type": "scene"}],
            "character_prompts": [],
        })
        assert resp.status_code == 200
        assert len(resp.get_json()["results"]) == 1
