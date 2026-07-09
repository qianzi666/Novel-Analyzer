"""Unit tests for Novel Analyzer backend.

Covers:
  - _get_system_prompt()        prompt file loading & fallback
  - _reload_secrets()           secret reloading
  - _call_doubao()              Doubao API caller
  - /api/health                 health check endpoint
  - /api/config                 config endpoint
  - /api/locales/<lang>         locale serving
  - /api/analyze                analysis endpoint (mocked external)
  - /api/generate-images        image generation (mocked external)
  - /api/image-proxy            image proxy (mocked external)
  - /api/reload-secrets         secrets reload endpoint
"""

import json
import os
import sys

# Ensure project root is on sys.path so manage_secrets & app can be imported
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, PROJECT_ROOT)

import pytest
import requests

# ─────────────────────────────────────────────────────────────────────
#  Fixtures: test app client + mock outbound HTTP
# ─────────────────────────────────────────────────────────────────────

@pytest.fixture
def client():
    """Flask test client with in-memory app config."""
    from app import app as flask_app
    flask_app.config["TESTING"] = True
    with flask_app.test_client() as c:
        yield c


@pytest.fixture
def mock_deepseek(requests_mock):
    """Mock DeepSeek chat completion API to return a canned JSON analysis."""
    url = "https://api.deepseek.com/chat/completions"
    payload = {
        "choices": [
            {
                "message": {
                    "content": json.dumps({
                        "scene_analysis": {
                            "segments": [{"id": 1, "title": "开场", "start_text": "从前有座山", "summary": "山里有座庙"}],
                            "visual_style": {"overall_style": "写实", "color_palette": "暖色调", "mood": "平静", "film_reference": "《活着》"},
                            "scenes_mentioned": [{"name": "山脚", "description": "山脚下的小路", "mood": "安静"}],
                            "characters_mentioned": [{"name": "张三", "appearance": "高大", "personality": "勇敢", "role": "主角"}]
                        },
                        "prompts": {
                            "scene_prompts": [{"scene_name": "山脚", "prompt": "A mountain path", "chinese_prompt": "一条山路"}],
                            "character_prompts": [{"name": "张三", "front_view": "A tall man", "chinese_front_view": "高大男人"}]
                        },
                        "storyboard": [{"shot": 1, "scene": "山脚", "shot_type": "远景", "camera_movement": "推", "composition": "三分法", "lighting": "自然光", "content": "张三走在山路上", "duration_sec": 5, "audio_hint": "风声"}]
                    })
                }
            }
        ]
    }
    requests_mock.post(url, json=payload, status_code=200)
    return requests_mock


@pytest.fixture
def mock_doubao(requests_mock):
    """Mock Doubao image generation API."""
    url = "https://ark.cn-beijing.volces.com/api/v3/images/generations"
    payload = {
        "data": [{"url": "https://example.com/img.png"}]
    }
    requests_mock.post(url, json=payload, status_code=200)
    return requests_mock


@pytest.fixture
def mock_image_proxy(requests_mock):
    """Mock external image URL for the proxy endpoint."""
    requests_mock.get(
        "https://example.com/img.png",
        content=b"fake-image-bytes",
        headers={"Content-Type": "image/png"},
        status_code=200,
    )
    return requests_mock


# ─────────────────────────────────────────────────────────────────────
#  Unit tests: helper functions
# ─────────────────────────────────────────────────────────────────────

