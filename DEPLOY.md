# 豆账本 · 上线与打包 App 极简指南（安卓 APK + 苹果全屏 App + 免填 Key AI 识图）

本项目已一次性配齐：
- **Cloudflare Pages + 云端免 Key 识图接口**（[functions/api/recognize.ts](functions/api/recognize.ts)）
- **苹果 iPhone / iPad 原生体验 PWA**（全屏无地址栏、独立桌面图标、离线可用）
- **安卓 `.apk` 原生安装包自动打包**（[capacitor.config.ts](capacitor.config.ts) + [.github/workflows/build-android-apk.yml](.github/workflows/build-android-apk.yml)）

---

## 第一步：把代码推到你的 GitHub 仓库（只需 1 分钟）

1. 登录 GitHub 新建一个私有或公开仓库（例如命名为 `pindou-studio`）。
2. 在项目目录 `pindou-studio` 下执行：
   ```bash
   git init
   git add .
   git commit -m "feat: 豆账本拼豆应用初始版本"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/pindou-studio.git
   git push -u origin main
   ```

---

## 第二步：部署到 Cloudflare Pages（免费 HTTPS 网址 + 苹果 App + 免填 Key 识图）

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/) → 左侧菜单 **Workers 和 Pages** → **创建** → **Pages** → **连接到 Git**，选择你的 `pindou-studio` 仓库。
2. 构建配置填写：
   - **构建命令**：`npm run build`
   - **构建输出目录**：`dist`
3. 展开 **环境变量（生产环境）**，添加以下 1 个必填变量（你的免费 Key 仅存在云端，不写进代码）：
   - 变量名：`VISION_API_KEY`
   - 变量值：粘贴你在 [智谱开放平台](https://open.bigmodel.cn) 领取的免费 API Key
   - *(可选：默认已对接免费额度的 `glm-4v-flash`；如需换其他模型，可额外配 `VISION_API_URL` 和 `VISION_MODEL`)*
4. 点击 **保存并部署**，等待约 1 分钟就会得到专属网址，例如：`https://pindou-studio.pages.dev`。

### 苹果手机（iPhone / iPad）安装成桌面 App
1. 用 **Safari** 打开你的专属网址（如 `https://pindou-studio.pages.dev`）。
2. 点底部中间的 **分享图标** → 往下滑点 **「添加到主屏幕」** → 点右上角 **添加**。
3. 桌面立刻出现 **豆账本** 独立图标，全屏打开无浏览器栏，导入图纸直接免填 Key 一键 AI 识图！

---

## 第三步：一键生成并下载安卓 `.apk` 安装包（无需装 Android Studio）

1. 打开你的 GitHub 仓库 → **Settings → Secrets and variables → Actions → Variables** → 点 **New repository variable**：
   - Name：`VITE_API_BASE`
   - Value：填入第二步得到的 Cloudflare 网址（例如 `https://pindou-studio.pages.dev`，末尾不加 `/`）
2. 进入仓库顶部的 **Actions** → 左侧点 **Build Android APK** → 点击右侧 **Run workflow**（以后每次 push 代码也会自动打新包）。
3. 等待约 3 分钟运行变绿，点进去在最下方 **Artifacts** 点击 **`douzhangben-android-apk`** 即可下载解压得到 `app-debug.apk`，发到安卓手机点击安装即可！
   - 装进手机的安卓 APK 会自动连你第二步的 Cloudflare 云端识图接口，**永久免填 API Key**！
