# CFSM Theme · Bocchi（孤独摇滚！小孤独主题）

为 [CF-Server-Monitor](https://github.com/huilang-me/CF-Server-Monitor) 定制的《孤独摇滚！》后藤一里（小孤独）专属监控主题，采用官方动画海报风与樱花毛玻璃视觉设计。

## 界面预览

### 桌面端
![Desktop Preview](./docs/preview.png)

### 节点详情弹窗（居中 Bento 遥测面板）
![Modal Preview](./docs/preview-modal.png)

### 移动端
<img src="./docs/preview-mobile.png" alt="Mobile Preview" width="320" />

## 主题特色
- **官方动画海报式页首**：右侧破框大幅小孤独半身立绘配粉色光晕与 CSS 飘落樱花花瓣，左侧集中展示站点标题、黄蓝双色方块发夹、小孤独台词与 5 项全局 KPI 胶囊。
- **4 种 Q 版情绪贴纸 + SVG 环形仪表**：
  - 节点卡片左上角根据负载与在线状态切换 4 张白描边情绪贴纸：`吉他稳定演奏`（健康）/ `紧张颤抖`（中负载）/ `社恐过载`（高负载，支持开关微抖动）/ `完熟芒果箱`（离线）。
  - CPU / 内存 / 硬盘采用三组 SVG 环形仪表，按 `<50%` / `50–79%` / `≥80%` 动态变色。
- **居中毛玻璃详情弹窗（不跳转页面）**：
  - 点击节点卡片或表格行直接在屏幕中央弹出约 73% 视口宽度的毛玻璃详情窗，同时保留 `#/server/:id` 独立页面入口。
  - 复用大盘的 `subscribe=all` WebSocket 实时推送（不额外打开第二条 WS），并展示 CPU 型号 / Load、内存 + Swap、磁盘 + 实时 I/O（读写/IOPS/延迟/繁忙度）、实时/月度/总流量与配额进度条、进程与 TCP/UDP 连接、内核与探针版本、账单到期提醒、三网及自定义节点延迟丢包矩阵，以及 `10m`~`7d` 历史曲线。
- **樱花壁纸与 Sakura / Starry 双配色**：桌面端与移动端分别加载自适应樱花壁纸，遵循后台 `preferred_theme` 与 `default_language` 并支持手动切换，右下角配备可点击互动的小孤独圆形气泡挂件。
- **规范与安全加固**：
  - 严格遵循官方 `theme-ai-prompt.md` 与 `theme-develop.md` 规范：仅调用 6 个公开白名单接口，无 `v-html`/`innerHTML`/`eval`，对象合并防原型链污染，`apiBase` / WS URL 与 Turnstile `siteKey` 严格校验，支持 Turnstile 缓存复用、私有站跳转鉴权与 `POST /api/theme_options` 主题设置持久化。

## 在 CF-Server-Monitor 中启用

登录探针管理后台 `/admin#/admin` → **外观设置** → **第三方主题地址** 填入：

```text
https://github.com/wenluo-1128/cfsm-theme-bocchi/tree/dist
```

保存后刷新前台即可生效（主题内置构建流水线会自动更新 `dist` 分支）。

## GitHub Pages 纯静态部署说明
1. 在仓库 **Settings → Actions → General** 开启 **Read and write permissions**（`contents: write`）。
2. 在 **Settings → Pages** 选择从 `dist` 分支根目录部署。
3. 如使用 GitHub Pages 跨域访问 Worker，需在仓库 **Settings → Secrets** 添加 `API_BASE`（逗号分隔的 Worker 地址），并在每个 Worker 的环境变量配置 `CORS_ALLOWED_ORIGINS`（纯 origin）。

## 本地开发与测试

```bash
npm install
npm test
npm run build
```

## 许可证

[MIT License](./LICENSE)