class TestGetSystemPrompt:
    """_get_system_prompt() — prompt file loading with i18n fallback."""

    def test_loads_zh_prompt(self):
        from app import _get_system_prompt
        text = _get_system_prompt("zh")
        assert isinstance(text, str)
        assert len(text) > 50
        # Should contain expected Chinese content
        assert "小说" in text or "分析" in text or "分镜" in text

    def test_loads_en_prompt(self):
        from app import _get_system_prompt
        text = _get_system_prompt("en")
        assert isinstance(text, str)
        assert len(text) > 50

    def test_loads_es_prompt(self):
        from app import _get_system_prompt
        text = _get_system_prompt("es")
        assert isinstance(text, str)
        assert len(text) > 50

    def test_fallback_to_zh_when_lang_missing(self):
        """If a prompt file for an unknown language doesn't exist, fall back to zh."""
        from app import _get_system_prompt
        text = _get_system_prompt("xx")
        assert isinstance(text, str)
        assert len(text) > 50

    def test_zh_and_en_are_different(self):
        from app import _get_system_prompt
        zh = _get_system_prompt("zh")
        en = _get_system_prompt("en")
        assert zh != en, "Chinese and English prompts should differ"


class TestReloadSecrets:
    """_reload_secrets() — reload secrets from encrypted file."""

    def test_reload_does_not_crash_when_secrets_exist(self, mocker):
        """Calling reload_secrets should not raise."""
        from app import _reload_secrets
        # Mock read_secrets to return test keys
        mocker.patch("manage_secrets.read_secrets", return_value={
            "deepseek": "sk-test",
            "doubao": "ark-test",
        })
        # Should not raise
        try:
            _reload_secrets()
        except Exception as e:
            pytest.fail(f"_reload_secrets raised: {e}")

    def test_reload_handles_missing_file(self, mocker):
        """If read_secrets fails, reload should silently keep current state."""
        from app import _reload_secrets
        mocker.patch("manage_secrets.read_secrets", side_effect=FileNotFoundError)
        # Should not raise
        try:
            _reload_secrets()
        except Exception as e:
            pytest.fail(f"_reload_secrets raised on missing file: {e}")

    def test_reload_updates_global_keys(self, mocker):
        """After reload with valid keys, the module globals should be updated."""
        import app
        mocker.patch("manage_secrets.read_secrets", return_value={
            "deepseek": "sk-reloaded",
            "doubao": "ark-reloaded",
        })
        app.DEEPSEEK_API_KEY = "old"
        app.DOUBAO_API_KEY = "old"
        app._reload_secrets()
        assert app.DEEPSEEK_API_KEY == "sk-reloaded"
        assert app.DOUBAO_API_KEY == "ark-reloaded"


class TestCallDoubao:
    """_call_doubao() — Doubao image generation API caller."""

    def test_successful_call(self, requests_mock):
        """Valid prompt + mocked API → returns image URL."""
        from app import _call_doubao
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            json={"data": [{"url": "https://cdn.example.com/img.png"}]},
            status_code=200,
        )
        url = _call_doubao("a cat", "ark-fake-key", "doubao-seedream-4-5-251128")
        assert url == "https://cdn.example.com/img.png"

    def test_uses_default_model_when_none_given(self, requests_mock):
        """When model_name is None, use the module default."""
        from app import _call_doubao, DOUBAO_MODEL
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            json={"data": [{"url": "https://cdn.example.com/img.png"}]},
            status_code=200,
        )
        _call_doubao("a dog", "ark-fake-key", None)
        # The last request should have the default model in payload
        last_req = requests_mock.last_request
        payload = json.loads(last_req.text)
        assert payload["model"] == DOUBAO_MODEL

    def test_raises_on_http_error(self, requests_mock):
        """Non-200 response should raise an Exception."""
        from app import _call_doubao
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            status_code=401,
            text="unauthorized",
        )
        with pytest.raises(Exception, match="豆包 API 返回 401"):
            _call_doubao("a test", "bad-key")

    def test_handles_missing_url_field(self, requests_mock):
        """If the response has no 'url' field, fall back to b64_json."""
        from app import _call_doubao
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            json={"data": [{"b64_json": "base64data=="}]},
            status_code=200,
        )
        url = _call_doubao("a test", "ark-key")
        assert url == "base64data=="

    def test_16x9_aspect_ratio_in_payload(self, requests_mock):
        """The payload should specify 2560x1440 (16:9)."""
        from app import _call_doubao
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            json={"data": [{"url": "https://x.com/img.png"}]},
            status_code=200,
        )
        _call_doubao("test", "ark-key")
        last_req = requests_mock.last_request
        payload = json.loads(last_req.text)
        assert payload["size"] == "2560x1440"


