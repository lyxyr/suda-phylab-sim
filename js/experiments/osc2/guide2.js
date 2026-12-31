/* ==========================================================================
   《示波器的使用（二）》8 步交互式预习引导引擎 (对照课件 P13~19)
   Part 1: RC 串联电路相位差测量 (CH1=U, CH2=U_R)
   Part 2: 利用李萨如图形测频率 (X-Y 模式, fx=25/50/100/150/200 Hz)
   ========================================================================== */
(function (global) {
  'use strict';

  class Osc2Guide {
    constructor(ctx) {
      this.ctx = ctx; // { osc, sig, sdg, rc, getExp2Wiring, setExp2Wiring, report2, demo2 }
      this.activeIdx = 0;
      this.enabled = true;
      this.completedSet = new Set();
      this._lastRenderSig = '';
      this.visitedLissFreqs = new Set();

      this.steps = this._defineSteps();
      this.container = document.getElementById('guide2-steps-list');
      this.render(true);
    }

    resetProgress() {
      this.activeIdx = 0;
      this.completedSet.clear();
      this.visitedLissFreqs.clear();
      this._lastRenderSig = '';
      this.render(true);
      this.applySpotlight();
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      this.applySpotlight();
    }

    _defineSteps() {
      return [
        {
          id: 'e2-step-1-wire-rc',
          title: '连接 RC 串联相位差实验电路',
          slideRef: 'P13',
          desc: '将 SDG1010 函数信号发生器、电容箱 C、电阻箱 R 串联成 RC 回路；示波器 CH1 测输入总电压 U，CH2 测电阻两端电压 U_R（并保持共地）。可点击下方「RC 相位差接线」一键布线。',
          targets: ['#wire2-rc', '[data-wire-port="ch1"]', '[data-wire-port="ch2"]'],
          checks: (c) => {
            const w = c.getExp2Wiring();
            return [
              { text: '已接入 RC 串联电路（CH1 接总电压 U，CH2 接电阻电压 U_R）', met: w.mode === 'rc' && w.gnd }
            ];
          }
        },
        {
          id: 'e2-step-2-rc-vals',
          title: '设置电容箱 C = 0.500 μF 与电阻箱 R',
          slideRef: 'P14, P16',
          desc: '对照表 1 实验要求：将四盘电容箱调至 C = 0.500 μF（×0.1μF 旋钮旋至 5），将六盘电阻箱调至第一组阻值 R = 200.0 Ω（或 500Ω / 1000Ω，注意不能停在 0Ω！）。',
          targets: ['#c-d1', '#r-d2', '#rc-c-box', '#rc-r-box'],
          checks: (c) => {
            const r = c.rc.getR();
            const cap = c.rc.getC_uF();
            return [
              { text: '电容箱调至 C = 0.500 μF', met: Math.abs(cap - 0.5) < 0.002 },
              { text: '电阻箱调至表 1 要求阻值（200 / 500 / 1000 Ω）', met: [200, 500, 1000].some((v) => Math.abs(r - v) < 0.5) }
            ];
          }
        },
        {
          id: 'e2-step-3-sdg',
          title: '设置 SDG1010 输出 500 Hz 正弦波',
          slideRef: 'P14',
          desc: '按下 SIGLENT SDG1010 左下角电源键，选择 Sine 正弦波，设置频率 f = 500 Hz（或 1000 Hz），然后按下 CH1 上方 Output 键使绿色输出灯亮起。',
          targets: ['#sdg-power-btn', '#sdg-freq-500', '#sdg-out-ch1'],
          checks: (c) => {
            const sdg = c.sdg;
            return [
              { text: '开启 SDG1010 电源并选正弦波 (Sine)', met: sdg.power && sdg.waveform === 'Sine' },
              { text: '频率设为 500 Hz 或 1000 Hz，并开启 CH1 Output（绿灯亮）', met: sdg.isActiveOutput() && (Math.abs(sdg.freqHz - 500) < 1 || Math.abs(sdg.freqHz - 1000) < 1) }
            ];
          }
        },
        {
          id: 'e2-step-4-dual',
          title: '调节示波器双踪稳定显示 U 与 U_R',
          slideRef: 'P15',
          desc: '开启示波器电源，同时打开 CH1 和 CH2 通道（关闭 X-Y 模式），触发源选 CH1 并稳住波形，调节两通道 VOLTS/DIV 及 TIME/DIV（如 0.2ms/div）使两路存在相位差的正弦波清晰叠放。',
          targets: ['#osc-power-btn', '#btn-ch1-on', '#btn-ch2-on', '#knob-time-div'],
          checks: (c) => {
            const s = c.osc.state;
            const w = c.getExp2Wiring();
            return [
              { text: '示波器开机、退出 X-Y，且 CH1 与 CH2 同时开启', met: s.power && !s.horiz.xyMode && s.ch1.enabled && s.ch2.enabled && !s.ch1.gnd && !s.ch2.gnd },
              { text: '触发源 CH1 锁稳波形，且屏幕清晰呈现两个有相位差的正弦波', met: w.mode === 'rc' && c.osc.isTriggered && c.rc.getR() > 0 && c.osc.getTimeDiv() <= 0.001 && c.osc.getTimeDiv() >= 0.00005 }
            ];
          }
        },
        {
          id: 'e2-step-5-dt',
          title: '用 ΔT 光标测相位时间差 Δt（完成表 1）',
          slideRef: 'P15-16',
          desc: '按光标模式键切至 ΔT，将光标 C1、C2 分别对准两正弦波的相邻同向过零点（或相邻波峰），读出 Δt，按 φ_实验 = 360·Δt/T 与 φ_理论 = -arctg(1/2πfRC) 计算；依次切换 R=200/500/1000Ω 和 f=500/1000Hz 填完表 1！',
          targets: ['#btn-cursor-mode', '#btn-cursor-select', '#knob-variable'],
          checks: (c) => {
            const cr = c.osc.getCursorReadings();
            const phys = c.rc.getRCPhysics(c.sdg.freqHz);
            const trueDtSec = phys.dtMs / 1000;
            const relErr = trueDtSec > 0 ? Math.abs(cr.dT - trueDtSec) / trueDtSec : 1;
            return [
              { text: '开启 ΔT 垂直时间光标', met: cr.mode === 'DT' },
              { text: 'C1、C2 精确卡住两正弦波的相位时间差 Δt（误差 < 6%）', met: c.getExp2Wiring().mode === 'rc' && c.osc.isTriggered && cr.mode === 'DT' && relErr < 0.06 }
            ];
          }
        },
        {
          id: 'e2-step-6-xy',
          title: '改接李萨如测频电路并切入 X-Y 模式',
          slideRef: 'P17',
          desc: '将 SDG1010 (E_x) 接示波器 CH1(X)，将交直流信号源 S1 (50Hz 标准正弦波 E_y) 接示波器 CH2(Y) 并开启信号源电源；然后按下示波器水平区的「X-Y」键！',
          targets: ['#wire2-lissajous', '#sig2-power-switch', '#btn-horiz-xy'],
          checks: (c) => {
            const w = c.getExp2Wiring();
            const s = c.osc.state;
            return [
              { text: '改接李萨如电路（CH1=SDG1010，CH2=交直流信号源 S1）', met: w.mode === 'lissajous' && w.gnd },
              { text: 'SDG1010 输出 ON 且交直流信号源电源 ON', met: c.sdg.isActiveOutput() && c.sig.power },
              { text: '示波器开启 CH1、CH2 并切换至 X-Y 模式', met: s.power && s.ch1.enabled && s.ch2.enabled && s.horiz.xyMode }
            ];
          }
        },
        {
          id: 'e2-step-7-liss',
          title: '调频观测李萨如图形并数切点数 Nx, Ny',
          slideRef: 'P18-19',
          desc: '依次将 SDG1010 频率调至 25、50、100、150、200 Hz，在荧光屏上观察稳定闭合的李萨如图形（可打开「红切线计数」直观数出水平切点数 Nx、竖直切点数 Ny），验证 fx = fy·(Ny/Nx) 并采集图形入表 2！',
          targets: ['#sdg-quick-freqs', '#btn-toggle-tangents'],
          checks: (c) => {
            const w = c.getExp2Wiring();
            const s = c.osc.state;
            if (w.mode === 'lissajous' && s.power && s.horiz.xyMode && c.sdg.isActiveOutput() && c.sig.power) {
              [25, 50, 100, 150, 200].forEach((f) => {
                if (Math.abs(c.sdg.freqHz - f) < 0.25) this.visitedLissFreqs.add(f);
              });
            }
            return [
              { text: '在 X-Y 模式下至少调出 2 个目标频率的稳定李萨如图形（当前已观测 ' + this.visitedLissFreqs.size + '/5 个）', met: this.visitedLissFreqs.size >= 2 },
              { text: '开启辅助红切线或读出水平切点数 Nx 与竖直切点数 Ny', met: this.visitedLissFreqs.size >= 2 && (c.osc.showLissajousTangents || this.visitedLissFreqs.size >= 3) }
            ];
          }
        },
        {
          id: 'e2-step-8-report',
          title: '填写《示波器（二）》表 1、表 2 并核对',
          slideRef: 'P16, P19',
          desc: '切换到右侧「实验报告数据表」，填入 RC 相位差表 1（6 组）与李萨如图形表 2（5 组 Nx/Ny 及图形采集），点击「核对实验数据」校验公式与切点比值，支持一键导出完整 Markdown 报告！',
          targets: ['#tab-btn-report'],
          checks: (c) => {
            return [
              { text: '表 1（RC 相位差 6 组数据）核对通过', met: c.report2 && c.report2.table1Passed },
              { text: '表 2（李萨如图形 5 组 Nx/Ny 与切点比值）核对通过', met: c.report2 && c.report2.table2Passed }
            ];
          }
        }
      ];
    }

    evaluate() {
      if (this.ctx.demo && this.ctx.demo.running) {
        this.render(false);
        return;
      }
      let changed = false;
      let newlyDoneIdx = -1;

      this.steps.forEach((step, idx) => {
        const results = step.checks(this.ctx);
        const allMet = results.every((r) => r.met);
        if (allMet && !this.completedSet.has(step.id)) {
          this.completedSet.add(step.id);
          changed = true;
          newlyDoneIdx = idx;
        }
      });

      if (newlyDoneIdx === this.activeIdx && this.activeIdx < this.steps.length - 1) {
        if (global.SudaLab) {
          global.SudaLab.playClick('success');
          global.SudaLab.showToast(`已完成《示波器（二）》第 ${this.activeIdx + 1} 步！`);
        }
        this.activeIdx++;
      }

      this.render(false);
      this.applySpotlight();
      if (changed && this.ctx.onStepChange) this.ctx.onStepChange();
    }

    setActiveStep(idx) {
      this.activeIdx = Math.max(0, Math.min(this.steps.length - 1, idx));
      this.render(true);
      this.applySpotlight();
    }

    applySpotlight() {
      if (!document.body.classList.contains('exp-2')) return;
      document.querySelectorAll('.spotlight-target').forEach((el) => el.classList.remove('spotlight-target'));
      if (!this.enabled) return;
      const step = this.steps[this.activeIdx];
      if (!step || !step.targets) return;
      step.targets.forEach((sel) => {
        const el = document.querySelector(sel);
        if (el) el.classList.add('spotlight-target');
      });
    }

    locateCurrentStep() {
      this.applySpotlight();
      const step = this.steps[this.activeIdx];
      if (!step || !step.targets || !step.targets.length) return;
      const firstEl = document.querySelector(step.targets[0]);
      if (firstEl) firstEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (global.SudaLab) global.SudaLab.showToast(`已高亮第 ${this.activeIdx + 1} 步对应控件`);
    }

    render(force = true) {
      if (!this.container) return;
      const evaluated = this.steps.map((step) => step.checks(this.ctx));
      const sig = `${this.activeIdx}|${Array.from(this.completedSet).join(',')}|${this.visitedLissFreqs.size}|` +
        evaluated.map((rs) => rs.map((r) => (r.met ? '1' : '0')).join('')).join('|');
      if (!force && sig === this._lastRenderSig) return;
      this._lastRenderSig = sig;

      const doneCount = this.completedSet.size;
      const total = this.steps.length;

      const progText = document.getElementById('guide2-progress-text');
      const progFill = document.getElementById('guide2-progress-fill');
      const guideBadge = document.getElementById('guide-tab-badge');
      if (progText) progText.textContent = `${doneCount} / ${total} 步已完成`;
      if (progFill) progFill.style.width = `${Math.round((doneCount / total) * 100)}%`;
      if (guideBadge && document.body.classList.contains('exp-2')) {
        guideBadge.textContent = `${doneCount}/${total}`;
      }

      this.container.innerHTML = this.steps.map((step, idx) => {
        const isActive = idx === this.activeIdx;
        const isDone = this.completedSet.has(step.id);
        const results = evaluated[idx];
        const checklistHtml = results.map((r) => `
          <li class="${r.met || isDone ? 'met' : ''}">
            <span class="chk">${r.met || isDone ? '✓' : ''}</span>
            <span>${r.text}</span>
          </li>
        `).join('');

        return `
          <div class="guide-step ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}" data-e2-idx="${idx}">
            <div class="guide-step-header">
              <div class="step-num">${isDone ? '✓' : idx + 1}</div>
              <div class="step-title">${step.title}</div>
              <span class="step-tag">${isDone ? '已完成' : step.slideRef}</span>
            </div>
            <div class="guide-step-body">
              <div>${step.desc}</div>
              <ul class="guide-checklist">${checklistHtml}</ul>
              <div class="guide-actions">
                <button class="btn btn-sm" data-e2-act="locate" data-idx="${idx}">定位旋钮</button>
                <button class="btn btn-sm btn-amber" data-e2-act="demo" data-idx="${idx}">▶ 动画示范本步</button>
                ${idx < total - 1 ? `<button class="btn btn-sm" data-e2-act="next" data-idx="${idx}">下一步 →</button>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');

      this.container.querySelectorAll('.guide-step').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          this.setActiveStep(parseInt(card.getAttribute('data-e2-idx'), 10));
        });
      });

      this.container.querySelectorAll('button[data-e2-act]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = btn.getAttribute('data-e2-act');
          const idx = parseInt(btn.getAttribute('data-idx'), 10);
          if (act === 'locate') {
            this.setActiveStep(idx);
            this.locateCurrentStep();
          } else if (act === 'demo') {
            this.setActiveStep(idx);
            if (this.ctx.demo2) {
              this.ctx.demo2.playExp2Step(idx, this.steps[idx].title);
            }
          } else if (act === 'next') {
            this.setActiveStep(idx + 1);
          }
        });
      });
    }
  }

  global.Osc2Guide = Osc2Guide;
})(window);
