/* ==========================================================================
   实验 EM-03：示波器观察磁滞回线 (1:1 TH-MHC 实验仪 + 智能测试仪 + GW GOS-6031 X-Y)
   严格对照苏州大学叶超老师课件 P1~P20
   ========================================================================== */
(function (global) {
  'use strict';

  const U_STEPS = [0, 0.5, 1.0, 1.2, 1.5, 1.8, 2.0, 2.2, 2.5, 2.8, 3.0];
  const TABLE_US = [0.5, 1.0, 1.2, 1.5, 1.8, 2.0, 2.2, 2.5, 2.8, 3.0];

  // Realistic ferromagnetic silicon-steel sample parameters matching Slide 20 plot (Hm~350 A/m, Bm~0.20 T)
  function computeMagParams(uVolts, sampleIdx) {
    const scaleH = sampleIdx === 1 ? 118.0 : 145.0; // Sample 1 soft steel, Sample 2 slightly harder
    const Bs = sampleIdx === 1 ? 0.215 : 0.175;
    const H0 = sampleIdx === 1 ? 82.0 : 115.0;
    const HcMax = sampleIdx === 1 ? 46.0 : 78.0;

    const Hm = +(uVolts * scaleH).toFixed(1);
    if (Hm < 1) return { Hm: 0, Bm: 0, Hc: 0, Br: 0, Bs, H0 };

    const sat = Math.tanh(Hm / H0);
    // Initial magnetization curve Bm(Hm) with classic Rayleigh-to-saturation S-shape
    const Bm = +(Bs * Math.tanh(Math.pow(Hm / H0, 1.12))).toFixed(4);
    const Hc = +(HcMax * Math.pow(sat, 1.35)).toFixed(1);
    const Br = +(Bm * Math.tanh(Hc / (H0 * 0.85)) * 0.92).toFixed(4);
    return { Hm, Bm, Hc, Br, Bs, H0 };
  }

  global.SudaLab.registerPlugin('hysteresis', function createHysteresisPlugin(host) {
    const { osc, demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      power: false,
      wired: false,
      sample: 1,         // 1 or 2
      uIdx: 0,           // index into U_STEPS (0..10)
      r1Ohm: 5,          // 2.5 / 5 / 10 / 20 Ω
      demagPeakHit: false,
      demagDone: false,
      // TH-MHC Intelligent Meter state (Slide 19: 自校 -> 取样 -> 提取(Hc,Br) -> 提取(Hm,Bm) -> 复位)
      meterPhase: 'idle', // 'idle' | 'cal' | 'sampled' | 'hcbr' | 'hmbm'
      dispH: '000.0',
      dispB: '0.0000',
      dispLabel: '待机（请先按“自校”或“取样”）',
      measuredUs: new Set(),
      reportPassed: false
    };

    let guideEngine = null;

    function getU() { return U_STEPS[state.uIdx]; }

    // Custom B-H hysteresis loop generator for GW GOS-6031 X-Y mode
    const oscAdapter = {
      getChannelSpec(chKey) {
        const active = state.power && state.wired && getU() > 0;
        return { active, freq: 50, vpp: active ? 4 : 0 };
      },
      sampleChannel(chKey, tSec) {
        if (!state.power || !state.wired || getU() <= 0) return 0;
        const p = computeMagParams(getU(), state.sample);
        const theta = 2 * Math.PI * 50 * tSec;
        const hNorm = Math.sin(theta);
        const H = p.Hm * hNorm;
        if (chKey === 'ch1') return (H / 110); // Ux proportional to H
        const dir = Math.cos(theta) >= 0 ? -1 : 1; // ascending vs descending branch
        const shift = dir * p.Hc;
        const raw = Math.tanh((H + shift) / p.H0);
        const tipA = Math.tanh((p.Hm + shift) / p.H0);
        const tipB = Math.tanh((-p.Hm + shift) / p.H0);
        const bNorm = (2 * (raw - tipB) / Math.max(1e-5, tipA - tipB) - 1);
        return (p.Bm * bNorm) / 0.06; // Uy proportional to B
      },
      getCustomXYPoints(s, vDivX, vDivY) {
        if (!state.power || !state.wired || !s.ch1.enabled || !s.ch2.enabled || s.ch1.gnd || s.ch2.gnd) return null;
        const u = getU();
        if (u <= 0) return null;
        const p = computeMagParams(u, state.sample);
        const pts = [];
        const N = 260;
        // Scale: Ux = (L*R1/N1)*H -> ~0.0085 * (R1/5) V per A/m; Uy = (N2*S/(R2*C))*B -> ~14 V per T
        const vxScale = 0.0082 * (state.r1Ohm / 5);
        const vyScale = 14.2;

        const evalBranch = (H, dir) => {
          const shift = dir * p.Hc;
          const raw = Math.tanh((H + shift) / p.H0);
          const tPos = Math.tanh((p.Hm + shift) / p.H0);
          const tNeg = Math.tanh((-p.Hm + shift) / p.H0);
          const bNorm = 2 * (raw - tNeg) / Math.max(1e-5, tPos - tNeg) - 1;
          return p.Bm * bNorm;
        };

        // Lower branch (-Hm -> +Hm, ascending)
        for (let i = 0; i <= N; i++) {
          const H = -p.Hm + (2 * p.Hm * i) / N;
          const B = evalBranch(H, -1);
          pts.push([(H * vxScale) / vDivX, (B * vyScale) / vDivY]);
        }
        // Upper branch (+Hm -> -Hm, descending)
        for (let i = 0; i <= N; i++) {
          const H = p.Hm - (2 * p.Hm * i) / N;
          const B = evalBranch(H, +1);
          pts.push([(H * vxScale) / vDivX, (B * vyScale) / vDivY]);
        }
        return pts;
      }
    };

    function mount() {
      // Configure oscilloscope default neatly for X-Y viewing
      osc.state.ch1.enabled = true;
      osc.state.ch2.enabled = true;
      osc.knobs.ch1Volts.setValue(4, false); // 1V/div
      osc.knobs.ch2Volts.setValue(4, false); // 1V/div
      osc.knobs.ch1Pos.setValue(0, false);
      osc.knobs.ch2Pos.setValue(0, false);
      osc.knobs.horizPos.setValue(0, false);
      osc._syncUI();

      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 1:1 TH-MHC 型磁滞回线实验仪 (Slide 13) -->
          <div class="hw-box" id="hyst-exp-box">
            <div class="hw-box-head">
              <span class="hw-box-title">TH-MHC 型磁滞回线实验仪</span>
              <span class="hw-box-model">样品铁芯 · 励磁调压 · RC积分</span>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:center;margin-bottom:10px;">
              <!-- Toroidal Core Samples -->
              <div style="background:rgba(0,0,0,0.06);border:1px solid rgba(0,0,0,0.14);border-radius:8px;padding:8px;display:flex;justify-content:space-around;align-items:center;">
                <button class="btn btn-sm" id="hyst-sample-1" style="flex-direction:column;gap:3px;background:#e8e3c5;color:#1f2326;border-color:#7c7248;">
                  <span style="display:inline-block;width:28px;height:28px;border-radius:50%;border:6px solid #d4a626;background:#3a3f42;"></span>
                  <span style="font-size:10px;font-weight:800;">样品 1 (软磁)</span>
                </button>
                <button class="btn btn-sm" id="hyst-sample-2" style="flex-direction:column;gap:3px;background:#ddd8c4;color:#1f2326;border-color:#7c7248;">
                  <span style="display:inline-block;width:28px;height:28px;border-radius:50%;border:6px solid #a87928;background:#3a3f42;"></span>
                  <span style="font-size:10px;font-weight:800;">样品 2 (硅钢)</span>
                </button>
              </div>

              <!-- Power + Wiring -->
              <div style="display:flex;flex-direction:column;gap:7px;">
                <div style="display:flex;align-items:center;justify-content:space-between;background:rgba(0,0,0,0.06);padding:7px 10px;border-radius:7px;">
                  <span style="font-size:12px;font-weight:800;">实验仪电源</span>
                  <button class="btn btn-sm" id="hyst-pwr-btn" style="background:#d92d29;color:#fff;border-color:#7a1310;">电源：关</button>
                </div>
                <button class="btn btn-sm btn-primary" id="hyst-wire-btn">🔌 连接 X(H)→CH1, Y(B)→CH2</button>
              </div>
            </div>

            <!-- U 选择 (0 ~ 3.0V) & R1 选择 -->
            <div style="background:rgba(0,0,0,0.06);border:1px solid rgba(0,0,0,0.12);border-radius:8px;padding:9px 10px;margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <span style="font-size:12px;font-weight:800;">交流励磁电压 U 选择（退磁请先升至 3.0V 再缓缓降至 0V）</span>
                <strong id="hyst-u-label" style="font-family:var(--font-mono);font-size:13px;color:#0e5c4c;">U = 0.0 V</strong>
              </div>
              <input type="range" class="lab-slider" id="hyst-u-slider" min="0" max="${U_STEPS.length - 1}" step="1" value="0" />
              <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:9.5px;color:#4a5054;margin-top:4px;">
                ${U_STEPS.map((u) => `<span>${u}</span>`).join('')}
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:11px;">
              <span><strong>R1 取样电阻选择：</strong></span>
              <div style="display:flex;gap:4px;">
                ${[2.5, 5, 10, 20].map((r) => `<button class="rc-preset-btn" data-hyst-r1="${r}">${r}Ω</button>`).join('')}
              </div>
              <span style="color:#464d52;">积分电容 C₂ = 20 μF</span>
            </div>
          </div>

          <!-- 1:1 TH-MHC 型智能磁滞回线测试仪 (Slide 14 & Slide 19) -->
          <div class="hw-box dark" id="hyst-smart-box">
            <div class="hw-box-head">
              <span class="hw-box-title">TH-MHC 型智能磁滞回线测试仪</span>
              <span class="hw-box-model">数显直读 Hm / Bm / Hc / Br</span>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
              <div>
                <div style="font-size:10.5px;color:#9fb0c6;margin-bottom:3px;">磁场强度 H [A/m]</div>
                <div class="led-display green off" id="hyst-led-h">000.0</div>
              </div>
              <div>
                <div style="font-size:10.5px;color:#9fb0c6;margin-bottom:3px;">磁感应强度 B [T]</div>
                <div class="led-display green off" id="hyst-led-b">0.0000</div>
              </div>
            </div>

            <div id="hyst-meter-status" style="font-size:11.5px;color:var(--accent-cyan);background:rgba(0,0,0,0.3);padding:6px 10px;border-radius:6px;margin-bottom:10px;font-family:var(--font-mono);">
              状态：请开启电源后按「自校 → 取样 → 提取」读取参数
            </div>

            <!-- Slide 14 & 19: 5 round function buttons -->
            <div style="display:grid;grid-template-columns:repeat(5, 1fr);gap:6px;">
              <button class="btn btn-sm" id="hyst-btn-cal" style="background:#1c7a4a;border-color:#3ddc84;color:#fff;font-weight:700;">自校</button>
              <button class="btn btn-sm" id="hyst-btn-sample" style="background:#1c7a4a;border-color:#3ddc84;color:#fff;font-weight:700;">取样</button>
              <button class="btn btn-sm" id="hyst-btn-hcbr" style="background:#1b6d85;border-color:#4da3ff;color:#fff;font-weight:700;">提取Hc/Br</button>
              <button class="btn btn-sm" id="hyst-btn-hmbm" style="background:#1b6d85;border-color:#4da3ff;color:#fff;font-weight:700;">提取Hm/Bm</button>
              <button class="btn btn-sm" id="hyst-btn-reset" style="background:#b92b27;border-color:#ff6b6b;color:#fff;font-weight:700;">复位</button>
            </div>

            <div style="margin-top:9px;font-size:11px;color:#93a7be;line-height:1.45;">
              公式：<strong>H = N₁i₁ / L</strong>，<strong>U<sub>R1</sub> = (L·R₁/N₁)·H</strong>，<strong>B = -(R₂C / N₂S)·U<sub>C</sub></strong>
            </div>
          </div>
        </div>
      `;

      // Mount Report Table (Exact Slide 20 Table + Live Initial Magnetization Curve!)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>磁滞回线参数记录表（课件 P20）</span>
            <button class="btn btn-sm" id="hyst-fill-cur">抄录当前 U 读数</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr>
                  <th style="width:46px;">U/V</th>
                  <th>H<sub>m</sub>(A/m)</th>
                  <th>B<sub>m</sub>(T)</th>
                  <th>H<sub>c</sub>(A/m)</th>
                  <th>B<sub>r</sub>(T)</th>
                </tr>
              </thead>
              <tbody>
                ${TABLE_US.map((u, i) => `
                  <tr>
                    <td class="readonly-cell">${u.toFixed(1)}</td>
                    <td><input class="suda-input" id="hyst-hm-${i}" /></td>
                    <td><input class="suda-input" id="hyst-bm-${i}" /></td>
                    <td><input class="suda-input" id="hyst-hc-${i}" /></td>
                    <td><input class="suda-input" id="hyst-br-${i}" /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>起始磁化曲线（H<sub>m</sub> ~ B<sub>m</sub> 自动绘图）</span>
          </div>
          <div class="hw-canvas-frame">
            <canvas id="hyst-plot-canvas" height="165"></canvas>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="hyst-check-btn" style="flex:1;">核对数据并绘图</button>
          <button class="btn" id="hyst-export-btn">导出记录</button>
          <button class="btn" id="hyst-clear-btn">清空</button>
        </div>
        <div class="report-feedback" id="hyst-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《示波器观察磁滞回线》实验目的与原理（课件 P4–P10）</h4>
        <ul>
          <li>掌握用示波器 <strong>X-Y 模式</strong>观测铁磁材料基本磁化曲线与饱和磁滞回线的方法。</li>
          <li><strong>H → U<sub>x</sub> 转换</strong>：由安培环路定律 <strong>H = N<sub>1</sub>i<sub>1</sub> / L</strong>，取样电阻两端电压 <strong>U<sub>R1</sub> = i<sub>1</sub>R<sub>1</sub> = (L·R<sub>1</sub>/N<sub>1</sub>) H ∝ H</strong>。</li>
          <li><strong>B → U<sub>y</sub> 转换</strong>：次级线圈感应电动势经大时间常数 RC 积分电路后，<strong>B = -(R<sub>2</sub>C / N<sub>2</sub>S) U<sub>C</sub> ∝ U<sub>C</sub></strong>。</li>
          <li><strong>样品退磁要点</strong>：先将励磁电压 U 升至最大 <strong>3.0 V</strong> 使样品达磁饱和，再缓缓降至 <strong>0 V</strong>，屏上回线层层缩成中心一点，即消除剩磁。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawMagnetizationPlot();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('hyst-sample-1', () => { state.sample = 1; syncUI(); notifyChange(); });
      bind('hyst-sample-2', () => { state.sample = 2; syncUI(); notifyChange(); });

      bind('hyst-pwr-btn', () => {
        state.power = !state.power;
        if (global.SudaLab) global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('hyst-wire-btn', () => {
        state.wired = !state.wired;
        if (global.SudaLab) {
          global.SudaLab.playClick('toggle');
          global.SudaLab.showToast(state.wired ? '已将实验仪 X(H)→CH1、Y(B)→CH2 接至示波器' : '已断开磁滞回线连线');
        }
        syncUI(); notifyChange();
      });

      const uSlider = document.getElementById('hyst-u-slider');
      if (uSlider) {
        uSlider.addEventListener('input', () => {
          state.uIdx = parseInt(uSlider.value, 10);
          const u = getU();
          if (state.power && u >= 2.95) state.demagPeakHit = true;
          if (state.power && state.demagPeakHit && u === 0) {
            state.demagDone = true;
            if (global.SudaLab) global.SudaLab.showToast('✓ 磁滞回线已缩成中心一点，样品退磁完成！');
          }
          state.meterPhase = 'idle';
          if (global.SudaLab) global.SudaLab.playClick('detent');
          syncUI(); notifyChange();
        });
      }

      document.querySelectorAll('[data-hyst-r1]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.r1Ohm = parseFloat(btn.getAttribute('data-hyst-r1'));
          if (global.SudaLab) global.SudaLab.playClick('detent');
          syncUI(); notifyChange();
        });
      });

      // Smart Tester 5 buttons (Slide 19 workflow)
      bind('hyst-btn-cal', () => {
        if (!state.power) { global.SudaLab.showToast('请先开启实验仪电源'); return; }
        state.meterPhase = 'cal';
        state.dispH = '000.0'; state.dispB = '0.0000';
        state.dispLabel = '自校完成（系统零点已校准），请按「取样」';
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      });

      bind('hyst-btn-sample', () => {
        if (!state.power) return;
        const u = getU();
        if (u <= 0) { global.SudaLab.showToast('请先调高交流电压 U（如 1.0V ~ 3.0V）再取样'); return; }
        state.meterPhase = 'sampled';
        state.dispH = '----'; state.dispB = '----';
        state.dispLabel = `已完成 U=${u.toFixed(1)}V 周期采样！请点「提取Hc/Br」或「提取Hm/Bm」`;
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      });

      bind('hyst-btn-hcbr', () => {
        if (!state.power || getU() <= 0) return;
        const p = computeMagParams(getU(), state.sample);
        state.meterPhase = 'hcbr';
        state.dispH = p.Hc.toFixed(1);
        state.dispB = p.Br.toFixed(4);
        state.dispLabel = `当前提取【矫顽力 Hc / 剩磁 Br】（U = ${getU().toFixed(1)}V）`;
        state.measuredUs.add(getU());
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      });

      bind('hyst-btn-hmbm', () => {
        if (!state.power || getU() <= 0) return;
        const p = computeMagParams(getU(), state.sample);
        state.meterPhase = 'hmbm';
        state.dispH = p.Hm.toFixed(1);
        state.dispB = p.Bm.toFixed(4);
        state.dispLabel = `当前提取【最大磁场 Hm / 最大磁感 Bm】（U = ${getU().toFixed(1)}V）`;
        state.measuredUs.add(getU());
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      });

      bind('hyst-btn-reset', () => {
        state.meterPhase = 'idle';
        state.dispH = '000.0'; state.dispB = '0.0000';
        state.dispLabel = '已复位，等待下一组电压测量';
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      });

      // Report helpers
      bind('hyst-fill-cur', () => {
        const u = getU();
        const idx = TABLE_US.findIndex((v) => Math.abs(v - u) < 0.02);
        if (idx < 0 || !state.power) {
          global.SudaLab.showToast('请开启电源并将电压 U 调至表内档位（0.5 ~ 3.0V）');
          return;
        }
        const p = computeMagParams(u, state.sample);
        document.getElementById(`hyst-hm-${idx}`).value = p.Hm.toFixed(1);
        document.getElementById(`hyst-bm-${idx}`).value = p.Bm.toFixed(4);
        document.getElementById(`hyst-hc-${idx}`).value = p.Hc.toFixed(1);
        document.getElementById(`hyst-br-${idx}`).value = p.Br.toFixed(4);
        drawMagnetizationPlot();
        global.SudaLab.showToast(`已抄录 U = ${u.toFixed(1)}V 的 Hm/Bm/Hc/Br 并更新磁化曲线`);
      });

      bind('hyst-check-btn', validateReport);
      bind('hyst-clear-btn', () => {
        TABLE_US.forEach((_, i) => ['hm','bm','hc','br'].forEach((k) => {
          const el = document.getElementById(`hyst-${k}-${i}`);
          if (el) { el.value = ''; el.classList.remove('valid', 'invalid'); }
        }));
        state.reportPassed = false;
        const fb = document.getElementById('hyst-feedback');
        if (fb) fb.innerHTML = '';
        drawMagnetizationPlot();
        notifyChange();
      });
      bind('hyst-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        const md = [
          `# 苏州大学普通物理实验记录 · 示波器观察磁滞回线`,
          ``,
          `- **实验仪器**：GW INSTEK GOS-6031 示波器、TH-MHC 磁滞回线实验仪及智能测试仪`,
          `- **测试样品**：样品 ${state.sample}`,
          ``,
          `| U / V | Hm / (A/m) | Bm / T | Hc / (A/m) | Br / T |`,
          `| :---: | :---: | :---: | :---: | :---: |`,
          ...TABLE_US.map((u, i) => `| ${u.toFixed(1)} | ${g(`hyst-hm-${i}`)} | ${g(`hyst-bm-${i}`)} | ${g(`hyst-hc-${i}`)} | ${g(`hyst-br-${i}`)} |`)
        ].join('\n');
        openExport(md);
      });
    }

    function validateReport() {
      let okRows = 0;
      TABLE_US.forEach((u, i) => {
        const p = computeMagParams(u, state.sample);
        const hm = parseFloat(document.getElementById(`hyst-hm-${i}`)?.value);
        const bm = parseFloat(document.getElementById(`hyst-bm-${i}`)?.value);
        const hc = parseFloat(document.getElementById(`hyst-hc-${i}`)?.value);
        const br = parseFloat(document.getElementById(`hyst-br-${i}`)?.value);
        const chk = (v, t) => !isNaN(v) && Math.abs(v - t) / Math.max(1e-4, t) <= 0.06;
        const r1 = chk(hm, p.Hm), r2 = chk(bm, p.Bm), r3 = chk(hc, p.Hc), r4 = chk(br, p.Br);
        [['hm', r1], ['bm', r2], ['hc', r3], ['br', r4]].forEach(([k, ok]) => {
          const el = document.getElementById(`hyst-${k}-${i}`);
          if (el) { el.classList.remove('valid','invalid'); el.classList.add(ok ? 'valid' : 'invalid'); }
        });
        if (r1 && r2 && r3 && r4) okRows++;
      });
      drawMagnetizationPlot();
      state.reportPassed = okRows >= 5;
      const fb = document.getElementById('hyst-feedback');
      if (fb) {
        fb.innerHTML = okRows === TABLE_US.length
          ? `<div class="fb-item ok">🎉 全部 10 组磁滞参数核对通过！起始磁化曲线（Hm ~ Bm）已绘制完成。</div>`
          : `<div class="fb-item warn">当前通过 ${okRows} / ${TABLE_US.length} 组电压数据（建议依次调 U=0.5~3.0V 提取并抄录全部 10 组以完整绘出起始磁化曲线）。</div>`;
      }
      notifyChange();
    }

    function drawMagnetizationPlot() {
      const c = document.getElementById('hyst-plot-canvas');
      if (!c) return;
      const W = c.clientWidth || 320, H = 165;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0f1922';
      ctx.fillRect(0, 0, W, H);

      const pad = { l: 38, r: 14, t: 14, b: 26 };
      const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;

      // Grid
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 0.8;
      for (let i = 0; i <= 5; i++) {
        const x = pad.l + (pw * i) / 5;
        ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + ph); ctx.stroke();
      }
      for (let j = 0; j <= 4; j++) {
        const y = pad.t + (ph * j) / 4;
        ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + pw, y); ctx.stroke();
      }

      // Axes
      ctx.strokeStyle = '#9fb0c6';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + ph); ctx.lineTo(pad.l + pw, pad.t + ph);
      ctx.stroke();

      ctx.fillStyle = '#9fb0c6';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText('Bm(T)', 4, 12);
      ctx.fillText('Hm (A/m)', W - 56, H - 6);
      ctx.fillText('0.24', 4, pad.t + 6);
      ctx.fillText('0', 22, pad.t + ph + 4);
      ctx.fillText('450', W - 26, pad.t + ph + 14);

      // Collect user points
      const pts = [];
      TABLE_US.forEach((_, i) => {
        const hm = parseFloat(document.getElementById(`hyst-hm-${i}`)?.value);
        const bm = parseFloat(document.getElementById(`hyst-bm-${i}`)?.value);
        if (!isNaN(hm) && !isNaN(bm)) pts.push([hm, bm]);
      });
      pts.sort((a, b) => a[0] - b[0]);
      if (pts.length) {
        ctx.strokeStyle = '#48e5c2';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pad.l, pad.t + ph);
        pts.forEach(([h, b]) => {
          const x = pad.l + Math.min(1, h / 450) * pw;
          const y = pad.t + ph - Math.min(1, b / 0.24) * ph;
          ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.fillStyle = '#f7c010';
        pts.forEach(([h, b]) => {
          const x = pad.l + Math.min(1, h / 450) * pw;
          const y = pad.t + ph - Math.min(1, b / 0.24) * ph;
          ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
        });
      }
    }

    function syncUI() {
      const pwrBtn = document.getElementById('hyst-pwr-btn');
      if (pwrBtn) {
        pwrBtn.textContent = state.power ? '电源：开 (ON)' : '电源：关';
        pwrBtn.style.background = state.power ? '#168049' : '#d92d29';
      }
      const wireBtn = document.getElementById('hyst-wire-btn');
      if (wireBtn) wireBtn.textContent = state.wired ? '✓ 已接线 (X→CH1, Y→CH2)' : '🔌 连接 X(H)→CH1, Y(B)→CH2';
      const uLbl = document.getElementById('hyst-u-label');
      if (uLbl) uLbl.textContent = `U = ${getU().toFixed(1)} V`;
      const uSl = document.getElementById('hyst-u-slider');
      if (uSl) uSl.value = String(state.uIdx);

      document.getElementById('hyst-sample-1')?.classList.toggle('btn-amber', state.sample === 1);
      document.getElementById('hyst-sample-2')?.classList.toggle('btn-amber', state.sample === 2);
      document.querySelectorAll('[data-hyst-r1]').forEach((b) => {
        b.classList.toggle('active', parseFloat(b.getAttribute('data-hyst-r1')) === state.r1Ohm);
      });

      const ledH = document.getElementById('hyst-led-h');
      const ledB = document.getElementById('hyst-led-b');
      const st = document.getElementById('hyst-meter-status');
      if (ledH) { ledH.textContent = state.dispH; ledH.classList.toggle('off', !state.power); }
      if (ledB) { ledB.textContent = state.dispB; ledB.classList.toggle('off', !state.power); }
      if (st) st.textContent = state.power ? `状态：${state.dispLabel}` : '状态：测试仪未开机';
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《示波器观察磁滞回线》操作进度';
      const steps = [
        {
          id: 'h-1', title: '示波器调入 X-Y 模式并居中光点', slideRef: 'P16',
          desc: '打开 GW GOS-6031 电源，开启 CH1、CH2 并按下「X-Y」键；调亮度/聚焦与位移旋钮使光点位于屏幕中心。',
          targets: ['#osc-power-btn', '#btn-horiz-xy'],
          checks: () => [
            { text: '示波器开机、CH1/CH2 开启并切换至 X-Y 模式', met: osc.state.power && osc.state.horiz.xyMode && osc.state.ch1.enabled && osc.state.ch2.enabled }
          ]
        },
        {
          id: 'h-2', title: '连接磁滞回线实验仪并开机', slideRef: 'P13',
          desc: '点击「连接 X(H)→CH1, Y(B)→CH2」，再开启 TH-MHC 磁滞回线实验仪电源。',
          targets: ['#hyst-wire-btn', '#hyst-pwr-btn'],
          checks: () => [
            { text: 'X(H) 与 Y(B) 已接入示波器且实验仪开机', met: state.wired && state.power }
          ]
        },
        {
          id: 'h-3', title: '样品退磁（升至 3.0V 饱和再缓降至 0V）', slideRef: 'P17',
          desc: '把交流电压 U 调到最大值 3.0V 使样品达到磁饱和，然后缓缓降回到 0V，观察屏上磁滞回线逐层缩小为屏幕中心一点，消除剩磁！',
          targets: ['#hyst-u-slider'],
          checks: () => [
            { text: '曾升至 3.0V 达到饱和', met: state.demagPeakHit },
            { text: '缓缓降至 0V，回线缩成中心一点完成退磁', met: state.demagDone }
          ]
        },
        {
          id: 'h-4', title: '升压观察饱和磁滞回线', slideRef: 'P18',
          desc: '缓缓升高电压 U（如 2.0V ~ 3.0V），观察荧光屏上磁滞回线不断长大并在两端出现明显饱和弯曲！',
          targets: ['#hyst-u-slider'],
          checks: () => [
            { text: '升高电压 U ≥ 2.0V 观测到清晰饱和磁滞回线', met: state.power && state.wired && osc.state.horiz.xyMode && getU() >= 2.0 }
          ]
        },
        {
          id: 'h-5', title: '用智能测试仪测量 Hm, Bm, Hc, Br', slideRef: 'P19',
          desc: '在 TH-MHC 智能测试仪上依次按「自校 → 取样 → 提取Hc/Br → 提取Hm/Bm」读取当前电压下的磁学参数。',
          targets: ['#hyst-btn-cal', '#hyst-btn-sample', '#hyst-btn-hmbm'],
          checks: () => [
            { text: '完成至少 1 组电压的参数提取读数', met: state.measuredUs.size >= 1 }
          ]
        },
        {
          id: 'h-6', title: '记录数据并绘制起始磁化曲线', slideRef: 'P20',
          desc: '切到右侧「实验报告数据表」，测量多组电压（0.5~3.0V）并填入表格，自动绘制 Hm ~ Bm 起始磁化曲线并核对！',
          targets: ['#tab-btn-report'],
          checks: () => [
            { text: '记录并核对至少 5 组电压的磁滞参数', met: state.reportPassed }
          ]
        }
      ];

      guideEngine = new global.PluginGuideEngine(
        '示波器观察磁滞回线', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `磁滞回线演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage(idx === 0 ? '#osc-chassis' : '#hyst-exp-box', runId, 74);
        await demo._sleep(500, runId);
        if (idx === 0) {
          if (!osc.state.power) await demo._clickEl('#osc-power-btn', runId, null, 700);
          osc.knobs.inten.setValue(0.58, false);
          osc.knobs.focus.setValue(0.50, false);
          if (!osc.state.horiz.xyMode) {
            demo._setNarration('按下示波器右下角「X-Y」键，将屏幕切换为 X-Y 显示模式', 0.8);
            await demo._clickEl('#btn-horiz-xy', runId, null, 800);
          }
        } else if (idx === 1) {
          if (!state.wired) await demo._clickEl('#hyst-wire-btn', runId, null, 650);
          if (!state.power) await demo._clickEl('#hyst-pwr-btn', runId, null, 650);
        } else if (idx === 2) {
          if (!osc.state.power) { osc.state.power = true; osc.warmup = 1; }
          osc.state.horiz.xyMode = true; osc._syncUI();
          state.wired = true; state.power = true; syncUI();
          await demo._scrollToStage('#osc-chassis', runId, 74);
          demo._setNarration('① 先将电压 U 逐步升至最大 3.0V，使铁芯磁化饱和……', 0.4);
          for (let i = 0; i < U_STEPS.length; i++) {
            state.uIdx = i; if (getU() >= 2.95) state.demagPeakHit = true;
            syncUI(); notifyChange();
            await demo._sleep(260, runId);
          }
          demo._setNarration('② 再缓缓把电压 U 逐级降回 0V——看荧光屏！磁滞回线层层缩小成中心一点，退磁完成！', 0.92);
          for (let i = U_STEPS.length - 1; i >= 0; i--) {
            state.uIdx = i; if (i === 0) state.demagDone = true;
            syncUI(); notifyChange();
            await demo._sleep(320, runId);
          }
        } else if (idx === 3) {
          if (!osc.state.power) { osc.state.power = true; osc.warmup = 1; }
          osc.state.horiz.xyMode = true; osc._syncUI();
          state.wired = true; state.power = true; syncUI();
          await demo._scrollToStage('#osc-chassis', runId, 74);
          demo._setNarration('逐步升高交流励磁电压 U 至 2.8V，观察示波器荧光屏上饱满的 S 形饱和磁滞回线！', 0.85);
          for (let i = 1; i <= 9; i++) {
            state.uIdx = i; syncUI(); notifyChange();
            await demo._sleep(380, runId);
          }
        } else if (idx === 4) {
          if (!state.power) { state.power = true; state.wired = true; }
          if (getU() < 1.5) state.uIdx = 7; // 2.2V
          syncUI();
          demo._setNarration('① 按智能测试仪「自校」校准零点', 0.25);
          await demo._clickEl('#hyst-btn-cal', runId, null, 650);
          demo._setNarration('② 按「取样」采集当前励磁周期', 0.50);
          await demo._clickEl('#hyst-btn-sample', runId, null, 650);
          demo._setNarration('③ 按「提取Hc/Br」读出矫顽力与剩磁', 0.75);
          await demo._clickEl('#hyst-btn-hcbr', runId, null, 850);
          demo._setNarration('④ 按「提取Hm/Bm」读出最大磁场与最大磁感应强度！', 0.96);
          await demo._clickEl('#hyst-btn-hmbm', runId, null, 850);
        } else if (idx === 5) {
          demo._setNarration('切到「实验报告数据表」，抄录多组数据查看自动绘制的起始磁化曲线！', 0.85);
          await demo._clickEl('#tab-btn-report', runId, null, 700);
        }
        demo._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！`, 1);
        await demo._sleep(1100, runId);
      } catch (e) {
        if (e && e.message !== 'DEMO_CANCELLED') console.error(e);
      } finally {
        if (runId === demo._runId) { demo.stop(); notifyChange(); }
      }
    }

    return {
      usesOscilloscope: true,
      oscAdapter,
      mount,
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.wired = false; state.uIdx = 0;
        state.demagPeakHit = false; state.demagDone = false;
        state.meterPhase = 'idle'; state.dispH = '000.0'; state.dispB = '0.0000';
        state.measuredUs.clear(); state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p2: { cls: state.wired ? 'ok' : '', text: state.wired ? `磁滞回线：样品${state.sample} 已接入` : '磁滞回线：未连线' },
          p3: { cls: state.power ? 'ok' : '', text: state.power ? `励磁 U=${getU().toFixed(1)}V · ${state.demagDone ? '已退磁' : '待退磁'}` : 'TH-MHC：关机' }
        };
      },
      getCaution() {
        if (state.power && state.wired && !osc.state.horiz.xyMode && osc.state.power) {
          return { amber: true, text: '提示：观察磁滞回线须将示波器 HORIZONTAL 区的「X-Y」按钮按下！' };
        }
        return null;
      }
    };
  });
})(window);
