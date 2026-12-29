# 快拿快递 · 取件助手（Campus Express）

一屏完成取件：**待取包裹票夹 → 货架定位 → 出示身份码**。
界面源自前端演示（[docs/ui-ux](docs/ui-ux/README.md) 的渐变票夹 + 立体货架 + 平面地图），
功能在主线真实实现，只保留取件最核心的三件事。

- 在线访问：https://qkb111.github.io/kuaidi-project/
- 仓库：https://github.com/qkb111/kuaidi-project

## 核心功能（首页一屏）

| 区域 | 功能 | 数据来源 |
| --- | --- | --- |
| 待取包裹票夹 | 渐变票条展开选中包裹，一键复制取件码，取到后移出票夹 | 粘贴短信/通知识别、手机通知中继同步（本地存储，无演示假数据） |
| 货架定位 | 大库真实货架图（上排/左侧长架/下排）点选定位、入口路线、4 层货架高亮；小库为顺丰仓与 302–352 站点总览 | 原 `main-station.html` / `map.html` 的货架与站点数据 |
| 出示身份码 | 底部唯一按钮，打开抽屉后跳转淘宝实时身份码 | 淘宝/菜鸟官方页面（不展示演示条码） |

添加包裹在右上角「···」：粘贴通知识别（`js/pickup-parser.js`，移植自 PickupCodeGrabber，规则 v14）、
去菜鸟看待取列表、配置手机通知中继（`relay/` + `android-notify/` 免 root 通知监听）。
货架号与层数在定位卡点选后保存在本机，下次打开仍在。

旧页面 `pickup.html` / `barcode.html` / `map.html` / `main-station.html` / `notify.html`
已并入首页，只保留跳转，避免旧链接失效。

## 目录结构

```
index.html          首页一屏：票夹 + 定位 + 身份码
style.css           主线样式（演示的紫色渐变票夹风格）
js/app.js           票夹、定位、地图、抽屉与中继同步逻辑
js/pickup-parser.js 取件码识别引擎（MIT，见 THIRD_PARTY_NOTICES.md）
docs/ui-ux/         前端演示原型与交接说明（设计来源，非产品入口）
docs/               项目计划等文档
relay/              通知中继服务（手机 → 网页 SSE）
android-notify/     免 root 通知监听 App
android-app/        校园取件 App
android-local/      本机待取同步试验脚本
test/               取件码识别回归测试（node test/pickup-parser.test.mjs）
```

## 本地预览

```bash
python -m http.server 8000
# 浏览器打开 http://localhost:8000
```

## 协作

改动前先读 [AGENTS.md](AGENTS.md)。`main` 有分支保护：协作者走 Pull Request，
仓库所有者保留直接推送权限。第三方许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
