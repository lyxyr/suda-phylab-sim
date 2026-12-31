/* ==========================================================================
   实验 EM-07：双臂电桥测低电阻 (1:1 QJ44型直流双臂电桥 + 板式双臂电桥铜棒电阻率)
   严格对照苏州大学叶超老师课件 P1~P14（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const QJ44_K = [0.01, 0.1, 1, 10, 100];

  global.SudaLab.registerPlugin('kelvin-bridge', function createKelvinBridgePlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Realistic Cu metal rod (ρ_Cu ≈ 1.72e-8 Ω·m, L = 400.0 mm, d = 3.000 mm -> s = 7.069 mm² -> Rx ≈ 0.000973 Ω)
    // Realistic Fast Fuse (Rx ≈ 0.0468 Ω)
    const SAMPLES = {
      cu:   { name: '铜金属棒 (Cu)',   trueRx: 0.000973, Lmm: 400.0, dmm: [2.998, 3.002, 3.000], bestK: 0.01 },
      fuse: { name: '快速熔断器',      trueRx: 0.04680,  Lmm: 0,     dmm: [],                     bestK: 1    }
    };

    const state = {
      powerB: false,         // B 内电源开关 (通/断)
      sample: 'cu',          // 'cu' | 'fuse'
      fourWireOk: true,      // 严格四端接法 (C1/C2外, P1/P2内)
      kIdx: 0,               // 倍率 k (0.01, 0.1, 1, 10, 100)
      stepDial: 0.05,        // QJ44 步进盘 (0.00 .. 0.10 Ω, 0.01步进)
      slideDial: 0.0050,     // QJ44 滑线盘 (0.0000 .. 0.0110 Ω)
      sensLevel: 0.6,        // 灵敏度旋钮 (0.1 .. 1.0)
      keyB: false,           // B 电源按钮
      keyG: false,           // G 检流计按钮
      cuBalanced: false,
      fuseBalanced: false,
      reportPassed: false
    };

    let galvMeter = null;
    let guideEngine = null;

    function getK() { return QJ44_K[state.kIdx]; }
    function getRn() { return +(state.stepDial + state.slideDial).toFixed(5); }

    function computeDeflection() {
      if (!state.powerB || !(state.keyB && state.keyG)) return 0;
      const samp = SAMPLES[state.sample];
      // If wrong 2-wire connection is simulated, adds 0.015Ω contact resistance!
      const effectiveRx = samp.trueRx + (state.fourWireOk ? 0 : 0.015);
      const RxGuess = getK() * getRn();
      const relDiff = (RxGuess - effectiveRx) / Math.max(1e-5, effectiveRx);
      return relDiff * 140 * state.sensLevel;
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 1:1 QJ44 型直流双臂电桥前面板 (上海正阳仪表厂 · Slide 11) -->
          <div class="hw-box" id="kb-qj44-box">
            <div class="hw-box-head">
              <span class="hw-box-title">QJ44 型直流双臂电桥（0.2 级）</span>
              <span class="hw-box-model">C₁/P₁/P₂/C₂ 四端法 · 上海正阳</span>
            </div>

            <div class="hw-canvas-frame" style="margin-bottom:8px;background:#26292d;">
              <canvas id="kb-galv-canvas" height="132"></canvas>
            </div>

            <!-- 倍率盘 & 电源/检流计按钮 (B / G) -->
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="font-size:11px;font-weight:800;">倍率 k：</span>
                ${QJ44_K.map((k, i) => `<button class="rc-preset-btn" data-kb-k="${i}">×${k}</button>`).join('')}
              </div>
              <button class="btn btn-sm" id="kb-pwr-btn">B内电源：断</button>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:rgba(0,0,0,0.06);padding:8px;border-radius:7px;margin-bottom:8px;">
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:3px;">步进读数盘：<strong id="kb-step-val" style="font-family:var(--font-mono);color:#0f5c4e;">0.05 Ω</strong></div>
                <input type="range" class="lab-slider" id="kb-step-slider" min="0" max="0.10" step="0.01" value="0.05" />
              </div>
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:3px;">滑线细调盘：<strong id="kb-slide-val" style="font-family:var(--font-mono);color:#0f5c4e;">0.0050 Ω</strong></div>
                <input type="range" class="lab-slider" id="kb-slide-slider" min="0" max="0.0110" step="0.0001" value="0.0050" />
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <span style="font-family:var(--font-mono);font-size:12px;font-weight:800;" id="kb-rn-summary">R<sub>n</sub> = 0.0550 Ω → k·R<sub>n</sub> = 0.000550 Ω</span>
              <button class="btn btn-sm btn-primary" id="kb-bg-tap">⚡ 按下 B + G 检零</button>
            </div>
          </div>

          <!-- 右侧：四端测试夹具（铜棒 Cu / 快速熔断器）+ 螺旋测微器与米尺尺寸 -->
          <div class="hw-box dark" id="kb-sample-box">
            <div class="hw-box-head">
              <span class="hw-box-title">四端低阻样品架 &amp; 几何尺寸测定</span>
              <span class="hw-box-model">消除接线与接触电阻</span>
            </div>

            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
              <button class="btn btn-sm btn-primary" id="kb-samp-cu">1. 铜金属棒 (Cu 测电阻率)</button>
              <button class="btn btn-sm" id="kb-samp-fuse">2. 快速熔断器 (测电阻 ± u<sub>c</sub>)</button>
            </div>

            <!-- Visual 4-Terminal Diagram -->
            <div style="background:#141d26;border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:10px;margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <span style="font-size:11.5px;font-weight:700;color:var(--accent-cyan);">四端接法状态（C₁/C₂ 在外通电流，P₁/P₂ 在内引电位）</span>
                <button class="wire-chip fault-btn" id="kb-wire-toggle">✓ 四端接法正常</button>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#0d141b;border-radius:6px;font-family:var(--font-mono);font-size:11px;">
                <span style="color:#f87171;">C₁(外)</span>
                <span style="color:#60a5fa;">P₁(内)</span>
                <span id="kb-rod-bar" style="flex:1;height:10px;margin:0 8px;border-radius:5px;background:linear-gradient(90deg,#b86b35,#e89b5a,#b86b35);"></span>
                <span style="color:#60a5fa;">P₂(内)</span>
                <span style="color:#f87171;">C₂(外)</span>
              </div>
            </div>

            <div id="kb-geom-box" style="background:rgba(255,255,255,0.05);padding:9px 11px;border-radius:7px;font-size:12px;line-height:1.6;">
              <div><strong>米尺测有效长度 (P₁–P₂)</strong>：L = <strong style="color:var(--accent-cyan);">400.0 mm</strong></div>
              <div><strong>螺旋测微器 3 处测直径</strong>：d₁ = <strong>2.998 mm</strong>，d₂ = <strong>3.002 mm</strong>，d₃ = <strong>3.000 mm</strong></div>
              <div style="font-size:11px;color:#93a7be;margin-top:4px;">公式：R<sub>x</sub> = k·R<sub>n</sub>；ρ<sub>x</sub> = πd²R<sub>x</sub> / (4L)；u<sub>c</sub> = 0.2%·(R<sub>x</sub> + 0.1R<sub>n</sub>)/√3</div>
            </div>
          </div>
        </div>
      `;

      // Exact Slide 14 Data Table
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>一、铜棒电阻率测定表（课件 P14）</span>
            <button class="btn btn-sm" id="kb-fill-cu">抄录当前铜棒值</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>k</th><th>R<sub>n</sub>/Ω</th><th>R<sub>x</sub>/Ω</th><th>L/mm</th><th>d̄/mm</th><th>ρ<sub>x</sub>(10⁻⁸Ω·m)</th></tr></thead>
              <tbody>
                <tr>
                  <td><input class="suda-input" id="kb-cu-k" placeholder="0.01" /></td>
                  <td><input class="suda-input" id="kb-cu-rn" placeholder="0.0973" /></td>
                  <td><input class="suda-input" id="kb-cu-rx" placeholder="0.000973" /></td>
                  <td><input class="suda-input" id="kb-cu-l" placeholder="400.0" /></td>
                  <td><input class="suda-input" id="kb-cu-d" placeholder="3.000" /></td>
                  <td><input class="suda-input" id="kb-cu-rho" placeholder="1.72" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>二、QJ44 测快速熔断器电阻与不确定度 (0.2级)</span>
            <button class="btn btn-sm" id="kb-fill-fuse">抄录熔断器</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>倍率 k</th><th>读数盘 R<sub>n</sub>/Ω</th><th>R<sub>x</sub> = kR<sub>n</sub> / Ω</th><th>不确定度 u<sub>c</sub> / Ω</th></tr></thead>
              <tbody>
                <tr>
                  <td><input class="suda-input" id="kb-fu-k" placeholder="1" /></td>
                  <td><input class="suda-input" id="kb-fu-rn" placeholder="0.0468" /></td>
                  <td><input class="suda-input" id="kb-fu-rx" placeholder="0.0468" /></td>
                  <td><input class="suda-input" id="kb-fu-uc" placeholder="0.00006" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="kb-check-btn" style="flex:1;">核对双臂电桥数据</button>
          <button class="btn" id="kb-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="kb-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《双臂电桥测低电阻》原理与要点（课件 P5–P14）</h4>
        <ul>
          <li><strong>为何用双臂电桥</strong>：测 1 Ω 以下低电阻时，引线电阻和接触电阻与被测电阻同量级，必须采用 <strong>C₁/C₂ 电流端在外、P₁/P₂ 电位端在内</strong>的四端接法，并满足比例臂同步比 R₁/R₂ = R₃/R₄。</li>
          <li><strong>平衡公式</strong>：<strong>R<sub>x</sub> = k · R<sub>n</sub></strong>；选择倍率 k 应使读数盘 R<sub>n</sub> 尽可能读出较多有效数字。</li>
          <li><strong>铜棒电阻率</strong>：<strong>ρ<sub>x</sub> = πd²R<sub>x</sub> / (4L)</strong>；铜理论值约 1.72 × 10⁻⁸ Ω·m。</li>
          <li><strong>QJ44 (0.2 级) 不确定度</strong>：<strong>u<sub>c</sub> = 0.2% · (R<sub>x</sub> + 0.1R<sub>n</sub>) / √3</strong>。</li>
        </ul>
      `;

      galvMeter = new global.AnalogMeterCanvas(document.getElementById('kb-galv-canvas'), {
        minVal: -20, maxVal: 20, majorStep: 10, minorStep: 2, zeroCenter: true,
        title: 'QJ44 检流计', subtitle: '-20 ~ 0 ~ +20 格'
      });

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('kb-pwr-btn', () => { state.powerB = !state.powerB; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('kb-samp-cu', () => { state.sample = 'cu'; syncUI(); notifyChange(); });
      bind('kb-samp-fuse', () => { state.sample = 'fuse'; syncUI(); notifyChange(); });
      bind('kb-wire-toggle', () => {
        state.fourWireOk = !state.fourWireOk;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-kb-k]').forEach((b) => b.addEventListener('click', () => {
        state.kIdx = parseInt(b.getAttribute('data-kb-k'), 10);
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      const stSl = document.getElementById('kb-step-slider');
      if (stSl) stSl.addEventListener('input', () => { state.stepDial = parseFloat(stSl.value); syncUI(); notifyChange(); });
      const slSl = document.getElementById('kb-slide-slider');
      if (slSl) slSl.addEventListener('input', () => { state.slideDial = parseFloat(slSl.value); syncUI(); notifyChange(); });

      const tapBG = document.getElementById('kb-bg-tap');
      let tapTimer = null;
      if (tapBG) {
        const checkBal = () => {
          if (!state.powerB) { global.SudaLab.showToast('请先合上「B内电源」开关'); return; }
          clearTimeout(tapTimer);
          state.keyB = true; state.keyG = true;
          const d = computeDeflection();
          if (state.fourWireOk && Math.abs(d) < 0.8) {
            if (state.sample === 'cu') state.cuBalanced = true;
            else state.fuseBalanced = true;
          }
          global.SudaLab.playClick('key');
          syncUI(); notifyChange();
        };
        tapBG.addEventListener('pointerdown', checkBal);
        tapBG.addEventListener('pointerup', () => { state.keyB = false; state.keyG = false; syncUI(); });
        tapBG.addEventListener('pointerleave', () => { state.keyB = false; state.keyG = false; syncUI(); });
        tapBG.addEventListener('click', () => {
          checkBal();
          tapTimer = setTimeout(() => { state.keyB = false; state.keyG = false; syncUI(); }, 850);
        });
      }

      bind('kb-fill-cu', () => {
        const k = getK(), rn = getRn(), rx = k * rn;
        const sMm2 = Math.PI * 3.0 * 3.0 / 4;
        const rho = (rx * sMm2 * 1e-6) / 0.400; // Ω·m
        document.getElementById('kb-cu-k').value = String(k);
        document.getElementById('kb-cu-rn').value = rn.toFixed(4);
        document.getElementById('kb-cu-rx').value = rx.toFixed(6);
        document.getElementById('kb-cu-l').value = '400.0';
        document.getElementById('kb-cu-d').value = '3.000';
        document.getElementById('kb-cu-rho').value = (rho * 1e8).toFixed(2);
        global.SudaLab.showToast(`已抄录铜棒数据：Rx = ${rx.toFixed(6)} Ω，ρx = ${(rho * 1e8).toFixed(2)}×10⁻⁸ Ω·m`);
        notifyChange();
      });

      bind('kb-fill-fuse', () => {
        const k = getK(), rn = getRn(), rx = k * rn;
        const uc = 0.002 * (rx + 0.1 * rn) / Math.sqrt(3);
        document.getElementById('kb-fu-k').value = String(k);
        document.getElementById('kb-fu-rn').value = rn.toFixed(4);
        document.getElementById('kb-fu-rx').value = rx.toFixed(5);
        document.getElementById('kb-fu-uc').value = uc.toFixed(5);
        global.SudaLab.showToast(`已抄录快速熔断器数据：Rx = (${rx.toFixed(5)} ± ${uc.toFixed(5)}) Ω`);
        notifyChange();
      });

      bind('kb-check-btn', () => {
        const rho = parseFloat(document.getElementById('kb-cu-rho')?.value);
        const fuRx = parseFloat(document.getElementById('kb-fu-rx')?.value);
        const okCu = !isNaN(rho) && Math.abs(rho - 1.72) / 1.72 < 0.05;
        const okFu = !isNaN(fuRx) && Math.abs(fuRx - SAMPLES.fuse.trueRx) / SAMPLES.fuse.trueRx < 0.05;
        document.getElementById('kb-cu-rho')?.classList.toggle('valid', okCu);
        document.getElementById('kb-cu-rho')?.classList.toggle('invalid', !okCu);
        document.getElementById('kb-fu-rx')?.classList.toggle('valid', okFu);
        document.getElementById('kb-fu-rx')?.classList.toggle('invalid', !okFu);
        state.reportPassed = okCu && okFu;
        const fb = document.getElementById('kb-feedback');
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 铜棒电阻率（ρ≈1.72×10⁻⁸ Ω·m）与快速熔断器电阻（Rx≈0.0468 Ω）全部核对通过！</div>`
            : `<div class="fb-item warn">请分别选择铜棒（选 k=0.01 倍率）和快速熔断器（选 k=1 倍率）调至检流计指零后抄录核对！</div>`;
        }
        notifyChange();
      });

      bind('kb-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 双臂电桥测低电阻`,
          ``,
          `## 一、铜棒电阻率`,
          `- k = ${g('kb-cu-k')}，Rn = ${g('kb-cu-rn')} Ω，Rx = ${g('kb-cu-rx')} Ω`,
          `- L = ${g('kb-cu-l')} mm，d̄ = ${g('kb-cu-d')} mm，ρx = ${g('kb-cu-rho')} × 10⁻⁸ Ω·m`,
          ``,
          `## 二、快速熔断器电阻（QJ44 0.2级）`,
          `- k = ${g('kb-fu-k')}，Rn = ${g('kb-fu-rn')} Ω，Rx = (${g('kb-fu-rx')} ± ${g('kb-fu-uc')}) Ω`
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('kb-pwr-btn');
      if (pwr) { pwr.textContent = state.powerB ? 'B内电源：通' : 'B内电源：断'; pwr.classList.toggle('btn-primary', state.powerB); }
      document.getElementById('kb-samp-cu')?.classList.toggle('btn-primary', state.sample === 'cu');
      document.getElementById('kb-samp-fuse')?.classList.toggle('btn-primary', state.sample === 'fuse');
      const wt = document.getElementById('kb-wire-toggle');
      if (wt) {
        wt.textContent = state.fourWireOk ? '✓ 四端接法正常' : '⚠ 演示：普通两线接法（含接触电阻！）';
        wt.classList.toggle('active', !state.fourWireOk);
      }
      document.querySelectorAll('[data-kb-k]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-kb-k'), 10) === state.kIdx));
      document.getElementById('kb-step-val').textContent = `${state.stepDial.toFixed(2)} Ω`;
      document.getElementById('kb-slide-val').textContent = `${state.slideDial.toFixed(4)} Ω`;
      document.getElementById('kb-step-slider').value = String(state.stepDial);
      document.getElementById('kb-slide-slider').value = String(state.slideDial);
      const rn = getRn(), k = getK();
      document.getElementById('kb-rn-summary').innerHTML = `R<sub>n</sub> = ${rn.toFixed(4)} Ω → k·R<sub>n</sub> = ${(k * rn).toFixed(6)} Ω`;

      const bar = document.getElementById('kb-rod-bar');
      if (bar) {
        bar.style.background = state.sample === 'cu'
          ? 'linear-gradient(90deg,#b86b35,#e89b5a,#b86b35)'
          : 'linear-gradient(90deg,#d8dee4,#ffffff,#d8dee4)';
      }
      const geom = document.getElementById('kb-geom-box');
      if (geom) {
        geom.innerHTML = state.sample === 'cu'
          ? `<div><strong>米尺测有效长度 (P₁–P₂)</strong>：L = <strong style="color:var(--accent-cyan);">400.0 mm</strong></div>
             <div><strong>螺旋测微器 3 处测直径</strong>：d₁ = <strong>2.998 mm</strong>，d₂ = <strong>3.002 mm</strong>，d₃ = <strong>3.000 mm</strong></div>
             <div style="font-size:11px;color:#93a7be;margin-top:4px;">公式：R<sub>x</sub> = k·R<sub>n</sub>；ρ<sub>x</sub> = πd²R<sub>x</sub> / (4L)；推荐倍率 k = ×0.01</div>`
          : `<div><strong>当前样品：快速熔断器（金属熔丝）</strong>（标称约 0.04~0.05 Ω）</div>
             <div><strong>QJ44 等级</strong>：0.2 级直流双臂电桥，推荐倍率 <strong>k = ×1</strong> 或 <strong>×0.1</strong>（优先多有效数字）</div>
             <div style="font-size:11px;color:#93a7be;margin-top:4px;">不确定度公式：u<sub>c</sub> = 0.2%·(R<sub>x</sub> + 0.1R<sub>n</sub>) / √3</div>`;
      }

      if (galvMeter) galvMeter.setTarget(computeDeflection());
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《双臂电桥测低电阻》操作进度';
      const steps = [
        {
          id: 'kb-1', title: '连接铜金属棒四端并开启 B 内电源', slideRef: 'P13',
          desc: '确认选择「1. 铜金属棒」，保持四端接法（C1/C2外、P1/P2内），打开 QJ44 的「B内电源」。',
          targets: ['#kb-samp-cu', '#kb-pwr-btn'],
          checks: () => [{ text: '选定铜棒、四端接法正常且 B 内电源接通', met: state.sample === 'cu' && state.fourWireOk && state.powerB }]
        },
        {
          id: 'kb-2', title: '选合适倍率 k=0.01，调 Rn 测铜棒低电阻', slideRef: 'P13-14',
          desc: '为使读数盘有效数字尽量多，倍率选 ×0.01，调节步进盘与滑线盘（约 0.09 + 0.0073 Ω），按「B + G 检零」使检流计准确指零！',
          targets: ['[data-kb-k="0"]', '#kb-step-slider', '#kb-slide-slider', '#kb-bg-tap'],
          checks: () => [{ text: '铜棒双臂电桥调至检流计指零（Rx ≈ 0.000973 Ω）', met: state.cuBalanced }]
        },
        {
          id: 'kb-3', title: '换接快速熔断器并用 QJ44 测其阻值', slideRef: 'P13',
          desc: '切换至「2. 快速熔断器」，将倍率切为 ×1（或 ×0.1），调节步进盘与滑线盘至检流计指零，测得 Rx ≈ 0.0468 Ω！',
          targets: ['#kb-samp-fuse', '[data-kb-k="2"]', '#kb-bg-tap'],
          checks: () => [{ text: '快速熔断器调至检流计指零', met: state.fuseBalanced }]
        },
        {
          id: 'kb-4', title: '计算铜棒电阻率 ρx 与 QJ44 不确定度 uc', slideRef: 'P14',
          desc: '切至右侧报告表，抄录铜棒与快速熔断器读数，计算 ρx 与 0.2 级不确定度 uc 并核对！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '铜棒电阻率与熔断器阻值核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '双臂电桥测低电阻', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `双臂电桥演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#kb-qj44-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          state.sample = 'cu'; state.fourWireOk = true;
          if (!state.powerB) await demo._clickEl('#kb-pwr-btn', runId, null, 600);
        } else if (idx === 1) {
          state.sample = 'cu'; state.fourWireOk = true; state.powerB = true;
          state.kIdx = 0; state.stepDial = 0.09; state.slideDial = 0.0073;
          syncUI();
          demo._setNarration('铜棒选倍率 ×0.01，步进盘 0.09Ω + 滑线盘 0.0073Ω → 点按 B+G 检流计精准指零（Rx=0.000973Ω）！', 0.9);
          await demo._clickEl('#kb-bg-tap', runId, null, 950);
        } else if (idx === 2) {
          state.sample = 'fuse'; state.fourWireOk = true; state.powerB = true;
          state.kIdx = 2; state.stepDial = 0.04; state.slideDial = 0.0068;
          syncUI();
          demo._setNarration('快速熔断器选倍率 ×1，步进盘 0.04Ω + 滑线盘 0.0068Ω → 按 B+G 检流计精准指零（Rx=0.0468Ω）！', 0.9);
          await demo._clickEl('#kb-bg-tap', runId, null, 950);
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
        state.powerB = false; state.sample = 'cu'; state.fourWireOk = true; state.kIdx = 0;
        state.stepDial = 0.05; state.slideDial = 0.0050; state.cuBalanced = false; state.fuseBalanced = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.powerB ? 'ok' : '', text: state.powerB ? 'QJ44 电源：通' : 'QJ44 电源：断' },
          p2: { cls: state.fourWireOk ? 'ok' : 'danger', text: state.fourWireOk ? `样品：${SAMPLES[state.sample].name} (四端法)` : '警告：非四端接法！' },
          p3: { cls: 'ok', text: `倍率 ×${getK()} · Rn=${getRn().toFixed(4)}Ω` }
        };
      },
      getCaution() {
        if (!state.fourWireOk) {
          return { text: '⚠ 当前模拟普通两线接法，引入约 0.015Ω 接触电阻导致低阻测量严重偏大！请切回严格四端接法。' };
        }
        return null;
      }
    };
  });
})(window);
