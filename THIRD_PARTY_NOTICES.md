# 第三方代码与许可

## PickupCodeGrabber

本仓库的取件码识别引擎移植自以下开源项目：

- 项目：PickupCodeGrabber（Xiaomi-HyperOs-pickup-code-grabber）
- 作者：O-kai（https://github.com/O-kai）
- 仓库：https://github.com/O-kai/Xiaomi-HyperOs-pickup-code-grabber
- 许可：MIT License

### 使用位置与修改说明

- `js/pickup-parser.js`：由上游 `PickupExtractor.java`（四层判定、语义排除、地点提取）和
  `ExtractorRules.java`（规则编译）移植为 JavaScript；规则数据来自上游 `rules/rules.json` v14。
- `android-notify/app/src/main/java/com/campusexpress/notify/PickupCodeExtractor.java`：
  同一套算法的 Java 精简实现（去掉 Android 依赖与用户规则），供免 root 监听 App 使用。
- 修改内容：去掉 Android 依赖（Context、日志、规则热更新、通知 Hook、用户自定义规则），
  保留提取算法与判定顺序；补充浏览器/Node 双端导出与 JVM 测试。
- 上游作者未对本移植版本背书。

### MIT License 全文

```
MIT License

Copyright (c) 2026 O-kai (https://github.com/O-kai)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```