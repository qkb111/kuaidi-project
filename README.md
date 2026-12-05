# 校园快递 · 取件助手（Campus Express）

三人协作的校园快递取件网页。原首页是「一个 index.html + 一个 app.js」的单页应用，现已按《首页代码拆分指南》拆成：

**公共样式 + 首页 + 三个独立功能页**，每人负责一个页面，互不干扰。

## 在线访问

- 拆分后的线上预览（GitHub Pages）：https://qkb111.github.io/kuaidi-project/
- 拆分前版本：https://cedar-frost-ai51h.ship.place/
- GitHub 仓库：https://github.com/qkb111/kuaidi-project

## 目录结构

```
项目根目录（仓库根）
├── style.css       公共样式：深色背景、磨砂卡片、字体配色，所有页面共用
├── index.html      首页：三个功能卡片入口
├── template.html   空白子页面模板：发给队友直接套用
├── pickup.html     取件码详情页（同学 A）
├── barcode.html    身份码页（同学 B）
├── map.html        驿站地图页（同学 C）
├── CONTRIBUTING.md 三人协作流程说明
└── README.md
```

## 本地预览

```bash
# 在项目根目录执行（任选其一）
python -m http.server 8000
# 然后浏览器打开 http://localhost:8000
```

直接双击 `index.html` 也能看，但建议用本地服务器，避免个别浏览器对本地文件的限制。

## 分工

| 文件 | 负责人 | 负责内容 | 分支 |
| --- | --- | --- | --- |
| `pickup.html` | 同学 A | 取件码详情、复制码、货架信息 | `feature/pickup` |
| `barcode.html` | 同学 B | 身份码/条形码展示与刷新 | `feature/barcode` |
| `map.html` | 同学 C | 驿站货架地图、选柜交互 | `feature/map` |
| `index.html` / `style.css` / `template.html` | 组长（仓库所有者） | 首页入口、公共样式、模板维护 | 直接改或走 PR |

## 通知同步（实验）

手机端用 PickupCodeGrabber 从系统通知里提取取件码，root 桥接脚本增量读取它的本地数据库并推送到中继服务，网页通过 SSE 实时显示。

- 网页入口：[notify.html](notify.html)
- 中继服务、手机端桥接与部署说明：[relay/README.md](relay/README.md)
- 免 root 方案（通知监听 App）：[android-notify/](android-notify/README.md)

### 取件码识别引擎

`js/pickup-parser.js` 移植自 PickupCodeGrabber（MIT），规则版本 v14，包含上游的四层判定
（锚点 / 凭字 / 夹取 / 评分兜底）、语义排除和地点提取。

- 网页「通知同步」页可以直接粘贴短信或通知全文识别；
- relay 支持 `POST /api/ingest?format=text`，把原文交给服务端用同一套引擎解析（适合 iOS 快捷指令）；
- 回归测试：`node test/pickup-parser.test.mjs`（49 条，与上游黄金用例一致）；
- 兼容性：用到正则 lookbehind，需要 Safari 16.4+ / 现代 Chrome、Edge、Firefox；
- 版权与许可：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 协作规则（摘要）

1. **只改自己负责的页面**，比如同学 A 只动 `pickup.html`。
2. 每个人在**自己的分支**上开发，完成后发 Pull Request 到 `main`，至少由一位队友 Review 后合并。
3. `main` 分支已开启保护：协作者不能直接 push，必须走 PR（仓库所有者保留直接推送权限）。
4. 需要改 `style.css` 这类公共文件时，先在群里说一声，由组长统一改，避免冲突。
5. 让 AI 助手改代码时，先让它读 [AGENTS.md](AGENTS.md)，里面写了"只能改自己那一页"的硬性规则。

详细步骤见 [CONTRIBUTING.md](CONTRIBUTING.md)。