# ─────────────────────────────────────────────────────────────────────
#  API route tests (integration-lite: routes + mocked outbound HTTP)
# ─────────────────────────────────────────────────────────────────────

class TestHealthAPI:
    """GET /api/health"""

    def test_returns_ok(self, client):
        resp = client.get("/api/health")
        assert resp.status_code == 200
        assert resp.get_json() == {"status": "ok"}


class TestConfigAPI:
    """GET /api/config"""

    def test_returns_model_listings(self, client):
        resp = client.get("/api/config")
        assert resp.status_code == 200
        data = resp.get_json()
        assert "deepseek_models" in data
        assert "doubao_models" in data
        assert "flash" in data["deepseek_models"]

    def test_has_deepseek_key_state(self, client):
        resp = client.get("/api/config")
        data = resp.get_json()
        # has_deepseek might be True or False depending on env; just verify it's a bool
        assert isinstance(data["has_deepseek"], bool)

    def test_deepseek_models_structure(self, client):
        resp = client.get("/api/config")
        data = resp.get_json()
        ds = data["deepseek_models"]
        assert "flash" in ds
        assert "pro" in ds
        assert "label" in ds["flash"]
        assert "model" in ds["flash"]

    def test_doubao_models_structure(self, client):
        resp = client.get("/api/config")
        data = resp.get_json()
        db = data["doubao_models"]
        assert "seedream4" in db
        assert "seedream45" in db
        assert "seedream5" in db


class TestLocaleAPI:
    """GET /api/locales/<lang>"""

    @pytest.mark.parametrize("lang", ["zh", "en", "es"])
    def test_serves_valid_locales(self, client, lang):
        resp = client.get(f"/api/locales/{lang}")
        assert resp.status_code == 200
        data = resp.get_json()
        assert isinstance(data, dict)
        assert len(data) > 5  # Should contain many translation keys

    def test_returns_404_for_unknown(self, client):
        resp = client.get("/api/locales/fr")
        assert resp.status_code == 404


