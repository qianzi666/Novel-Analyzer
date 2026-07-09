#!/usr/bin/env python3
"""Build a standalone executable for Novel Analyzer."""

import os
import platform

import PyInstaller.__main__

APP_NAME = "NovelAnalyzer"

DATAS = [
    ("templates", "templates"),
    ("static", "static"),
    ("locales", "locales"),
    ("encryption.key", "."),
    ("secrets.enc", "."),
]


def main():
    args = [
        "--name", APP_NAME,
        "--onefile",
        "--console",
        "--clean",
        "--noconfirm",
        "--hidden-import", "requests",
    ]

    for src, dst in DATAS:
        if os.path.exists(src):
            args.append(f"--add-data={src}{os.pathsep}{dst}")
        else:
            print(f"Warning: {src} not found, skipping")

    args.append("app.py")

    print(f"Building {APP_NAME} for {platform.system()}...")
    print(f"Arguments: {args}")
    PyInstaller.__main__.run(args)

    exe_suffix = ".exe" if platform.system() == "Windows" else ""
    output_path = os.path.join("dist", APP_NAME + exe_suffix)
    output_size_mb = os.path.getsize(output_path) / 1024 / 1024

    print("\nBuild complete!")
    print(f"   Output: {output_path}")
    print(f"   Size:   {output_size_mb:.1f} MB")


if __name__ == "__main__":
    main()
