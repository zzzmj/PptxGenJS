# PptxGenJS（简则 / 秒出 PPT 定制增强版）

本仓库基于开源 [gitbrent/PptxGenJS](https://github.com/gitbrent/PptxGenJS) 定制维护，负责同时为 **PC 前端浏览器直出** 和 **阿里云 FC 3.0 服务端导出** 提供同源的 `.pptx` 生成引擎。

---

## 一、交接必读（分支状态与下游同步链路）

1. **分支状态说明**：
   - **`master` 分支为当前最新主分支**（版本 `4.0.1`，原 `codex/highlight-transparency` 特性分支已合入 `master`），包含全部定制增强能力：
     - **基础定制**：文本渐变、文字高亮渐变与透明度、无效图片容错、媒体资源去重与压缩、CRLF 断行修复等
     - **4.0.1 增强能力**：
       - 统一单页 `spId` 分配与智能裂变编组（`<p:grpSp>`）
       - 12 类元素进入动画（`<p:timing>`）与切页转场（`<p:transition>`）
       - 全局背景音乐跨页循环自动播放（`setBackgroundMusic`）
       - Node 侧基于 `sharp` 的 SVG→PNG 预览图生成、跨页媒体下载与光栅化缓存
       - 移除中文单字拆分 hack，改用标准段落级 `eaLnBrk` 东亚断行属性，并移除旧版 `pitchFamily/charset` 修复 macOS PowerPoint 乱码
   - 下游 `jzpptx` 和 `pptx-export-fc` 线上实际使用的 4.0.1 产物即对应当前 `master` 分支；后续迭代直接基于 `master` 进行即可，`codex/highlight-transparency` 仅作为历史分支，无需再基于该分支开发。

2. **不再走阿里云私有 npm**：
   - 早期曾发包到阿里云私有 npm，现已废弃。下游改为**直接消费本仓库编译产物并纳入版本控制**，确保双端完全一致：
     - **浏览器端（`../jzpptx`）**：将 `dist/pptxgen.es.js`（及 `types/index.d.ts`）复制到 `jzpptx/src/vendor/pptxgenjs/`，由 `jzpptx/rsbuild.config.mjs` 的 `pptxgenjs$` alias 映射。
     - **FC 服务端（`../pptx-export-fc`）**：将 `dist/pptxgen.cjs.js` 同步为 `pptx-export-fc/zpptxgenjs.js`（可在 `pptx-export-fc` 中执行 `npm run sync:pptxgen` 自动同步）。

3. **远端仓库说明**：
   - `origin`：`https://gitee.com/jianzeppt_front/PptxGenJS.git`（组织主仓库）
   - `origin-legacy`：历史个人 GitHub 仓库备份

---

## 二、构建与本地验证

```bash
# 安装依赖
npm install

# 编译构建产物（输出 dist/pptxgen.es.js、dist/pptxgen.cjs.js、dist/pptxgen.bundle.js 等）
npm run build

# 生成类型定义
npm run defs

# 运行内置专项回归脚本（见 tools/ 目录）
node tools/test-invalid-image-url.cjs
node tools/test-media-dedupe.cjs
node tools/test-write-compression.cjs
node tools/test-highlight-transparency.cjs
node tools/test-group-animation.cjs
```

---

## 三、核心目录

- `src/`：TypeScript 源码（`gen-xml.ts`、`gen-objects.ts`、`gen-media.ts`、`pptxgen.ts` 等）
- `rollup.config.mjs` / `gulpfile.js`：ESM / CJS / Bundle 多产物构建配置
- `tools/`：针对导出缺陷（无效图片容错、媒体去重、压缩、高亮透明度、编组动画等）的独立回归验证脚本
- `dist/`：构建输出目录（已被 `.gitignore` 忽略，发布给下游时手动同步或通过下游同步脚本拉取）