class TestAnalyzeAPI:
    """POST /api/analyze"""

    SAMPLE_TEXT = "从前有座山，山里有座庙，庙里有个老和尚和小和尚。老和尚说：从前有座山..." * 5

    def test_requires_text(self, client):
        resp = client.post("/api/analyze", json={"text": ""})
        assert resp.status_code == 400
        assert "error" in resp.get_json()

    def test_rejects_short_text(self, client):
        resp = client.post("/api/analyze", json={"text": "短"})
        assert resp.status_code == 400
        assert "error" in resp.get_json()

    def test_rejects_empty_json(self, client):
        resp = client.post("/api/analyze", json={})
        assert resp.status_code == 400

    def test_requires_api_key_when_no_backend_key(self, client, mocker):
        """If DEEPSEEK_API_KEY is empty, return 400."""
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "")
        resp = client.post("/api/analyze", json={"text": self.SAMPLE_TEXT})
        assert resp.status_code == 400
        assert "Key" in resp.get_json()["error"]

    def test_successful_analysis(self, client, mock_deepseek, mocker):
        """With mocked DeepSeek API, returns parsed JSON analysis."""
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "sk-test-key")
        resp = client.post("/api/analyze", json={"text": self.SAMPLE_TEXT})
        assert resp.status_code == 200
        data = resp.get_json()
        assert "scene_analysis" in data
        assert "prompts" in data
        assert "storyboard" in data

    def test_uses_default_deepseek_model(self, client, mock_deepseek, mocker):
        import app as app_module
        mocker.patch.object(app_module, "DEEPSEEK_API_KEY", "sk-test")
        client.post("/api/analyze", json={"text": self.SAMPLE_TEXT})
        last_req = mock_deepseek.last_request
        payload = json.loads(last_req.text)
        assert payload["model"] == "deepseek-v4-flash"

    @pytest.mark.parametrize("lang", ["zh", "en", "es"])
    def test_respects_prompt_language(self, client, mock_deepseek, mocker, lang):
        """The prompt_lang parameter should affect system prompt language."""
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "sk-test")
        client.post("/api/analyze", json={"text": self.SAMPLE_TEXT, "prompt_lang": lang})
        last_req = mock_deepseek.last_request
        payload = json.loads(last_req.text)
        system_msg = payload["messages"][0]["content"]
        user_msg = payload["messages"][1]["content"]

        if lang == "zh":
            assert "小说" in system_msg or "分析" in system_msg
            assert "请分析" in user_msg
        elif lang == "en":
            assert "novel" in system_msg.lower() or "story" in system_msg.lower()
            assert "Please analyze" in user_msg
        elif lang == "es":
            assert "novela" in system_msg.lower() or "historia" in system_msg.lower()
            assert "Por favor" in user_msg

    def test_sends_json_response_format(self, client, mock_deepseek, mocker):
        """The API call should request JSON response format."""
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "sk-test")
        client.post("/api/analyze", json={"text": self.SAMPLE_TEXT})
        last_req = mock_deepseek.last_request
        payload = json.loads(last_req.text)
        assert payload["response_format"]["type"] == "json_object"

    def test_supports_backend_key_placeholder(self, client, mock_deepseek, mocker):
        """If client sends api_key='BACKEND_KEY', use server key."""
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "sk-actual")
        resp = client.post("/api/analyze", json={
            "text": self.SAMPLE_TEXT,
            "api_key": "BACKEND_KEY",
        })
        assert resp.status_code == 200

    def test_handles_api_error(self, client, requests_mock, mocker):
        """When DeepSeek returns non-200, return 502 with error message."""
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "sk-test")
        requests_mock.post("https://api.deepseek.com/chat/completions", status_code=429, text="rate limited")
        resp = client.post("/api/analyze", json={"text": self.SAMPLE_TEXT})
        assert resp.status_code == 502
        assert "DeepSeek" in resp.get_json()["error"]


