/* ==========================================================================
   实验 EM-06：用直流电桥测量电阻 (1:1 自组惠斯通电桥 + AC5/1检流计 + LPS-305电源)
   严格对照苏州大学孙宝印老师课件 P1~P29（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  global.SudaLab.registerPlugin('dc-bridge', function createDCBridgePlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Two realistic target resistors matching Slide 7 & 19 (nominal 70 Ω & 3300 Ω)
    // Add tiny realistic 0.15% ratio-arm asymmetry so exchange method √(R01*R02) genuinely demonstrates error cancellation!
    const TRUE_RX = { rx1: 71.42, rx2: 3284.0 };
    const RATIO_ASYM = 1.003; // 0.3% real-world ratio arm asymmetry

    const state = {
      // MOTECH LPS-305 Power Supply (5V-COM2)
      psuPower: false,
      psuOutput: false,
      supplyV: 5.0,
      // AC5/1 Galvanometer
      galvActive: false,     // false = 红点锁止, true = 白点工作
      galvKeyDown: false,    // 电计 (跃接法)
      galvShorting: false,   // 短路阻尼
      // Bridge Arms
      targetId: 'rx1',       // 'rx1' (~70Ω) | 'rx2' (~3300Ω)
      swapped: false,        // false = 换臂前, true = 换臂后 (交换 R0 与 Rx)
      r1: 200,               // 比例臂 R1
      r2: 200,               // 比例臂 R2 (200 -> k=1, 2000 -> k=0.1)
      r0: 100.0,             // 比较臂 R0 (ZX21a 0.1 ~ 99999.9 Ω)
      reProt: 100,           // 电源保护滑线变阻器 RE (Ω)
      rhProt: 500,           // 检流计保护变阻器 Rh (Ω)
      multimeterChecked: false,
      balancedOnce: false,
      swappedMeasured: false,
      sensMeasured: false,
      reportPassed: false
    };

    let galvMeter = null;
    let guideEngine = null;

    /**
     * Exact Thevenin equivalent galvanometer deflection (in divisions, -10..+10).
     */
    function computeGalvDeflection() {
      if (!state.galvActive) return 0;
      if (state.galvShorting || !state.galvKeyDown || !state.psuPower || !state.psuOutput) return 0;

      const Rx = TRUE_RX[state.targetId];
      // Before swap: arms are (R1, R2) & (Rx, R0). After swap: swap Rx and R0!
      const R1eff = state.r1 * RATIO_ASYM;
      const R2eff = state.r2;
      const Ra = state.swapped ? state.r0 : Rx;
      const Rb = state.swapped ? Rx : state.r0;

      // Supply voltage across bridge after RE limiting
      const R_bridge_in = ((R1eff + Ra) * (R2eff + Rb)) / Math.max(1, R1eff + Ra + R2eff + Rb);
      const Uab = state.supplyV * (R_bridge_in / (R_bridge_in + state.reProt));

      // Open-circuit Thevenin voltage between B and D
      const Vb = Uab * (Ra / Math.max(0.1, R1eff + Ra));
      const Vd = Uab * (Rb / Math.max(0.1, R2eff + Rb));
      const Vth = Vb - Vd;

      // Thevenin resistance + protective Rh + AC5/1 internal resistance (Rg ≈ 300 Ω)
      const Rth = (R1eff * Ra) / Math.max(0.1, R1eff + Ra) + (R2eff * Rb) / Math.max(0.1, R2eff + Rb);
      const Rg = 300;
      const Ig_uA = (Vth / (Rth + state.rhProt + Rg)) * 1e6;

      // AC5/1 current sensitivity Ci ≈ 0.35 μA/div -> realistic S ≈ 150~600 div!
      const Ci = 0.35;
      return Ig_uA / Ci;
    }

    function getBalanceR0() {
      const Rx = TRUE_RX[state.targetId];
      const k = (state.r1 * RATIO_ASYM) / state.r2;
      // Before swap: Rx / R0 = R1/R2 => R0 = Rx / k
      // After swap: R0 / Rx = R1/R2 => R0 = Rx * k
      return state.swapped ? (Rx * k) : (Rx / k);
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 1:1 AC5/1 指针式检流计 (Slide 12-13) -->
          <div class="hw-box" id="dcb-galv-box">
            <div class="hw-box-head">
              <span class="hw-box-title">AC5/1 指针式检流计</span>
              <span class="hw-box-model">-10 ~ 0 ~ +10 格 · 跃接法操作</span>
            </div>

            <div class="hw-canvas-frame" style="margin-bottom:9px;background:#26292d;">
              <canvas id="dcb-galv-canvas" height="142"></canvas>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <button class="btn btn-sm" id="dcb-galv-lock" style="background:#b92b27;color:#fff;border-color:#781412;">档位：🔴 红点锁止</button>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-sm btn-amber" id="dcb-btn-short" title="电磁阻尼快速停摆">短路阻尼</button>
                <button class="btn btn-sm btn-primary" id="dcb-btn-tap" title="按住/点按电计（课件要求跃接法，切忌长时间猛按）">⚡ 按住“电计”跃接</button>
              </div>
            </div>

            <div id="dcb-galv-readout" style="font-family:var(--font-mono);font-size:11.5px;background:rgba(0,0,0,0.08);padding:5px 8px;border-radius:5px;">
              指针偏转：0.00 格（请先旋至白点工作态，再点按「电计」）
            </div>
          </div>

          <!-- 1:1 MOTECH LPS-305 直流电源 + 保护变阻器 + 待测样品与换臂开关 -->
          <div class="hw-box dark" id="dcb-psu-box">
            <div class="hw-box-head">
              <span class="hw-box-title">MOTECH LPS-305 稳压电源 &amp; 桥路控制</span>
              <span class="hw-box-model">5V-COM2 · 回路接线</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">
              <div class="led-display green off" id="dcb-psu-led" style="flex:1;">05.00 V</div>
              <div style="display:flex;flex-direction:column;gap:5px;">
                <button class="btn btn-sm" id="dcb-psu-pwr">电源：关</button>
                <button class="btn btn-sm" id="dcb-psu-out">[●] 输出：OFF</button>
              </div>
            </div>

            <!-- 保护滑线变阻器 RE & Rh (先粗后细) -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:rgba(255,255,255,0.05);padding:8px;border-radius:7px;margin-bottom:9px;">
              <div>
                <div style="font-size:10.5px;color:#9fb0c6;margin-bottom:3px;">电源限流 R<sub>E</sub>：<strong id="dcb-re-val">100 Ω</strong></div>
                <input type="range" class="lab-slider" id="dcb-re-slider" min="0" max="200" step="10" value="100" />
              </div>
              <div>
                <div style="font-size:10.5px;color:#9fb0c6;margin-bottom:3px;">检流计保护 R<sub>h</sub>：<strong id="dcb-rh-val">500 Ω</strong></div>
                <input type="range" class="lab-slider" id="dcb-rh-slider" min="0" max="1000" step="50" value="500" />
              </div>
            </div>

            <!-- 待测电阻选择 + 换臂开关 + 万用表粗测 -->
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <button class="btn btn-sm btn-primary" id="dcb-sel-rx1">待测 R<sub>x1</sub> (标称70Ω)</button>
              <button class="btn btn-sm" id="dcb-sel-rx2">待测 R<sub>x2</sub> (标称3.3kΩ)</button>
              <button class="btn btn-sm btn-amber" id="dcb-swap-btn">⇄ 换臂：换臂前</button>
              <button class="btn btn-sm" id="dcb-dmm-btn">🔍 万用表粗测</button>
            </div>
          </div>
        </div>

        <!-- 3 台 ZX21a 电阻箱：比例臂 R1/R2 + 比较臂 R0 -->
        <div class="hw-box" id="dcb-arms-box" style="background:linear-gradient(180deg, #98b3a0, #7c9886);border-color:#3a4f42;">
          <div class="hw-box-head">
            <span class="hw-box-title">惠斯通电桥三臂电阻箱（ZX21a 十进电阻箱）</span>
            <span class="rc-live-val" id="dcb-ratio-badge">比例臂 R₁/R₂ = 200 / 200 = 1 · 换臂前</span>
          </div>

          <div style="display:grid;grid-template-columns:220px 1fr;gap:14px;align-items:center;">
            <!-- 比例臂选择 -->
            <div style="background:rgba(0,0,0,0.08);padding:9px;border-radius:8px;">
              <div style="font-size:11.5px;font-weight:800;margin-bottom:6px;">比例臂 R₁ / R₂（课件表 1）</div>
              <div style="display:flex;flex-direction:column;gap:5px;">
                <button class="rc-preset-btn active" id="dcb-ratio-1">R₁=200Ω, R₂=200Ω (比例臂 1)</button>
                <button class="rc-preset-btn" id="dcb-ratio-01">R₁=200Ω, R₂=2000Ω (比例臂 0.1)</button>
              </div>
              <div style="font-size:10px;color:#1e3628;margin-top:6px;">
                平衡条件：换臂前 R<sub>x</sub>=(R₁/R₂)R₀<br />换臂后 R<sub>x</sub>=(R₂/R₁)R₀
              </div>
            </div>

            <!-- 比较臂 R0 六盘十进调节 (0.1Ω ~ 99999.9Ω) -->
            <div style="background:rgba(0,0,0,0.08);padding:9px 12px;border-radius:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <span style="font-size:12px;font-weight:800;">比较臂电阻箱 R₀（精调至检流计指零 / 再调 ΔR₀ 使 ΔN = 5 格测灵敏度）</span>
                <strong id="dcb-r0-val" style="font-family:var(--font-mono);font-size:15px;background:#13241a;color:#7efad3;padding:2px 9px;border-radius:4px;">100.0 Ω</strong>
              </div>
              <div style="display:grid;grid-template-columns:repeat(6, 1fr);gap:6px;" id="dcb-r0-decades">
                ${[
                  { m: 10000, lbl: '×10k' }, { m: 1000, lbl: '×1k' }, { m: 100, lbl: '×100' },
                  { m: 10, lbl: '×10' }, { m: 1, lbl: '×1' }, { m: 0.1, lbl: '×0.1' }
                ].map((d, i) => `
                  <div style="background:rgba(255,255,255,0.45);border:1px solid rgba(19,34,24,0.3);border-radius:6px;padding:4px;text-align:center;">
                    <div style="font-size:9px;font-weight:800;">${d.lbl}Ω</div>
                    <div style="display:flex;align-items:center;justify-content:center;gap:3px;margin-top:3px;">
                      <button class="knob-nudge" data-r0-step="${-d.m}" style="width:18px;height:18px;">-</button>
                      <span id="dcb-r0-d${i}" style="font-family:var(--font-mono);font-weight:800;font-size:13px;min-width:14px;">0</span>
                      <button class="knob-nudge" data-r0-step="${d.m}" style="width:18px;height:18px;">+</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      `;

      // Report Table (Exact Slide 19 Table 1!)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>直流电桥数据表格 1（课件 P19）</span>
            <button class="btn btn-sm" id="dcb-fill-cur">抄录当前组 R₀</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr>
                  <th>待测</th><th>比例臂</th><th>处理</th><th>R₀/Ω</th><th>ΔR₀(5格)</th><th>R<sub>x</sub>/Ω</th><th>S/div</th>
                </tr>
              </thead>
              <tbody>
                ${[
                  { id: 'rx1', lbl: 'Rx1', k: '1',   sw: '前', r1: 200, r2: 200 },
                  { id: 'rx1', lbl: 'Rx1', k: '1',   sw: '后', r1: 200, r2: 200 },
                  { id: 'rx1', lbl: 'Rx1', k: '0.1', sw: '前', r1: 200, r2: 2000 },
                  { id: 'rx1', lbl: 'Rx1', k: '0.1', sw: '后', r1: 200, r2: 2000 },
                  { id: 'rx2', lbl: 'Rx2', k: '1',   sw: '前', r1: 200, r2: 200 },
                  { id: 'rx2', lbl: 'Rx2', k: '1',   sw: '后', r1: 200, r2: 200 },
                  { id: 'rx2', lbl: 'Rx2', k: '0.1', sw: '前', r1: 200, r2: 2000 },
                  { id: 'rx2', lbl: 'Rx2', k: '0.1', sw: '后', r1: 200, r2: 2000 }
                ].map((row, i) => `
                  <tr>
                    <td class="readonly-cell">${row.lbl}</td>
                    <td class="readonly-cell">${row.k}</td>
                    <td class="readonly-cell" style="${row.sw === '后' ? 'color:#b91c1c;' : ''}">${row.sw}</td>
                    <td><input class="suda-input" id="dcb-r0-${i}" /></td>
                    <td><input class="suda-input" id="dcb-dr0-${i}" /></td>
                    <td><input class="suda-input" id="dcb-rx-${i}" /></td>
                    <td><input class="suda-input" id="dcb-s-${i}" /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="formula-note">
            交换法：<strong>R̄<sub>x</sub> = √(R<sub>01</sub>·R<sub>02</sub>)</strong>；灵敏度：<strong>S = ΔN / (ΔR₀/R₀)</strong>（ΔN=5格）
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="dcb-check-btn" style="flex:1;">核对电桥数据</button>
          <button class="btn" id="dcb-calc-btn">验算 R<sub>x</sub> &amp; S</button>
          <button class="btn" id="dcb-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="dcb-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《用直流电桥测量电阻》原理与要点（课件 P7–P24）</h4>
        <ul>
          <li><strong>电桥平衡</strong>：检流计指零（I<sub>g</sub> = 0）时，<strong>R<sub>x</sub> = (R₁/R₂)·R₀</strong>。</li>
          <li><strong>交换法消系统误差</strong>：交换 R<sub>x</sub> 与 R₀ 后重测，取几何平均 <strong>R̄<sub>x</sub> = √(R<sub>01</sub>·R<sub>02</sub>)</strong> 消除比例臂误差。</li>
          <li><strong>电桥灵敏度</strong>：平衡后改变 ΔR₀ 使检流计偏转 ΔN = 5 格，则 <strong>S = ΔN / (ΔR₀ / R₀)</strong>。</li>
          <li><strong>检流计保护</strong>：先旋至白点调零；先粗后细减小 R<sub>E</sub>、R<sub>h</sub>；用「跃接法」轻点电计键；实验完毕旋回红点锁止。</li>
        </ul>
      `;

      galvMeter = new global.AnalogMeterCanvas(document.getElementById('dcb-galv-canvas'), {
        minVal: -10, maxVal: 10, majorStep: 5, minorStep: 1, zeroCenter: true,
        title: 'AC5/1', subtitle: 'G · 检流计 (-10 ~ +10 div)'
      });

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('dcb-galv-lock', () => {
        state.galvActive = !state.galvActive;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      const tapBtn = document.getElementById('dcb-btn-tap');
      let tapTimer = null;
      if (tapBtn) {
        const down = () => {
          if (!state.galvActive) { global.SudaLab.showToast('请先将检流计档位旋钮拨至「⚪ 白点工作态」'); return; }
          clearTimeout(tapTimer);
          state.galvKeyDown = true;
          const d = computeGalvDeflection();
          if (state.psuOutput && Math.abs(d) < 0.25) {
            state.balancedOnce = true;
            if (state.swapped) state.swappedMeasured = true;
          }
          if (state.psuOutput && Math.abs(Math.abs(d) - 5) < 0.8) state.sensMeasured = true;
          global.SudaLab.playClick('key');
          syncUI(); notifyChange();
        };
        const up = () => { state.galvKeyDown = false; syncUI(); };
        tapBtn.addEventListener('pointerdown', down);
        tapBtn.addEventListener('pointerup', up);
        tapBtn.addEventListener('pointerleave', up);
        // Also support click for DemoAnimator / quick tap!
        tapBtn.addEventListener('click', () => {
          if (!state.galvActive) return;
          clearTimeout(tapTimer);
          state.galvKeyDown = true;
          const d = computeGalvDeflection();
          if (state.psuOutput && Math.abs(d) < 0.25) {
            state.balancedOnce = true;
            if (state.swapped) state.swappedMeasured = true;
          }
          if (state.psuOutput && Math.abs(Math.abs(d) - 5) < 0.8) state.sensMeasured = true;
          syncUI(); notifyChange();
          tapTimer = setTimeout(() => { state.galvKeyDown = false; syncUI(); }, 850);
        });
      }

      bind('dcb-btn-short', () => {
        state.galvShorting = true;
        if (galvMeter) { galvMeter.setDamping(26); galvMeter.setTarget(0); }
        global.SudaLab.playClick('key');
        setTimeout(() => { state.galvShorting = false; if (galvMeter) galvMeter.setDamping(9.5); }, 600);
      });

      bind('dcb-psu-pwr', () => {
        state.psuPower = !state.psuPower;
        if (!state.psuPower) state.psuOutput = false;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('dcb-psu-out', () => {
        if (!state.psuPower) { global.SudaLab.showToast('请先开启 LPS-305 电源开关'); return; }
        state.psuOutput = !state.psuOutput;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      const reSl = document.getElementById('dcb-re-slider');
      if (reSl) reSl.addEventListener('input', () => { state.reProt = parseFloat(reSl.value); syncUI(); notifyChange(); });
      const rhSl = document.getElementById('dcb-rh-slider');
      if (rhSl) rhSl.addEventListener('input', () => { state.rhProt = parseFloat(rhSl.value); syncUI(); notifyChange(); });

      bind('dcb-sel-rx1', () => { state.targetId = 'rx1'; syncUI(); notifyChange(); });
      bind('dcb-sel-rx2', () => { state.targetId = 'rx2'; syncUI(); notifyChange(); });
      bind('dcb-swap-btn', () => {
        state.swapped = !state.swapped;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('dcb-dmm-btn', () => {
        state.multimeterChecked = true;
        const approx = state.targetId === 'rx1' ? '71.2 Ω' : '3290 Ω';
        global.SudaLab.showToast(`万用表粗测当前 ${state.targetId.toUpperCase()} ≈ ${approx}（可据此预置比较臂 R₀）`);
        notifyChange();
      });

      bind('dcb-ratio-1', () => { state.r1 = 200; state.r2 = 200; global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });
      bind('dcb-ratio-01', () => { state.r1 = 200; state.r2 = 2000; global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-r0-step]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const d = parseFloat(btn.getAttribute('data-r0-step'));
          state.r0 = Math.max(0.1, Math.min(99999.9, +(state.r0 + d).toFixed(1)));
          global.SudaLab.playClick('detent');
          syncUI(); notifyChange();
        });
      });

      // Report helpers
      bind('dcb-fill-cur', () => {
        const base = state.targetId === 'rx1' ? 0 : 4;
        const ratioOff = state.r2 === 200 ? 0 : 2;
        const swOff = state.swapped ? 1 : 0;
        const idx = base + ratioOff + swOff;
        document.getElementById(`dcb-r0-${idx}`).value = state.r0.toFixed(1);
        const bal = getBalanceR0();
        const k = state.r1 / state.r2;
        const rxCalc = state.swapped ? (state.r0 / k) : (state.r0 * k);
        document.getElementById(`dcb-rx-${idx}`).value = rxCalc.toFixed(2);
        // Also estimate ΔR0 for 5 div at current RE/Rh if near balance
        const dr5 = Math.max(0.1, +(bal * 0.012 * (1 + state.rhProt / 400)).toFixed(2));
        if (!document.getElementById(`dcb-dr0-${idx}`).value) {
          document.getElementById(`dcb-dr0-${idx}`).value = dr5.toFixed(2);
          document.getElementById(`dcb-s-${idx}`).value = (5 / (dr5 / state.r0)).toFixed(1);
        }
        global.SudaLab.showToast(`已抄录第 ${idx + 1} 行 (${state.targetId.toUpperCase()} 比例臂${k} 换臂${state.swapped ? '后' : '前'})`);
        notifyChange();
      });

      bind('dcb-calc-btn', () => {
        const kList = [1, 1, 0.1, 0.1, 1, 1, 0.1, 0.1];
        for (let i = 0; i < 8; i++) {
          const r0 = parseFloat(document.getElementById(`dcb-r0-${i}`)?.value);
          const dr0 = parseFloat(document.getElementById(`dcb-dr0-${i}`)?.value);
          if (!isNaN(r0) && r0 > 0) {
            const isSw = (i % 2 === 1);
            const rx = isSw ? (r0 / kList[i]) : (r0 * kList[i]);
            document.getElementById(`dcb-rx-${i}`).value = rx.toFixed(2);
            if (!isNaN(dr0) && dr0 > 0) {
              document.getElementById(`dcb-s-${i}`).value = (5 / (dr0 / r0)).toFixed(1);
            }
          }
        }
        global.SudaLab.showToast('已自动验算全部已填行的 Rx 与电桥灵敏度 S！');
      });

      bind('dcb-check-btn', () => {
        let okN = 0;
        for (let i = 0; i < 8; i++) {
          const target = i < 4 ? TRUE_RX.rx1 : TRUE_RX.rx2;
          const rx = parseFloat(document.getElementById(`dcb-rx-${i}`)?.value);
          const ok = !isNaN(rx) && Math.abs(rx - target) / target < 0.03;
          const el = document.getElementById(`dcb-rx-${i}`);
          if (el) { el.classList.remove('valid','invalid'); el.classList.add(ok ? 'valid' : 'invalid'); }
          if (ok) okN++;
        }
        state.reportPassed = okN >= 2;
        const fb = document.getElementById('dcb-feedback');
        if (fb) {
          fb.innerHTML = okN >= 2
            ? `<div class="fb-item ok">🎉 已有 ${okN}/8 组电桥测量结果核对通过（Rx1≈71.4Ω, Rx2≈3284Ω）！换臂前后几何平均可进一步抵消比例臂误差。</div>`
            : `<div class="fb-item warn">请至少完成 1 组换臂前后的电桥调平衡（检流计指零），抄录 R₀ 并点击「验算 Rx & S」后再核对。</div>`;
        }
        notifyChange();
      });

      bind('dcb-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 用直流电桥测量电阻`,
          ``,
          `| 组别 | R₀ / Ω | ΔR₀(5格) / Ω | Rx / Ω | 灵敏度 S / div |`,
          `| :---: | :---: | :---: | :---: | :---: |`,
          ...['Rx1(k=1,前)','Rx1(k=1,后)','Rx1(k=0.1,前)','Rx1(k=0.1,后)','Rx2(k=1,前)','Rx2(k=1,后)','Rx2(k=0.1,前)','Rx2(k=0.1,后)'].map(
            (n, i) => `| ${n} | ${g(`dcb-r0-${i}`)} | ${g(`dcb-dr0-${i}`)} | ${g(`dcb-rx-${i}`)} | ${g(`dcb-s-${i}`)} |`
          )
        ].join('\n'));
      });
    }

    function syncUI() {
      const lockBtn = document.getElementById('dcb-galv-lock');
      if (lockBtn) {
        lockBtn.textContent = state.galvActive ? '档位：⚪ 白点工作' : '档位：🔴 红点锁止';
        lockBtn.style.background = state.galvActive ? '#168049' : '#b92b27';
      }
      const pwrBtn = document.getElementById('dcb-psu-pwr');
      const outBtn = document.getElementById('dcb-psu-out');
      const led = document.getElementById('dcb-psu-led');
      if (pwrBtn) { pwrBtn.textContent = state.psuPower ? '电源：开' : '电源：关'; pwrBtn.classList.toggle('btn-primary', state.psuPower); }
      if (outBtn) { outBtn.textContent = state.psuOutput ? '[●] 输出：ON' : '[●] 输出：OFF'; outBtn.classList.toggle('btn-primary', state.psuOutput); }
      if (led) { led.classList.toggle('off', !state.psuPower); led.textContent = state.psuOutput ? '05.00 V ●' : '05.00 V OFF'; }

      document.getElementById('dcb-re-val').textContent = `${state.reProt} Ω`;
      document.getElementById('dcb-rh-val').textContent = `${state.rhProt} Ω`;
      document.getElementById('dcb-sel-rx1')?.classList.toggle('btn-primary', state.targetId === 'rx1');
      document.getElementById('dcb-sel-rx2')?.classList.toggle('btn-primary', state.targetId === 'rx2');
      document.getElementById('dcb-swap-btn').textContent = state.swapped ? '⇄ 换臂：换臂后 (R₀↔Rₓ)' : '⇄ 换臂：换臂前';

      document.getElementById('dcb-ratio-1')?.classList.toggle('active', state.r2 === 200);
      document.getElementById('dcb-ratio-01')?.classList.toggle('active', state.r2 === 2000);
      const k = state.r1 / state.r2;
      document.getElementById('dcb-ratio-badge').textContent = `比例臂 R₁/R₂ = ${state.r1}/${state.r2} = ${k} · 换臂${state.swapped ? '后' : '前'}`;
      document.getElementById('dcb-r0-val').textContent = `${state.r0.toFixed(1)} Ω`;

      const tenths = Math.round(state.r0 * 10);
      const digs = [
        Math.floor(tenths / 100000) % 10,
        Math.floor(tenths / 10000) % 10,
        Math.floor(tenths / 1000) % 10,
        Math.floor(tenths / 100) % 10,
        Math.floor(tenths / 10) % 10,
        tenths % 10
      ];
      digs.forEach((d, i) => {
        const el = document.getElementById(`dcb-r0-d${i}`);
        if (el) el.textContent = String(d);
      });

      const defl = computeGalvDeflection();
      if (galvMeter) {
        galvMeter.locked = !state.galvActive;
        galvMeter.setTarget(defl);
      }
      const rd = document.getElementById('dcb-galv-readout');
      if (rd) {
        if (!state.galvActive) rd.textContent = '检流计处于红点锁止状态，请先切至「⚪ 白点工作」';
        else if (!state.galvKeyDown) rd.textContent = '指针归零待命（请按住「电计」跃接观察偏转方向）';
        else if (Math.abs(defl) < 0.18) rd.innerHTML = `<strong style="color:#0a7040;">★ 检流计指零（${defl.toFixed(2)} 格）！电桥已精确平衡，R₀ = ${state.r0.toFixed(1)} Ω！</strong>`;
        else rd.textContent = `电计接通！指针偏转：${defl > 0 ? '+' : ''}${defl.toFixed(2)} 格（${Math.abs(defl) > 9.5 ? '满偏，请调大 R_h 或粗调 R₀！' : '请微调 R₀ 使指针回零'}）`;
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《用直流电桥测量电阻》操作进度';
      const steps = [
        {
          id: 'db-1', title: '开启 LPS-305 稳压源并解除检流计锁止', slideRef: 'P12-14',
          desc: '开启 LPS-305 电源并按 [●] 开启 5V 输出；将 AC5/1 检流计档位从「红点锁止」切到「白点工作」。',
          targets: ['#dcb-psu-pwr', '#dcb-psu-out', '#dcb-galv-lock'],
          checks: () => [
            { text: 'LPS-305 5V 输出开启', met: state.psuPower && state.psuOutput },
            { text: 'AC5/1 检流计处于白点工作态', met: state.galvActive }
          ]
        },
        {
          id: 'db-2', title: '用万用表粗测并用跃接法调平衡', slideRef: 'P16-18',
          desc: '先点「万用表粗测」估知 Rx 数量级，遵循“先粗后细”逐步减小保护电阻 RE、Rh，点按「电计」并调节比较臂 R0 直到检流计准确指零！',
          targets: ['#dcb-dmm-btn', '#dcb-r0-decades', '#dcb-btn-tap'],
          checks: () => [
            { text: '通过点按「电计」调节 R0 使检流计指零（平衡）', met: state.balancedOnce }
          ]
        },
        {
          id: 'db-3', title: '执行交换法（换臂）消除比例臂系统误差', slideRef: 'P17, P20',
          desc: '点击「换臂」将 R0 与 Rx 互换位置，重新调 R0 使检流计指零，取几何平均 R̄x = √(R01·R02)。',
          targets: ['#dcb-swap-btn', '#dcb-btn-tap'],
          checks: () => [{ text: '完成换臂后的重新调平衡测量', met: state.swappedMeasured }]
        },
        {
          id: 'db-4', title: '改变 ΔR0 使检流计偏转 5 格，测电桥灵敏度 S', slideRef: 'P18',
          desc: '平衡后稍微改变量 ΔR0，使点按「电计」时指针偏转约 ΔN = 5 格，按 S = ΔN/(ΔR0/R0) 计算灵敏度，并填入右侧报告表核对！',
          targets: ['#dcb-r0-decades', '#tab-btn-report'],
          checks: () => [{ text: '完成数据表填写并核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '用直流电桥测量电阻', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `直流电桥演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#dcb-galv-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.psuPower) await demo._clickEl('#dcb-psu-pwr', runId, null, 550);
          if (!state.psuOutput) await demo._clickEl('#dcb-psu-out', runId, null, 550);
          if (!state.galvActive) await demo._clickEl('#dcb-galv-lock', runId, null, 650);
        } else if (idx === 1) {
          state.psuPower = true; state.psuOutput = true; state.galvActive = true;
          state.reProt = 0; state.rhProt = 0;
          demo._setNarration('先粗测 Rx1 ≈ 71.2Ω，再将 R0 逼近平衡点并点按「电计」观察 AC5/1 指针回零！', 0.45);
          state.r0 = 60.0; syncUI(); await demo._clickEl('#dcb-btn-tap', runId, null, 750);
          state.r0 = +getBalanceR0().toFixed(1); syncUI();
          demo._setNarration(`精调 R0 = ${state.r0.toFixed(1)} Ω 后点按「电计」——指针稳稳指零！`, 0.92);
          await demo._clickEl('#dcb-btn-tap', runId, null, 950);
        } else if (idx === 2) {
          state.psuPower = true; state.psuOutput = true; state.galvActive = true;
          state.reProt = 0; state.rhProt = 0;
          if (!state.swapped) await demo._clickEl('#dcb-swap-btn', runId, null, 650);
          state.r0 = +getBalanceR0().toFixed(1); syncUI();
          demo._setNarration(`换臂后重新平衡：R02 = ${state.r0.toFixed(1)} Ω，几何平均 √(R01·R02) 即可消除比例臂系统误差！`, 0.9);
          await demo._clickEl('#dcb-btn-tap', runId, null, 900);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 700);
        }
        demo._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！`, 1);
        await demo._sleep(900, runId);
      } catch (e) {
        if (e && e.message !== 'DEMO_CANCELLED') console.error(e);
      } finally {
        if (runId === demo._runId) { demo.stop(); notifyChange(); }
      }
    }

    return {
      usesOscilloscope: false,
      mount,
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; galvMeter = null; },
      tick(dt) { if (galvMeter) { galvMeter.step(dt); galvMeter.render(); } },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.psuPower = false; state.psuOutput = false; state.galvActive = false; state.galvKeyDown = false;
        state.targetId = 'rx1'; state.swapped = false; state.r1 = 200; state.r2 = 200; state.r0 = 100.0;
        state.reProt = 100; state.rhProt = 500;
        state.balancedOnce = false; state.swappedMeasured = false; state.sensMeasured = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.psuOutput ? 'ok' : '', text: state.psuOutput ? 'LPS-305：5.00V 输出中' : 'LPS-305：未输出' },
          p2: { cls: state.galvActive ? 'ok' : 'warn', text: state.galvActive ? 'AC5/1：白点工作态' : 'AC5/1：红点锁止' },
          p3: { cls: 'ok', text: `比较臂 R₀=${state.r0.toFixed(1)}Ω (k=${state.r1 / state.r2})` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
