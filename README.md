# Novel Analyzer — AI 小说分析与分镜

AI-powered novel analysis & storyboarding with image generation.

## 📦 快速开始 (免 Python)

### Windows 用户
1. 下载 `NovelAnalyzer.exe`
2. 双击运行（会弹出一个命令行窗口）
3. **首次运行先配密钥：** 在命令行窗口按 `Ctrl+C` 停止，然后运行：
   ```
   NovelAnalyzer.exe --setup
   ```
   按提示输入 DeepSeek API Key 和豆包 API Key
4. 再次双击 `NovelAnalyzer.exe` 启动
5. 浏览器打开 `http://localhost:5050`

### 配置密钥的另一种方式
运行后浏览器打开 `http://localhost:5050`，在页面上方可以直接输入 API Key（会保存在浏览器本地），或者直接使用服务器已配置的密钥。

### Linux / macOS 用户
```bash
chmod +x NovelAnalyzer
./NovelAnalyzer
```

---

## 🐍 源码运行（需要 Python 3.10+）

```bash
# 1. 安装依赖
pip install flask requests

# 2. 配置密钥（首次运行）
python manage_secrets.py

# 3. 启动
python app.py

# 4. 浏览器打开
#    http://localhost:5050
```

---

## 🔑 获取 API Key

- **DeepSeek:** https://platform.deepseek.com/ → API Keys
- **豆包 (火山引擎):** https://console.volcengine.com/ark/ → API Key 管理

---

## 🚀 使用方法

1. 粘贴小说文本（100-10,000 字）
2. 选择分析输出语言（中文/English/Español）
3. 点击「开始分析」
4. 在「提示词」tab 编辑/勾选要生成的提示词
5. 可以选择「一键换风格」
6. 点击「生成图片」

---

## 🛠 自行打包

```bash
pip install pyinstaller
python build_exe.py
# 输出在 dist/ 目录
```