class TestGenerateImagesAPI:
    """POST /api/generate-images"""

    VALID_SCENE_PROMPTS = [
        {"scene_name": "开场", "prompt": "A mountain path", "type": "scene"},
    ]

    def test_requires_api_key(self, client, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "")
        resp = client.post("/api/generate-images", json={
            "scene_prompts": self.VALID_SCENE_PROMPTS,
            "character_prompts": [],
        })
        assert resp.status_code == 400
        assert "Key" in resp.get_json()["error"]

    def test_requires_at_least_one_prompt(self, client, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        resp = client.post("/api/generate-images", json={
            "scene_prompts": [],
            "character_prompts": [],
        })
        assert resp.status_code == 400
        assert "提示词" in resp.get_json()["error"]

    def test_empty_request_body_uses_defaults(self, client):
        """If no prompts at all, should return 400 (missing prompts)."""
        resp = client.post("/api/generate-images", json={})
        assert resp.status_code == 400

    def test_generates_images_successfully(self, client, mock_doubao, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        resp = client.post("/api/generate-images", json={
            "scene_prompts": self.VALID_SCENE_PROMPTS,
            "character_prompts": [],
        })
        assert resp.status_code == 200
        data = resp.get_json()
        assert "results" in data
        assert len(data["results"]) == 1
        assert data["results"][0]["image"] == "https://example.com/img.png"

    def test_uses_default_doubao_model(self, client, mock_doubao, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        client.post("/api/generate-images", json={
            "scene_prompts": self.VALID_SCENE_PROMPTS,
            "character_prompts": [],
        })
        last_req = mock_doubao.last_request
        payload = json.loads(last_req.text)
        assert payload["model"] == "doubao-seedream-4-5-251128"

    def test_respects_doubao_model_selection(self, client, mock_doubao, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        client.post("/api/generate-images", json={
            "scene_prompts": self.VALID_SCENE_PROMPTS,
            "character_prompts": [],
            "doubao_model": "seedream5",
        })
        last_req = mock_doubao.last_request
        payload = json.loads(last_req.text)
        assert payload["model"] == "doubao-seedream-5-0-260128"

    def test_handles_character_prompts(self, client, mock_doubao, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        resp = client.post("/api/generate-images", json={
            "scene_prompts": [],
            "character_prompts": [{"name": "张三", "front_view": "A tall man", "type": "character"}],
        })
        assert resp.status_code == 200
        data = resp.get_json()
        assert len(data["results"]) == 1

    def test_skips_empty_prompts(self, client, mock_doubao, mocker):
        """Prompts with empty text after extraction should be skipped."""
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        resp = client.post("/api/generate-images", json={
            "scene_prompts": [{"scene_name": "空提示词", "prompt": "", "type": "scene"}],
            "character_prompts": [],
        })
        assert resp.status_code == 200
        data = resp.get_json()
        assert len(data["results"]) == 0

    def test_individual_prompt_failure(self, client, requests_mock, mocker):
        """If one API call fails, the error should be captured per-prompt."""
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        requests_mock.post(
            "https://ark.cn-beijing.volces.com/api/v3/images/generations",
            status_code=500,
            text="server error",
        )
        resp = client.post("/api/generate-images", json={
            "scene_prompts": self.VALID_SCENE_PROMPTS,
            "character_prompts": [],
        })
        assert resp.status_code == 200
        data = resp.get_json()
        assert data["results"][0]["type"] == "error"
        assert "error" in data["results"][0]

    def test_uses_backend_key_when_sent_placeholder(self, client, mock_doubao, mocker):
        import app
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-actual")
        resp = client.post("/api/generate-images", json={
            "scene_prompts": self.VALID_SCENE_PROMPTS,
            "character_prompts": [],
            "api_key": "BACKEND_KEY",
        })
        assert resp.status_code == 200


class TestImageProxyAPI:
    """GET /api/image-proxy"""

    def test_requires_url_param(self, client):
        resp = client.get("/api/image-proxy")
        assert resp.status_code == 400

    def test_proxies_image(self, client, mock_image_proxy):
        resp = client.get("/api/image-proxy?url=https://example.com/img.png")
        assert resp.status_code == 200
        assert resp.data == b"fake-image-bytes"
        assert resp.content_type == "image/png"

    def test_handles_bad_url_connection_error(self, client, requests_mock):
        import requests
        requests_mock.get("https://bad.example.com/img.png", exc=requests.ConnectionError)
        resp = client.get("/api/image-proxy?url=https://bad.example.com/img.png")
        assert resp.status_code == 500


class TestReloadSecretsAPI:
    """POST /api/reload-secrets"""

    def test_returns_key_state(self, client, mocker):
        import app
        mocker.patch.object(app, "DEEPSEEK_API_KEY", "sk-test")
        mocker.patch.object(app, "DOUBAO_API_KEY", "ark-test")
        mocker.patch("app._reload_secrets", return_value=None)
        resp = client.post("/api/reload-secrets")
        assert resp.status_code == 200
        data = resp.get_json()
        assert "has_deepseek" in data
        assert "has_doubao" in data


class TestIndexRoute:
    """GET /"""

    def test_serves_index_page(self, client):
        resp = client.get("/")
        assert resp.status_code == 200
        assert b"Novel Analyzer" in resp.data or b"novel" in resp.data.lower() or b"<!DOCTYPE" in resp.data

