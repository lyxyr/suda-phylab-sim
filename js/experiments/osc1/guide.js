/* ==========================================================================
   《示波器的使用（一）》9 步交互式预习引导引擎 (对照课件第 21~31 页)
   实时检测器材状态、自动高亮目标旋钮/端口、支持步进锁定与单步演示
   ========================================================================== */
(function (global) {
  'use strict';

  class Osc1Guide {
    constructor(ctx) {
      this.ctx = ctx; // { osc, sig, df, cables, report, onStepChange }
      this.activeIdx = 0;
      this.enabled = true; // true = 预习引导模式, false = 自由练习模式
      this.completedSet = new Set();
      this._lastRenderSig = '';

      // Track whether user used GND during Step 7 (DC measurement)
      this.dcGndCalibrated = false;
      this.dcGndCursor1Div = null;

      this.steps = this._defineSteps();
      this.container = document.getElementById('guide-steps-list');
      this.render();
    }

    resetProgress() {
      this.activeIdx = 0;
      this.completedSet.clear();
      this.dcGndCalibrated = false;
      this.dcGndCursor1Div = null;
      this._lastRenderSig = '';
      this.render();
      this.applySpotlight();
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      this.applySpotlight();
    }

    _defineSteps() {
      return [
        {
          id: 'step-1-center',
          title: '旋钮置中间位置（开机前初检）',
          slideRef: 'P21',
          desc: '熟悉 GW GOS-6031 面板分布，将“亮度 (INTEN)”、“聚焦 (FOCUS)”、“垂直位移”、“水平位移”、“触发电平 (LEVEL)” 旋钮置于中间位置。（小技巧：双击任意模拟旋钮可直接归中）',
          targets: ['#knob-inten', '#knob-focus', '#knob-ch1-pos', '#knob-horiz-pos', '#knob-trig-level'],
          checks: (c) => {
            const s = c.osc.state;
            return [
              { text: 'INTEN（亮度）与 FOCUS（聚焦）置中', met: Math.abs(s.inten - 0.55) < 0.22 && Math.abs(s.focus - 0.5) < 0.16 },
              { text: 'CH1 垂直位移与水平位移置中（≈ 0 格）', met: Math.abs(s.ch1.position) <= 0.35 && Math.abs(s.horiz.position) <= 0.35 },
              { text: '触发电平 LEVEL 置中（≈ 0 格）', met: Math.abs(s.trigger.level) <= 0.55 }
            ];
          },
          demo: (c) => {
            c.osc.centerAllAnalogKnobs();
          }
        },
        {
          id: 'step-2-power',
          title: '开启示波器电源并调清晰扫描线',
          slideRef: 'P22-23',
          desc: '按下示波器左下角 POWER 电源开关，等待荧光屏点亮显示扫描线，微调 INTEN 使亮度适中、调节 FOCUS 使扫描线与屏幕字符锐利清晰。',
          targets: ['#osc-power-btn', '#knob-inten', '#knob-focus'],
          checks: (c) => {
            const s = c.osc.state;
            return [
              { text: '按下 POWER 开启示波器电源', met: s.power },
              { text: '调节亮度适中 (35% ~ 80%)', met: s.power && s.inten >= 0.35 && s.inten <= 0.80 },
              { text: '调节聚焦使扫描线和字符清晰', met: s.power && Math.abs(s.focus - 0.5) <= 0.12 }
            ];
          },
          demo: (c) => {
            if (!c.osc.state.power) document.getElementById('osc-power-btn').click();
            c.osc.knobs.inten.setValue(0.58, false);
            c.osc.knobs.focus.setValue(0.50, false);
          }
        },
        {
          id: 'step-3-sync',
          title: '接入 S1 交流信号并调节触发同步',
          slideRef: 'P24',
          desc: '将交直流信号源的 S1 与 GND 接到示波器 CH1（可点击端口手动接线或用下方快捷接线），开启信号源电源；按 SOURCE 选触发源为 CH1，旋转 LEVEL 使 TRIG\'D 绿灯亮起、波形稳定不滚动。',
          targets: ['[data-wire-port="S1"]', '[data-wire-port="ch1"]', '#sig-power-switch', '#btn-trig-source', '#knob-trig-level'],
          checks: (c) => {
            const w = c.cables.wires.ch1;
            const s = c.osc.state;
            return [
              { text: 'S1 接入 CH1 且黑夹已接 GND（未反接）', met: w.target === 'S1' && w.gnd && !w.reversed },
              { text: '拨动信号源电源开关至 ON（红灯亮）', met: c.sig.power },
              { text: '触发源 SOURCE 选择 CH1，且 TRIG\'D 同步锁稳', met: s.trigger.source === 'CH1' && c.osc.isTriggered }
            ];
          },
          demo: (c) => {
            if (!c.osc.state.power) document.getElementById('osc-power-btn').click();
            c.cables.applyPreset('s1-ch1');
            c.sig.setPower(true);
            c.osc.state.ch1.enabled = true;
            c.osc.state.ch1.gnd = false;
            c.osc.state.ch1.coupling = 'AC';
            c.osc.state.trigger.source = 'CH1';
            c.osc.knobs.trigLevel.setValue(0, false);
            c.osc._syncUI();
          }
        },
        {
          id: 'step-4-scale',
          title: '调节幅度与时间刻度，填写表 1',
          slideRef: 'P25-26',
          desc: '旋转 CH1 的 VOLTS/DIV（推荐 2V 或 1V）使正弦波上下占满 3~6 格；旋转 TIME/DIV（推荐 5ms 或 10ms）使屏幕显示 2~4 个完整周期。然后切到右侧「实验报告」填入表 1 的电压灵敏度与扫描时间。',
          targets: ['#knob-ch1-volts', '#knob-time-div'],
          checks: (c) => {
            const w = c.cables.wires.ch1;
            const spec = c.sig.getSpec('S1');
            const vDiv = c.osc.getCh1VoltsDiv();
            const tDiv = c.osc.getTimeDiv();
            const vSpanDiv = spec ? spec.vpp / vDiv : 0;
            const cyclesOnScreen = spec ? (10 * tDiv * spec.freq) : 0;
            return [
              { text: '波形垂直幅度适中（约占 3 ~ 6.5 格）', met: w.target === 'S1' && c.osc.isTriggered && vSpanDiv >= 2.8 && vSpanDiv <= 6.8 },
              { text: '波形水平宽度适中（屏内约 1.5 ~ 5 个完整周期）', met: w.target === 'S1' && c.osc.isTriggered && cyclesOnScreen >= 1.4 && cyclesOnScreen <= 5.5 }
            ];
          },
          demo: (c) => {
            if (!c.osc.isTriggered) this.steps[2].demo(c);
            c.osc.knobs.ch1Volts.setValue(3, false); // 2V/div
            c.osc.knobs.timeDiv.setValue(6, false);  // 5ms/div
          }
        },
        {
          id: 'step-5-vpp',
          title: '光标测量 S1 交流峰峰值 Up-p',
          slideRef: 'P27',
          desc: '按光标模式键切换至 ΔV；用 C1-C2 键切换待移光标，旋转 VARIABLE（或直接在荧光屏上拖动虚线）把光标 1 对准波形最低点、光标 2 对准波形最高点，读出屏幕左上角 ΔV1 即为 Up-p！',
          targets: ['#btn-cursor-mode', '#btn-cursor-select', '#knob-variable'],
          checks: (c) => {
            const cr = c.osc.getCursorReadings();
            const spec = c.sig.getSpec('S1');
            const relErr = spec && spec.vpp > 0 ? Math.abs(cr.dV - spec.vpp) / spec.vpp : 1;
            return [
              { text: '光标模式设为 ΔV（水平双虚线）', met: cr.mode === 'DV' },
              { text: '移动 C1 至波谷、C2 至波峰（ΔV 与真实 Up-p 误差 < 4%）', met: c.cables.wires.ch1.target === 'S1' && c.osc.isTriggered && cr.mode === 'DV' && relErr < 0.04 }
            ];
          },
          demo: (c) => {
            if (!c.osc.isTriggered) this.steps[3].demo(c);
            const spec = c.sig.getSpec('S1');
            const vDiv = c.osc.getCh1VoltsDiv();
            const halfDiv = (spec.vpp / 2) / vDiv;
            const pos = c.osc.state.ch1.position;
            c.osc.state.cursors.mode = 'DV';
            c.osc.state.cursors.v1Div = pos - halfDiv;
            c.osc.state.cursors.v2Div = pos + halfDiv;
            c.osc._syncUI();
          }
        },
        {
          id: 'step-6-tf',
          title: '光标测量 S1 周期 T 与频率 f',
          slideRef: 'P28',
          desc: '按光标模式键切换至 ΔT（垂直双虚线），将光标 1 对准某一完整周期的左端、光标 2 对准右端，读出周期 ΔT；再按一次光标模式键切至 1/ΔT，即可直接读出频率 f（也可对比右下角硬件频率计）。',
          targets: ['#btn-cursor-mode', '#btn-cursor-select', '#knob-variable'],
          checks: (c) => {
            const cr = c.osc.getCursorReadings();
            const spec = c.sig.getSpec('S1');
            const trueT = spec && spec.freq > 0 ? 1 / spec.freq : 0;
            const relErr = trueT > 0 ? Math.abs(cr.dT - trueT) / trueT : 1;
            return [
              { text: '切换光标模式为 ΔT 或 1/ΔT（垂直双虚线）', met: cr.mode === 'DT' || cr.mode === 'FREQ' },
              { text: 'C1、C2 精确卡住 1 个完整周期（误差 < 4%）', met: c.cables.wires.ch1.target === 'S1' && c.osc.isTriggered && (cr.mode === 'DT' || cr.mode === 'FREQ') && relErr < 0.04 }
            ];
          },
          demo: (c) => {
            if (c.cables.wires.ch1.target !== 'S1') this.steps[3].demo(c);
            const spec = c.sig.getSpec('S1');
            const tDiv = c.osc.getTimeDiv();
            const periodDiv = (1 / spec.freq) / tDiv;
            c.osc.state.cursors.mode = 'DT';
            c.osc.state.cursors.t1Div = -periodDiv / 2;
            c.osc.state.cursors.t2Div = periodDiv / 2;
            c.osc._syncUI();
          }
        },
        {
          id: 'step-7-dc',
          title: '测量 S4 直流电压 U（DC + GND 法）',
          slideRef: 'P29',
          desc: '将 CH1 改接至 S4，把 CH1 耦合切到 DC！① 按下 GND 键，用 ΔV 光标把 C1 对准扫描线（地电位基线）；② 关闭 GND 键并确保信号源开启，将 C2 对准上移后的直流扫描线，读出 ΔV 即为直流电压 U。',
          targets: ['[data-wire-port="S4"]', '#btn-ch1-acdc', '#btn-ch1-gnd', '#btn-cursor-mode', '#knob-variable'],
          checks: (c) => {
            const w = c.cables.wires.ch1;
            const s = c.osc.state;
            const cr = c.osc.getCursorReadings();
            const spec = c.sig.getSpec('S4');

            // Latch ground reference step when GND is pressed and C1 is aligned to baseline
            if (s.power && s.ch1.coupling === 'DC' && s.ch1.gnd && cr.mode === 'DV') {
              const dist1 = Math.abs(cr.v1Div - s.ch1.position);
              const dist2 = Math.abs(cr.v2Div - s.ch1.position);
              if (Math.min(dist1, dist2) < 0.16) {
                this.dcGndCalibrated = true;
              }
            }

            const relErr = spec && spec.dcOffset > 0 ? Math.abs(cr.dV - spec.dcOffset) / spec.dcOffset : 1;
            const dcMeasured = w.target === 'S4' && w.gnd && !w.reversed && c.sig.power &&
              s.ch1.coupling === 'DC' && !s.ch1.gnd && cr.mode === 'DV' && relErr < 0.04;

            return [
              { text: 'S4 接入 CH1 且 CH1 耦合切换为 DC（屏幕显示 =）', met: w.target === 'S4' && s.ch1.coupling === 'DC' },
              { text: '按下 GND 并将 ΔV 光标 1 对准地电位基线', met: this.dcGndCalibrated },
              { text: '关闭 GND，开启信号源，将光标 2 对准直流线读出 ΔV', met: dcMeasured }
            ];
          },
          demo: (c) => {
            c.cables.applyPreset('s4-ch1');
            c.sig.setPower(true);
            c.osc.state.ch1.coupling = 'DC';
            c.osc.state.ch1.gnd = false;
            c.osc.knobs.ch1Volts.setValue(3, false); // 2V/div
            c.osc.knobs.ch1Pos.setValue(0, false);
            const spec = c.sig.getSpec('S4');
            c.osc.state.cursors.mode = 'DV';
            c.osc.state.cursors.v1Div = 0;
            c.osc.state.cursors.v2Div = spec.dcOffset / c.osc.getCh1VoltsDiv();
            this.dcGndCalibrated = true;
            c.osc._syncUI();
          }
        },
        {
          id: 'step-8-df',
          title: '用 DF2175A 测量 S1 有效值 U2',
          slideRef: 'P30',
          desc: '将信号源 S1 与 GND 接到 DF2175A 的 INPUT；按下红色 POWER 电源键（默认最大 300V 档），打开信号源开关；向左（逆时针）旋转量程旋钮，使指针超过满刻度的 1/2 且不超量程，点击表盘可放大精确读数！',
          targets: ['[data-wire-port="df"]', '#df-power-btn', '#knob-df-range'],
          checks: (c) => {
            const w = c.cables.wires.df;
            const st = c.df.getStatus();
            return [
              { text: 'S1 接入 DF2175A INPUT（共地 GND）且信号源 ON', met: w.target === 'S1' && w.gnd && c.sig.power },
              { text: '按下 DF2175A 红色 POWER 开关', met: st.power },
              { text: '向左旋量程至指针超过满刻度 1/2 且不超量程', met: w.target === 'S1' && c.sig.power && st.inGoodZone }
            ];
          },
          demo: (c) => {
            c.cables.applyPreset('s1-df');
            c.sig.setPower(true);
            if (!c.df.power) c.df.setPower(true);
            const vrms = c.sig.getAcRms('S1', c.cables.wires.df);
            // Pick tightest range >= vrms
            const ranges = global.DF_RANGES;
            let bestIdx = ranges.length - 1;
            for (let i = 0; i < ranges.length; i++) {
              if (ranges[i].volts >= vrms * 1.03) {
                bestIdx = i;
                break;
              }
            }
            c.df.setRangeIdx(bestIdx);
          }
        },
        {
          id: 'step-9-report',
          title: '填写实验报告数据表并核对误差',
          slideRef: 'P31',
          desc: '切换到右侧「实验报告数据表」标签页，填入表 1 与表 2 的全部测量结果，按 U₁ = Up-p / (2√2) 计算有效值 U₁，点击「核对实验数据」检查读数与偏差，完成后可一键导出实验记录！',
          targets: ['#tab-btn-report'],
          checks: (c) => {
            return [
              { text: '表 1（电压灵敏度、扫描时间）已填写并通过校验', met: c.report.table1Passed },
              { text: '表 2（S1 与 S4 全部测量值及 U₁ 计算）通过校验', met: c.report.table2Passed }
            ];
          },
          demo: (c) => {
            const tabBtn = document.getElementById('tab-btn-report');
            if (tabBtn) tabBtn.click();
          }
        }
      ];
    }

    evaluate() {
      // Do not prematurely auto-jump steps while an interactive demo animation is mid-flight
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
          global.SudaLab.showToast(`已完成第 ${this.activeIdx + 1} 步！自动进入下一步`);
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
      if (!document.body.classList.contains('exp-1')) return;
      document.querySelectorAll('.spotlight-target').forEach((el) => {
        el.classList.remove('spotlight-target');
      });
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
      if (firstEl) {
        firstEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (global.SudaLab) global.SudaLab.showToast(`已高亮第 ${this.activeIdx + 1} 步对应的面板控件`);
    }

    render(force = true) {
      if (!this.container) return;
      const evaluated = this.steps.map((step) => step.checks(this.ctx));
      const sig = `${this.activeIdx}|${Array.from(this.completedSet).join(',')}|` +
        evaluated.map((rs) => rs.map((r) => (r.met ? '1' : '0')).join('')).join('|');
      if (!force && sig === this._lastRenderSig) return;
      this._lastRenderSig = sig;

      const doneCount = this.completedSet.size;
      const total = this.steps.length;

      const progText = document.getElementById('guide-progress-text');
      const progFill = document.getElementById('guide-progress-fill');
      const guideBadge = document.getElementById('guide-tab-badge');
      if (progText) progText.textContent = `${doneCount} / ${total} 步已完成`;
      if (progFill) progFill.style.width = `${Math.round((doneCount / total) * 100)}%`;
      if (guideBadge) guideBadge.textContent = `${doneCount}/${total}`;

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
          <div class="guide-step ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}" data-step-idx="${idx}">
            <div class="guide-step-header">
              <div class="step-num">${isDone ? '✓' : idx + 1}</div>
              <div class="step-title">${step.title}</div>
              <span class="step-tag">${isDone ? '已完成' : step.slideRef}</span>
            </div>
            <div class="guide-step-body">
              <div>${step.desc}</div>
              <ul class="guide-checklist">${checklistHtml}</ul>
              <div class="guide-actions">
                <button class="btn btn-sm" data-act="locate" data-idx="${idx}">定位旋钮</button>
                <button class="btn btn-sm btn-amber" data-act="demo" data-idx="${idx}">▶ 动画示范本步</button>
                ${idx < total - 1 ? `<button class="btn btn-sm" data-act="next" data-idx="${idx}">下一步 →</button>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');

      this.container.querySelectorAll('.guide-step').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          const idx = parseInt(card.getAttribute('data-step-idx'), 10);
          this.setActiveStep(idx);
        });
      });

      this.container.querySelectorAll('button[data-act]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = btn.getAttribute('data-act');
          const idx = parseInt(btn.getAttribute('data-idx'), 10);
          if (act === 'locate') {
            this.setActiveStep(idx);
            this.locateCurrentStep();
          } else if (act === 'demo') {
            this.setActiveStep(idx);
            if (this.ctx.demo) {
              this.ctx.demo.playStep(idx, this.steps[idx].title);
            } else {
              this.steps[idx].demo(this.ctx);
              if (this.ctx.osc && this.ctx.osc.onStateChange) this.ctx.osc.onStateChange();
              else this.evaluate();
            }
          } else if (act === 'next') {
            this.setActiveStep(idx + 1);
          }
        });
      });
    }
  }

  global.Osc1Guide = Osc1Guide;
})(window);
