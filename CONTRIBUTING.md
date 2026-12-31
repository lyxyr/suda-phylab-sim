# 贡献指南 · Contributing to SUDA PhyLab Sim

感谢你对 **苏州大学物理虚拟实验室（SUDA PhyLab Sim）** 的关注！欢迎各位同学提交 Issue（反馈仪器细节、公式笔误或页面 Bug）或直接发起 Pull Request。

## 1. 本地开发与调试

本项目无须任何打包工具，推荐直接运行内置的无缓存 HTTP 服务器：

```bash
python server.py
```

访问 `http://localhost:8765`，修改任意 CSS/JS 后刷新页面即可看到最新改动。

## 2. 如何新增或修改一个实验插件

每个实验由两部分组成，全部通过全局 `window.SudaLab` 注册：

1. **交互仿真插件**：位于 `js/experiments/<exp-id>.js`
   ```js
   global.SudaLab.registerPlugin('<exp-id>', function (host) {
     // host 提供: { osc, demo, stageEl, guideTitleEl, guideStepsEl,
     //              guideProgTextEl, guideProgFillEl, reportEl,
     //              principlesEl, notifyChange, openExport }
     return {
       usesOscilloscope: false, // 若需复用顶部 GW GOS-6031 示波器则设为 true 并提供 oscAdapter
       mount() {},
       unmount() {},
       tick(dt) {},
       onSystemChange() {},
       setGuidedMode(flag) {},
       reset() {},
       getStatusPills() { return { p1: ..., p2: ..., p3: ... }; },
       getCaution() { return null; }
     };
   });
   ```
2. **报告抄写 / 示例数据 / 思考题资料**：位于 `js/handbook/data-<category>.js`，通过 `global.SudaLab.registerHandbook('<exp-id>', { author, objectives, instruments, principles, formulas, steps, precautions, sampleData, questions })` 注册。
3. 在 `js/lab-registry.js` 中注册元信息，并在 `index.html` 底部引入对应脚本（记得更新缓存版本号 `?v=...`）。

## 3. 提交前自检建议

- **禁止在页面 DOM / 报告手册文本中写入未转义的 `$...$` LaTeX 源码**（项目零依赖离线运行，未加载 KaTeX，公式请使用 Unicode 符号与下标，或 HTML `<sub>`/`<sup>`）。
- 若安装了 Node.js，可对修改的 JS 文件执行语法检查：
  ```bash
  node --check js/experiments/<your-file>.js
  ```
- 请确保在 `http://localhost:8765` 与直接双击 `index.html`（`file://` 协议）下均能正常切换与重置。
