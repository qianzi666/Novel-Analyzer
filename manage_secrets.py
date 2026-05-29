#!/usr/bin/env python3
"""Secrets manager — Encrypt & store API keys for Novel Analyzer.

Usage:
    python manage_secrets.py --set-deepseek "sk-xxx"
    python manage_secrets.py --set-doubao  "ark-xxx"
    python manage_secrets.py --set-both "sk-xxx" "ark-xxx"
    python manage_secrets.py --view          # preview key names (masked)
    python manage_secrets.py --init          # generate encryption.key if missing
"""

import os
import sys
import json
from pathlib import Path

from cryptography.fernet import Fernet

SECRETS_DIR = Path(__file__).parent
KEY_FILE    = SECRETS_DIR / "encryption.key"
DATA_FILE   = SECRETS_DIR / "secrets.enc"


# ── Key management ──────────────────────────────────────────

def _get_or_create_key():
    """Return the Fernet key, creating a new one if missing."""
    if not KEY_FILE.exists():
        key = Fernet.generate_key()
        KEY_FILE.write_text(key.decode())
        os.chmod(str(KEY_FILE), 0o600)  # owner-read/write only
        print(f"🔑 加密密钥已生成: {KEY_FILE}")
    return KEY_FILE.read_text().strip()


def _load_cipher():
    return Fernet(_get_or_create_key())


def encrypt_dict(data: dict) -> str:
    """Encrypt a JSON-serializable dict to a base64 string."""
    cipher = _load_cipher()
    plain = json.dumps(data, ensure_ascii=False, indent=2)
    return cipher.encrypt(plain.encode()).decode()


def decrypt_to_dict() -> dict:
    """Decrypt secrets.enc to a dict. Returns {} if file missing."""
    if not DATA_FILE.exists():
        return {}
    cipher = _load_cipher()
    raw = DATA_FILE.read_text().strip()
    try:
        plain = cipher.decrypt(raw.encode())
        return json.loads(plain)
    except Exception as e:
        print(f"⚠️  解密失败: {e}（文件可能损坏或被篡改）")
        return {}


def write_secrets(data: dict):
    """Encrypt and write data to secrets.enc."""
    encrypted = encrypt_dict(data)
    DATA_FILE.write_text(encrypted + "\n")
    os.chmod(str(DATA_FILE), 0o600)
    print(f"🔒 密钥已加密写入: {DATA_FILE}")


def read_secrets() -> dict:
    """Read and decrypt secrets. Returns empty dict on failure."""
    return decrypt_to_dict()


# ── CLI ─────────────────────────────────────────────────────

def _mask(s: str) -> str:
    if len(s) <= 8:
        return s[:4] + "****"
    return s[:6] + "****" + s[-4:]


def print_help():
    print(__doc__)


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or "--help" in args or "-h" in args:
        print_help()
        sys.exit(0)

    if "--init" in args:
        _get_or_create_key()
        print("✅ 初始化完成")
        sys.exit(0)

    if "--view" in args:
        data = read_secrets()
        if not data:
            print("📭 尚未存储任何密钥")
        else:
            for k, v in data.items():
                print(f"   {k}: {_mask(v)}")
        sys.exit(0)

    if "--set-both" in args:
        try:
            idx = args.index("--set-both")
            dk = args[idx + 1]
            db = args[idx + 2]
        except IndexError:
            print("❌ 用法: --set-both <deepseek_key> <doubao_key>")
            sys.exit(1)
        data = {"deepseek": dk.strip(), "doubao": db.strip()}
        write_secrets(data)
        print(f"   DeepSeek: {_mask(dk)}")
        print(f"   豆包:     {_mask(db)}")
        sys.exit(0)

    data = read_secrets()

    if "--set-deepseek" in args:
        idx = args.index("--set-deepseek")
        try:
            data["deepseek"] = args[idx + 1].strip()
        except IndexError:
            print("❌ 缺少 key 参数")
            sys.exit(1)
        write_secrets(data)
        print(f"   DeepSeek: {_mask(data['deepseek'])}")

    if "--set-doubao" in args:
        idx = args.index("--set-doubao")
        try:
            data["doubao"] = args[idx + 1].strip()
        except IndexError:
            print("❌ 缺少 key 参数")
            sys.exit(1)
        write_secrets(data)
        print(f"   豆包:     {_mask(data['doubao'])}")
