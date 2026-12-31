/* ==========================================================================
   《示波器的使用（二）》实验报告数据表、李萨如图形缩略图采集、智能诊断与导出
   严格还原苏州大学课件 P16 表 1（RC 相位差）与 P19 表 2（李萨如图形测频率）
   ========================================================================== */
(function (global) {
  'use strict';

  // Exact 6 columns of Slide 16 Table 1 (C = 0.500 μF)
  const RC_COLS = [
    { f: 500,  c: 0.5, r: 200,  T: 2 },
    { f: 500,  c: 0.5, r: 500,  T: 2 },
    { f: 500,  c: 0.5, r: 1000, T: 2 },
    { f: 1000, c: 0.5, r: 200,  T: 1 },
    { f: 1000, c: 0.5, r: 500,  T: 1 },
    { f: 1000, c: 0.5, r: 1000, T: 1 }
  ];

  // Exact 5 columns of Slide 19 Table 2 (fy = 50 Hz)
  const LISS_COLS = [
    { fx: 25,  fy: 50, nx: 2, ny: 1 },
    { fx: 50,  fy: 50, nx: 1, ny: 1 },
    { fx: 100, fy: 50, nx: 1, ny: 2 },
    { fx: 150, fy: 50, nx: 1, ny: 3 },
    { fx: 200, fy: 50, nx: 1, ny: 4 }
  ];

  class Osc2Report {
    constructor(ctx) {
      this.ctx = ctx; // { osc, sdg, rc, getExp2Wiring, onChange }
      this.table1Passed = false;
      this.table2Passed = false;
      this.capturedCurves = new Array(LISS_COLS.length).fill(false);

      this.feedbackEl = document.getElementById('report2-feedback');
      this._bindButtons();
    }

    _rcTheory(col) {
      const xc = 1 / (2 * Math.PI * col.f * col.c * 1e-6);
      const rad = Math.atan(xc / col.r);
      const deg = (rad * 180) / Math.PI;
      const dtMs = (rad / (2 * Math.PI)) * col.T;
      return { rad, deg, dtMs };
    }

    _bindButtons() {
      const btnFillCurrentRC = document.getElementById('btn-e2-fill-rc');
      if (btnFillCurrentRC) {
        btnFillCurrentRC.addEventListener('click', () => {
          const f = this.ctx.sdg.freqHz;
          const r = this.ctx.rc.getR();
          const c = this.ctx.rc.getC_uF();
          const colIdx = RC_COLS.findIndex((col) =>
            Math.abs(col.f - f) < 2 && Math.abs(col.r - r) < 1 && Math.abs(col.c - c) < 0.005
          );
          if (colIdx < 0) {
            if (global.SudaLab) global.SudaLab.showToast('当前 (f, C, R) 不在表 1 的 6 组组合中（需 C=0.500μF, f=500/1000Hz, R=200/500/1000Ω）');
            return;
          }
          const cr = this.ctx.osc.getCursorReadings();
          if (cr.mode !== 'DT' || cr.dT <= 0) {
            if (global.SudaLab) global.SudaLab.showToast('请先用示波器 ΔT 光标量出 Δt 后再抄录');
            return;
          }
          const dtMs = cr.dT * 1000;
          const col = RC_COLS[colIdx];
          const phiExp = -(360 * dtMs) / col.T;
          const th = this._rcTheory(col);

          const elDt = document.getElementById(`e2-dt-${colIdx}`);
          const elExp = document.getElementById(`e2-pe-${colIdx}`);
          const elTh = document.getElementById(`e2-pt-${colIdx}`);
          if (elDt) elDt.value = dtMs.toFixed(3);
          if (elExp) elExp.value = phiExp.toFixed(1);
          if (elTh) elTh.value = (-th.deg).toFixed(1);
          if (global.SudaLab) global.SudaLab.showToast(`已抄录第 ${colIdx + 1} 组 (${col.f}Hz, ${col.r}Ω) 测量与计算值`);
        });
      }

      const btnCalcTheory = document.getElementById('btn-e2-calc-theory');
      if (btnCalcTheory) {
        btnCalcTheory.addEventListener('click', () => {
          RC_COLS.forEach((col, i) => {
            const th = this._rcTheory(col);
            const elTh = document.getElementById(`e2-pt-${i}`);
            if (elTh) elTh.value = (-th.deg).toFixed(1);
            const elDt = document.getElementById(`e2-dt-${i}`);
            const elExp = document.getElementById(`e2-pe-${i}`);
            if (elDt && elExp && elDt.value.trim() !== '') {
              const dtVal = parseFloat(elDt.value);
              if (!isNaN(dtVal) && dtVal > 0) {
                elExp.value = (-(360 * dtVal) / col.T).toFixed(1);
              }
            }
          });
          if (global.SudaLab) global.SudaLab.showToast('已按公式 φ_理论 = -arctg(1/2πfRC) 与 φ_实验 = -360Δt/T 自动验算');
        });
      }

      // Lissajous thumbnail capture buttons
      document.querySelectorAll('[data-liss-cap]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.getAttribute('data-liss-cap'), 10);
          const col = LISS_COLS[idx];
          const w = this.ctx.getExp2Wiring();
          if (w.mode !== 'lissajous' || !this.ctx.osc.state.horiz.xyMode || !this.ctx.sdg.isActiveOutput()) {
            if (global.SudaLab) global.SudaLab.showToast('请先切至李萨如接线、开启 X-Y 模式并打开 SDG1010 输出！');
            return;
          }
          if (Math.abs(this.ctx.sdg.freqHz - col.fx) > 1.5) {
            if (global.SudaLab) global.SudaLab.showToast(`当前 SDG1010 频率是 ${this.ctx.sdg.freqHz} Hz，请先调到 ${col.fx} Hz 再采集此列图形！`);
            return;
          }
          this._drawLissajousThumb(idx, col.fx, col.fy);
          this.capturedCurves[idx] = true;
          if (global.SudaLab) {
            global.SudaLab.playClick('success');
            global.SudaLab.showToast(`已采集 fx = ${col.fx} Hz 的李萨如图形缩略图！`);
          }
        });
      });

      const btnCheck = document.getElementById('btn-e2-check');
      if (btnCheck) btnCheck.addEventListener('click', () => this.validate());

      const btnClear = document.getElementById('btn-e2-clear');
      if (btnClear) btnClear.addEventListener('click', () => this.clear());

      const btnExport = document.getElementById('btn-e2-export');
      if (btnExport) btnExport.addEventListener('click', () => this.openExportModal());
    }

    _drawLissajousThumb(idx, fx, fy) {
      const c = document.getElementById(`liss-thumb-${idx}`);
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = 68;
      const H = 68;
      c.width = W * dpr;
      c.height = H * dpr;
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#11353c';
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(180, 240, 230, 0.2)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
      ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H);
      ctx.stroke();

      ctx.strokeStyle = '#75ffda';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const N = 400;
      const win = 2 / Math.min(fx, fy);
      const r = W * 0.37;
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * win;
        const x = W / 2 + r * Math.sin(2 * Math.PI * fx * t + 0.62);
        const y = H / 2 - r * Math.sin(2 * Math.PI * fy * t);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    clear() {
      RC_COLS.forEach((_, i) => {
        ['dt', 'pe', 'pt'].forEach((k) => {
          const el = document.getElementById(`e2-${k}-${i}`);
          if (el) { el.value = ''; el.classList.remove('valid', 'invalid'); }
        });
      });
      LISS_COLS.forEach((_, i) => {
        ['nx', 'ny'].forEach((k) => {
          const el = document.getElementById(`e2-${k}-${i}`);
          if (el) { el.value = ''; el.classList.remove('valid', 'invalid'); }
        });
        const c = document.getElementById(`liss-thumb-${i}`);
        if (c) {
          const ctx = c.getContext('2d');
          ctx.clearRect(0, 0, c.width, c.height);
        }
        this.capturedCurves[i] = false;
      });
      this.table1Passed = false;
      this.table2Passed = false;
      if (this.feedbackEl) this.feedbackEl.innerHTML = '';
      if (this.ctx.onChange) this.ctx.onChange();
    }

    validate() {
      const msgs = [];
      const mark = (el, ok) => {
        if (!el) return;
        el.classList.remove('valid', 'invalid');
        el.classList.add(ok ? 'valid' : 'invalid');
      };

      // ---- Validate Table 1 (6 RC columns) ----
      let t1OkCount = 0;
      RC_COLS.forEach((col, i) => {
        const th = this._rcTheory(col);
        const elDt = document.getElementById(`e2-dt-${i}`);
        const elPe = document.getElementById(`e2-pe-${i}`);
        const elPt = document.getElementById(`e2-pt-${i}`);
        const dtVal = parseFloat(elDt?.value);
        const peVal = parseFloat(elPe?.value);
        const ptVal = parseFloat(elPt?.value);

        const dtOk = !isNaN(dtVal) && Math.abs(dtVal - th.dtMs) / th.dtMs <= 0.08;
        // Accept both negative (-72.6°) per Slide 6 formula OR magnitude (+72.6°) or radians!
        const peDegMatch = !isNaN(peVal) && (
          Math.abs(Math.abs(peVal) - th.deg) <= Math.max(3.5, th.deg * 0.08) ||
          Math.abs(Math.abs(peVal) - th.rad) <= 0.09
        );
        const ptDegMatch = !isNaN(ptVal) && (
          Math.abs(Math.abs(ptVal) - th.deg) <= Math.max(2.5, th.deg * 0.05) ||
          Math.abs(Math.abs(ptVal) - th.rad) <= 0.06
        );

        mark(elDt, dtOk);
        mark(elPe, peDegMatch);
        mark(elPt, ptDegMatch);
        if (dtOk && peDegMatch && ptDegMatch) t1OkCount++;
      });

      this.table1Passed = (t1OkCount === RC_COLS.length);
      if (!this.table1Passed) {
        msgs.push({
          type: 'warn',
          text: `【表 1 · RC 相位差】当前通过 ${t1OkCount}/6 组。请在示波器上用 ΔT 光标测出各组 Δt(ms)，按 φ_实验 = -360·Δt/T 与 φ_理论 = -arctg(1/2πfRC) 计算（角度 ° 或弧度 rad 均可识别）。`
        });
      }

      // ---- Validate Table 2 (5 Lissajous columns) ----
      let t2OkCount = 0;
      let swappedWarning = false;
      LISS_COLS.forEach((col, i) => {
        const elNx = document.getElementById(`e2-nx-${i}`);
        const elNy = document.getElementById(`e2-ny-${i}`);
        const nx = parseInt(elNx?.value, 10);
        const ny = parseInt(elNy?.value, 10);
        const ratioOk = !isNaN(nx) && !isNaN(ny) && nx > 0 && ny > 0 &&
          Math.abs((col.fy * ny / nx) - col.fx) < 0.01;
        if (!ratioOk && !isNaN(nx) && !isNaN(ny) && nx > 0 && ny > 0 &&
          Math.abs((col.fy * nx / ny) - col.fx) < 0.01) {
          swappedWarning = true;
        }
        mark(elNx, ratioOk);
        mark(elNy, ratioOk);
        if (ratioOk) t2OkCount++;
      });

      this.table2Passed = (t2OkCount === LISS_COLS.length);
      if (swappedWarning) {
        msgs.push({
          type: 'err',
          text: `【表 2 · 经典易错点！】检测到 Nx 与 Ny 写反了！请牢记：Nx 是水平切线交点数、Ny 是竖直切线交点数，公式为 fx = fy · (Ny / Nx)（例如 fx=25Hz 时 Nx=2, Ny=1；fx=100Hz 时 Nx=1, Ny=2）。`
        });
      } else if (!this.table2Passed) {
        msgs.push({
          type: 'warn',
          text: `【表 2 · 李萨如图形】当前通过 ${t2OkCount}/5 组。可打开工作台「红切线计数辅助」直观数出各频率对应的 Nx 与 Ny。`
        });
      }

      if (this.table1Passed && this.table2Passed) {
        msgs.unshift({
          type: 'ok',
          text: '🎉 《示波器（二）》表 1（RC 相位差 6 组）与表 2（李萨如测频 5 组）全部核对通过！你可以点击「导出记录」保存 Markdown 实验报告。'
        });
        if (global.SudaLab) global.SudaLab.playClick('success');
      }

      if (this.feedbackEl) {
        this.feedbackEl.innerHTML = msgs.map((m) => `<div class="fb-item ${m.type}">${m.text}</div>`).join('');
      }
      if (this.ctx.onChange) this.ctx.onChange();
    }

    openExportModal() {
      const getVal = (id) => document.getElementById(id)?.value || '—';
      const md = [
        `# 苏州大学普通物理实验记录 · 示波器的使用（二）`,
        ``,
        `- **实验仪器**：GW INSTEK GOS-6031 示波器、SIGLENT SDG1010 函数信号发生器、交直流信号源、ZX21a 电阻箱、十进电容箱`,
        `- **记录时间**：${new Date().toLocaleString('zh-CN')}`,
        ``,
        `## 表 1：RC 串联电路相位差测量记录（C = 0.500 μF）`,
        `| 频率 f / Hz | R / Ω | T / ms | Δt / ms | φ_实验 (°) | φ_理论 (°) |`,
        `| :---: | :---: | :---: | :---: | :---: | :---: |`,
        ...RC_COLS.map((c, i) => `| ${c.f} | ${c.r.toFixed(1)} | ${c.T} | ${getVal(`e2-dt-${i}`)} | ${getVal(`e2-pe-${i}`)} | ${getVal(`e2-pt-${i}`)} |`),
        ``,
        `> 公式：$\\varphi_{\\text{实验}} = -360^\\circ \\cdot \\frac{\\Delta t}{T}$，$\\varphi_{\\text{理论}} = -\\operatorname{arctg}\\frac{1}{2\\pi f R C}$`,
        ``,
        `## 表 2：利用李萨如图形测频率记录（fy = 50 Hz）`,
        `| fx (实际) / Hz | fy / Hz | Nx (水平切点数) | Ny (竖直切点数) | fx = fy·(Ny/Nx) |`,
        `| :---: | :---: | :---: | :---: | :---: |`,
        ...LISS_COLS.map((c, i) => {
          const nx = parseFloat(getVal(`e2-nx-${i}`));
          const ny = parseFloat(getVal(`e2-ny-${i}`));
          const calc = (!isNaN(nx) && !isNaN(ny) && nx > 0) ? `${(c.fy * ny / nx).toFixed(1)} Hz` : '—';
          return `| ${c.fx} | ${c.fy} | ${getVal(`e2-nx-${i}`)} | ${getVal(`e2-ny-${i}`)} | ${calc} |`;
        })
      ].join('\n');

      const ta = document.getElementById('export-md-text');
      const modal = document.getElementById('modal-export');
      if (ta) ta.value = md;
      if (modal) modal.classList.add('open');
    }
  }

  global.Osc2Report = Osc2Report;
})(window);
