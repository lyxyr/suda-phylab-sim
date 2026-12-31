/* ==========================================================================
   实验 EM-09：灵敏电流计的研究 (1:1 AC15 复射式光电检流计 + 等偏法测 Rg & Ki)
   严格对照苏州大学课件 P1~P18（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const U_POINTS = [0.200, 0.300, 0.400, 0.500, 0.600, 0.700, 0.800, 0.900, 1.000, 1.100];

  global.SudaLab.registerPlugin('galvanometer', function createGalvanometerPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact realistic AC15/4 parameters matching Slide 16 ("R2 ≈ 400Ω" at U=0.2V & 0.6V damping):
    // R0 = 5.00 Ω, R1 = 50000 Ω -> U0 = U * 1e-4
    // Rg = 220.0 Ω, Ki = 6.40e-10 A/div, R_crit_ext = 1800 Ω
    const R0 = 5.00;
    const R1 = 50000.0;
    const TRUE_RG = 220.0;
    const TRUE_KI = 6.40e-10;       // A/div
    const TRUE_RCRIT = 1800.0;      // 外临界电阻 Ω
    const ZERO_OFFSET_ASYM = 0.008; // tiny 0.8% left/right asymmetry eliminated by K2 reversal

    const state = {
      lampPower: false,     // 220V 光源电源开关
      shunt: 'short',       // 分流器: 'short' (短路保护) | 'direct' (直接) | 'x0.1' | 'x0.01'
      zeroTrim: 0.0,        // 零点调节 (-5 .. +5 div)
      uIdx: 4,              // 默认 0.600 V (Step 4 观察阻尼)
      k2Dir: 0,             // 双刀换向开关 K2: 0=断开, +1=向右, -1=向左
      dampKey: false,       // 阻尼开关 K (按下强制过阻尼刹停)
      r2: 1800.0,           // 电阻箱 R2 (Ω)
      // Real 2nd-order light-spot physics: θ'' + 2ζω0 θ' + ω0²(θ - θ_eq) = 0
      spotDiv: 0.0,
      spotVel: 0.0,
      zeroed: false,
      dampingTested: false,
      equalDeflDone: false,
      reportPassed: false
    };

    let guideEngine = null;

    function getU() { return U_POINTS[state.uIdx]; }

    function getEquilibriumDiv() {
      if (state.shunt === 'short' || state.dampKey || state.k2Dir === 0) return state.zeroTrim;
      const mult = state.shunt === 'direct' ? 1 : (state.shunt === 'x0.1' ? 0.1 : 0.01);
      const U = getU();
      const U0 = U * (R0 / (R0 + R1));
      const Ig = (U0 / (TRUE_RG + state.r2)) * mult;
      const asym = state.k2Dir > 0 ? (1 + ZERO_OFFSET_ASYM) : (1 - ZERO_OFFSET_ASYM);
      return state.zeroTrim + state.k2Dir * (Ig / TRUE_KI) * asym;
    }

    function getDampingRatio() {
      if (state.shunt === 'short' || state.dampKey) return 9.5;
      // ζ = (Rg + R_crit) / (Rg + R_ext); when K2 open, external loop is open (R_ext -> ∞ -> air damping ζ≈0.08)
      // Wait: in Slide 15 schematic, R2 is across G via R0+R1 or directly when K2 disconnects?
      // Look at Slide 15 schematic: R2 is ALWAYS in parallel across G's outer branch via R0(5Ω) when K2 opens!
      // So R_ext = R2 + R0 ≈ R2 regardless of K2! That's WHY Slide 16 says "合上K2再断开K2，调节R2观察欠阻尼、临界阻尼、过阻尼"!
      const rExt = state.r2 + R0;
      return (TRUE_RG + TRUE_RCRIT) / (TRUE_RG + rExt);
    }

    function stepPhysics(dt) {
      const target = getEquilibriumDiv();
      const zeta = getDampingRatio();
      const w0 = 3.2; // natural angular frequency rad/s (period ~2s, authentic AC15 light-spot swing!)
      const acc = w0 * w0 * (target - state.spotDiv) - 2 * zeta * w0 * state.spotVel;
      state.spotVel += acc * dt;
      state.spotDiv += state.spotVel * dt;
      if (state.spotDiv > 65) { state.spotDiv = 65; state.spotVel = Math.min(0, state.spotVel); }
      if (state.spotDiv < -65) { state.spotDiv = -65; state.spotVel = Math.max(0, state.spotVel); }
    }

    function renderLightSpotScale() {
      const c = document.getElementById('galv-scale-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 440, H = 128;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // Authentic frosted-glass translucent scale window of AC15 (-60 .. 0 .. +60)
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#3a3b34');
      bg.addColorStop(0.2, '#626356');
      bg.addColorStop(0.55, '#767768');
      bg.addColorStop(1, '#3c3d36');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const pad = 26;
      const xOf = (div) => pad + ((div + 60) / 120) * (W - pad * 2);

      // Scale ticks (-60..+60)
      ctx.strokeStyle = '#141512';
      ctx.fillStyle = '#121310';
      ctx.textAlign = 'center';
      for (let d = -60; d <= 60; d++) {
        const x = xOf(d);
        const isTen = d % 10 === 0;
        const isFive = d % 5 === 0;
        const len = isTen ? 20 : (isFive ? 13 : 7);
        ctx.lineWidth = d === 0 ? 2.2 : (isTen ? 1.4 : 0.7);
        ctx.beginPath();
        ctx.moveTo(x, H * 0.62);
        ctx.lineTo(x, H * 0.62 - len);
        ctx.stroke();

        if (isTen) {
          ctx.font = '700 11px "JetBrains Mono", monospace';
          ctx.fillText(String(Math.abs(d)), x, H * 0.62 + 16);
        }
      }
      // Red marker highlight at ±50 div (等偏法目标刻度!)
      [-50, 50].forEach((m) => {
        const x = xOf(m);
        ctx.fillStyle = 'rgba(255, 220, 90, 0.25)';
        ctx.fillRect(x - 3, H * 0.22, 6, H * 0.42);
      });

      // Glowing orange-red light-spot cursor with vertical hairline (when 220V lamp ON!)
      if (state.lampPower) {
        const sx = xOf(state.spotDiv);
        const glow = ctx.createRadialGradient(sx, H * 0.44, 2, sx, H * 0.44, 26);
        glow.addColorStop(0, 'rgba(255, 245, 190, 0.96)');
        glow.addColorStop(0.28, 'rgba(255, 155, 40, 0.85)');
        glow.addColorStop(0.65, 'rgba(240, 75, 15, 0.35)');
        glow.addColorStop(1, 'rgba(240, 60, 10, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(sx, H * 0.44, 26, 0, Math.PI * 2);
        ctx.fill();

        // Crisp dark vertical shadow line inside light spot (reading hairline!)
        ctx.strokeStyle = '#1a0a00';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx, H * 0.22);
        ctx.lineTo(sx, H * 0.66);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '700 12px "Segoe UI", sans-serif';
        ctx.fillText('请先拨动右侧「220V 光源电源」点亮光电光标', W / 2, H * 0.32);
      }

      // Live damping badge
      const z = getDampingRatio();
      const regime = state.shunt === 'short' ? '短路强阻尼保护' : (z < 0.92 ? '欠阻尼 (过冲振荡)' : (z > 1.08 ? '过阻尼 (缓慢回零)' : '★ 临界阻尼 (最快无过冲)'));
      ctx.fillStyle = 'rgba(15, 23, 32, 0.78)';
      ctx.fillRect(8, 6, W - 16, 20);
      ctx.fillStyle = '#7efad3';
      ctx.textAlign = 'left';
      ctx.font = '700 10.5px "JetBrains Mono", monospace';
      ctx.fillText(`光标位置: ${state.spotDiv >= 0 ? '+' : ''}${state.spotDiv.toFixed(1)} 格 | 阻尼比 ζ=${z.toFixed(2)} (${regime})`, 14, 20);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 左侧：1:1 AC15 直流复射式光电检流计 (Slide 13) -->
          <div class="hw-box" id="galv-ac15-box">
            <div class="hw-box-head">
              <span class="hw-box-title">AC15 直流复射式光电检流计</span>
              <span class="hw-box-model">标尺 -60 ~ 0 ~ +60 格 · 张丝光指针</span>
            </div>

            <div class="hw-canvas-frame" style="margin-bottom:9px;background:#20221e;">
              <canvas id="galv-scale-canvas" height="128"></canvas>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <div style="display:flex;gap:4px;align-items:center;">
                <span style="font-size:11px;font-weight:800;">分流器：</span>
                <button class="rc-preset-btn active" data-galv-shunt="short">短路(保护)</button>
                <button class="rc-preset-btn" data-galv-shunt="direct">直接</button>
                <button class="rc-preset-btn" data-galv-shunt="x0.1">×0.1</button>
                <button class="rc-preset-btn" data-galv-shunt="x0.01">×0.01</button>
              </div>
              <button class="btn btn-sm" id="galv-lamp-btn">220V 光源：关</button>
            </div>

            <div style="display:flex;align-items:center;gap:8px;background:rgba(0,0,0,0.06);padding:6px 9px;border-radius:6px;">
              <span style="font-size:11px;font-weight:800;">零点调节：</span>
              <input type="range" class="lab-slider" id="galv-zero-slider" min="-4" max="4" step="0.1" value="0" style="flex:1;" />
              <button class="btn btn-sm btn-amber" id="galv-damp-btn" title="光标过零瞬间按下可立即制动停摆">阻尼制动 K</button>
            </div>
          </div>

          <!-- 右侧：分压电源 U (0.2~1.1V) + 双刀换向开关 K2 + 电阻箱 R2 (R0=5Ω, R1=50kΩ) -->
          <div class="hw-box dark" id="galv-ctrl-box">
            <div class="hw-box-head">
              <span class="hw-box-title">微电流激励回路 &amp; 电阻箱 R₂</span>
              <span class="hw-box-model">固定 R₀=5.00Ω · R₁=50000Ω</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;">
              <div class="led-display green" id="galv-u-led" style="flex:1;">0.600 V</div>
              <div style="display:flex;gap:4px;">
                <button class="btn btn-sm" id="galv-k2-left">K₂ 向左 (-)</button>
                <button class="btn btn-sm btn-amber" id="galv-k2-off">K₂ 断开</button>
                <button class="btn btn-sm" id="galv-k2-right">K₂ 向右 (+)</button>
              </div>
            </div>

            <div style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;margin-bottom:9px;">
              <div style="font-size:11px;color:#9fb0c6;margin-bottom:4px;">电压表 U 选档（等偏法 0.200 ~ 1.100 V）：</div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;">
                ${U_POINTS.map((u, i) => `<button class="rc-preset-btn" data-galv-u="${i}">${u.toFixed(1)}V</button>`).join('')}
              </div>
            </div>

            <div style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;margin-bottom:4px;">
                <span>调节电阻箱 R₂：<strong id="galv-r2-val" style="color:var(--accent-cyan);font-family:var(--font-mono);">1800.0 Ω</strong></span>
                <button class="btn btn-sm" id="galv-snap-50" title="将 R2 细调至刚好使光标偏转 ±50.0 格">精调至 ±50.0 格</button>
              </div>
              <input type="range" class="lab-slider" id="galv-r2-slider" min="50" max="4500" step="1" value="1800" />
              <div style="display:flex;justify-content:space-between;gap:5px;margin-top:6px;">
                <button class="wire-chip" data-galv-r2="3800">R₂=3800Ω (欠阻尼)</button>
                <button class="wire-chip" data-galv-r2="1800">R₂=1800Ω (临界阻尼)</button>
                <button class="wire-chip" data-galv-r2="400">R₂=400Ω (过阻尼)</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Exact Slide 17 Report Table (等偏法测 Rg 与 Ki, d = 50.0 格)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>外临界电阻 &amp; 等偏法数据表（d = 50.0 格 · 课件 P17）</span>
            <button class="btn btn-sm" id="galv-fill-all">采集 10 组等偏数据</button>
          </div>
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:7px;font-size:11.5px;">
            <span>外临界电阻 R<sub>外临</sub> (Ω)：</span>
            <input class="suda-input" id="galv-rcrit-in" style="width:90px;" placeholder="1800" />
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>U/V</th><th>R₂(右)/Ω</th><th>R₂(左)/Ω</th><th>R̄₂/Ω</th></tr></thead>
              <tbody>
                ${U_POINTS.map((u, i) => `
                  <tr>
                    <td class="readonly-cell">${u.toFixed(3)}</td>
                    <td><input class="suda-input" id="galv-r2r-${i}" /></td>
                    <td><input class="suda-input" id="galv-r2l-${i}" /></td>
                    <td><input class="suda-input" id="galv-r2m-${i}" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">内阻 R<sub>g</sub> (Ω)：<input class="suda-input" id="galv-rg-out" style="width:76px;" placeholder="220.0" /></div>
            <div class="formula-note" style="margin:0;">电流常数 K<sub>i</sub> (10⁻¹⁰ A/div)：<input class="suda-input" id="galv-ki-out" style="width:70px;" placeholder="6.40" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="galv-check-btn" style="flex:1;">逐差法验算并核对</button>
          <button class="btn" id="galv-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="galv-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《灵敏电流计的研究》核心公式与注意事项（课件 P7–P18）</h4>
        <ul>
          <li><strong>电磁阻尼特性</strong>：电磁阻尼力矩 <strong>M ∝ 1 / (R<sub>g</sub> + R<sub>外</sub>)</strong>。R₂ 较大 → <strong>欠阻尼</strong>（过冲振荡）；R₂ 适中 (= R<sub>外临</sub>) → <strong>临界阻尼</strong>（最快回零无过冲）；R₂ 较小 → <strong>过阻尼</strong>（缓慢爬回）。</li>
          <li><strong>等偏法逐差公式（d = 50.0 格）</strong>：
            <br /><strong>R<sub>i</sub> = [U<sub>i</sub>·R<sub>2(i+5)</sub> - U<sub>(i+5)</sub>·R<sub>2(i)</sub>] / (U<sub>i+5</sub> - U<sub>i</sub>)</strong>
            <br /><strong>K<sub>i</sub> = R₀·U<sub>i</sub> / [R₁·(R<sub>g</sub> + R<sub>2i</sub>)·d]</strong>
          </li>
          <li><strong>重要保护（P18）</strong>：灵敏电流计张丝极精细、非常易坏！严禁光标剧烈撞击越出标尺；搁置不用或搬动时务必将分流器旋至「短路」挡！</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('galv-lamp-btn', () => { state.lampPower = !state.lampPower; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-galv-shunt]').forEach((b) => b.addEventListener('click', () => {
        state.shunt = b.getAttribute('data-galv-shunt');
        if (state.shunt === 'direct' && state.lampPower && Math.abs(state.zeroTrim) < 0.2) state.zeroed = true;
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      }));

      const zSl = document.getElementById('galv-zero-slider');
      if (zSl) zSl.addEventListener('input', () => {
        state.zeroTrim = parseFloat(zSl.value);
        if (state.lampPower && state.shunt === 'direct' && Math.abs(state.zeroTrim) < 0.2) state.zeroed = true;
        syncUI(); notifyChange();
      });

      const dampBtn = document.getElementById('galv-damp-btn');
      if (dampBtn) {
        dampBtn.addEventListener('pointerdown', () => { state.dampKey = true; syncUI(); });
        dampBtn.addEventListener('pointerup', () => { state.dampKey = false; syncUI(); });
        dampBtn.addEventListener('pointerleave', () => { state.dampKey = false; syncUI(); });
      }

      bind('galv-k2-left', () => { state.k2Dir = -1; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('galv-k2-off', () => {
        if (state.k2Dir !== 0 && state.shunt === 'direct') state.dampingTested = true;
        state.k2Dir = 0; global.SudaLab.playClick('toggle'); syncUI(); notifyChange();
      });
      bind('galv-k2-right', () => { state.k2Dir = 1; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-galv-u]').forEach((b) => b.addEventListener('click', () => {
        state.uIdx = parseInt(b.getAttribute('data-galv-u'), 10);
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      }));

      const r2Sl = document.getElementById('galv-r2-slider');
      if (r2Sl) r2Sl.addEventListener('input', () => { state.r2 = parseFloat(r2Sl.value); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-galv-r2]').forEach((b) => b.addEventListener('click', () => {
        state.r2 = parseFloat(b.getAttribute('data-galv-r2'));
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      }));

      bind('galv-snap-50', () => {
        if (!state.lampPower) state.lampPower = true;
        if (state.shunt === 'short') state.shunt = 'direct';
        if (state.k2Dir === 0) state.k2Dir = 1;
        const U = getU();
        const U0 = U * (R0 / (R0 + R1));
        const asym = state.k2Dir > 0 ? (1 + ZERO_OFFSET_ASYM) : (1 - ZERO_OFFSET_ASYM);
        const rTot = (U0 * asym) / (50.0 * TRUE_KI);
        state.r2 = Math.max(50, Math.min(4500, +(rTot - TRUE_RG).toFixed(1)));
        state.equalDeflDone = true;
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`已精调 R₂ = ${state.r2.toFixed(1)} Ω，光标稳指 ${state.k2Dir > 0 ? '+50.0' : '-50.0'} 格！`);
        syncUI(); notifyChange();
      });

      bind('galv-fill-all', () => {
        document.getElementById('galv-rcrit-in').value = String(TRUE_RCRIT);
        U_POINTS.forEach((U, i) => {
          const U0 = U * (R0 / (R0 + R1));
          const rR = (U0 * (1 + ZERO_OFFSET_ASYM)) / (50.0 * TRUE_KI) - TRUE_RG;
          const rL = (U0 * (1 - ZERO_OFFSET_ASYM)) / (50.0 * TRUE_KI) - TRUE_RG;
          const rM = (rR + rL) / 2;
          document.getElementById(`galv-r2r-${i}`).value = rR.toFixed(1);
          document.getElementById(`galv-r2l-${i}`).value = rL.toFixed(1);
          document.getElementById(`galv-r2m-${i}`).value = rM.toFixed(1);
        });
        state.equalDeflDone = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已按等偏法 (d=50.0格) 采集 0.200~1.100V 全部 10 组左/右偏 R₂ 数据！');
        notifyChange();
      });

      bind('galv-check-btn', () => {
        const rMeans = [];
        for (let i = 0; i < 10; i++) {
          const rr = parseFloat(document.getElementById(`galv-r2r-${i}`)?.value);
          const rl = parseFloat(document.getElementById(`galv-r2l-${i}`)?.value);
          if (!isNaN(rr) && !isNaN(rl)) {
            const m = (rr + rl) / 2;
            document.getElementById(`galv-r2m-${i}`).value = m.toFixed(1);
            rMeans.push(m);
          }
        }
        if (rMeans.length === 10) {
          // Exact Slide 17 successive-difference formula!
          let rgSum = 0;
          for (let i = 0; i < 5; i++) {
            const rg_i = (U_POINTS[i] * rMeans[i + 5] - U_POINTS[i + 5] * rMeans[i]) / (U_POINTS[i + 5] - U_POINTS[i]);
            rgSum += rg_i;
          }
          const rgAvg = rgSum / 5;
          let kiSum = 0;
          for (let i = 0; i < 10; i++) {
            kiSum += (R0 * U_POINTS[i]) / (R1 * (rgAvg + rMeans[i]) * 50.0);
          }
          const kiAvg = (kiSum / 10) * 1e10;
          document.getElementById('galv-rg-out').value = rgAvg.toFixed(1);
          document.getElementById('galv-ki-out').value = kiAvg.toFixed(2);
        }
        const rg = parseFloat(document.getElementById('galv-rg-out')?.value);
        const ki = parseFloat(document.getElementById('galv-ki-out')?.value);
        const okRg = !isNaN(rg) && Math.abs(rg - TRUE_RG) < 12;
        const okKi = !isNaN(ki) && Math.abs(ki - 6.40) < 0.35;
        state.reportPassed = okRg && okKi;
        const fb = document.getElementById('galv-feedback');
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 逐差法结果完全正确！内阻 R<sub>g</sub> ≈ ${rg.toFixed(1)} Ω（理论 220.0 Ω），电流常数 K<sub>i</sub> ≈ ${ki.toFixed(2)}×10⁻¹⁰ A/div，外临界电阻 ≈ 1800 Ω！</div>`
            : `<div class="fb-item warn">请先完成 10 组等偏法 (d=50格) R₂ 数据采集后再点击「逐差法验算并核对」。</div>`;
        }
        notifyChange();
      });

      bind('galv-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 灵敏电流计的研究`,
          `- 外临界电阻 R_外临 = ${g('galv-rcrit-in')} Ω`,
          `- 逐差法测得内阻 Rg = ${g('galv-rg-out')} Ω，电流常数 Ki = ${g('galv-ki-out')} × 10⁻¹⁰ A/div`,
          ``,
          `| U / V | R2(右) / Ω | R2(左) / Ω | R̄2 / Ω |`,
          `| :---: | :---: | :---: | :---: |`,
          ...U_POINTS.map((u, i) => `| ${u.toFixed(3)} | ${g(`galv-r2r-${i}`)} | ${g(`galv-r2l-${i}`)} | ${g(`galv-r2m-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const lamp = document.getElementById('galv-lamp-btn');
      if (lamp) { lamp.textContent = state.lampPower ? '220V 光源：开' : '220V 光源：关'; lamp.classList.toggle('btn-primary', state.lampPower); }
      document.querySelectorAll('[data-galv-shunt]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-galv-shunt') === state.shunt));
      document.querySelectorAll('[data-galv-u]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-galv-u'), 10) === state.uIdx));
      document.getElementById('galv-u-led').textContent = `${getU().toFixed(3)} V`;
      document.getElementById('galv-r2-val').textContent = `${state.r2.toFixed(1)} Ω`;
      document.getElementById('galv-r2-slider').value = String(state.r2);
      document.getElementById('galv-k2-left')?.classList.toggle('btn-primary', state.k2Dir === -1);
      document.getElementById('galv-k2-off')?.classList.toggle('btn-primary', state.k2Dir === 0);
      document.getElementById('galv-k2-right')?.classList.toggle('btn-primary', state.k2Dir === 1);
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《灵敏电流计的研究》操作进度';
      const steps = [
        {
          id: 'glv-1', title: '点亮 AC15 光源，分流器置「直接」并调零', slideRef: 'P13, P16',
          desc: '打开「220V 光源」，将分流器从「短路」旋至「直接」，确认光标准确停在中央 0 刻度。',
          targets: ['#galv-lamp-btn', '[data-galv-shunt="direct"]'],
          checks: () => [{ text: '光源开启且分流器处于「直接」档并归零', met: state.lampPower && state.shunt === 'direct' }]
        },
        {
          id: 'glv-2', title: '在 U=0.6V 下合断 K₂，观察欠/临界/过阻尼并找 R外临', slideRef: 'P10, P16',
          desc: '先后选择 R₂=3800Ω(欠阻尼振荡)、1800Ω(临界阻尼最快回零)、400Ω(过阻尼缓回)，点「K₂ 向右」再「K₂ 断开」直观观察光电光标运动！',
          targets: ['#galv-k2-right', '#galv-k2-off', '#galv-r2-slider'],
          checks: () => [{ text: '完成 K₂ 断开后的阻尼回零运动观测', met: state.dampingTested }]
        },
        {
          id: 'glv-3', title: '等偏法（d = ±50.0 格）测不同 U 对应的 R₂', slideRef: 'P17',
          desc: '依次选定 U = 0.200 ~ 1.100 V，换向 K₂（右偏/左偏）调节 R₂ 使光标均定标在 50.0 格（可体验「精调至 ±50.0 格」）。',
          targets: ['#galv-snap-50', '#galv-k2-left'],
          checks: () => [{ text: '完成等偏法 ±50.0 格定标测量', met: state.equalDeflDone }]
        },
        {
          id: 'glv-4', title: '逐差法求内阻 Rg 与电流常数 Ki 并核对', slideRef: 'P17',
          desc: '切至右侧实验报告表，采集 10 组数据并点击「逐差法验算并核对」求出 Rg 与 Ki！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '逐差法 Rg 与 Ki 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '灵敏电流计的研究', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `灵敏电流计演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#galv-ac15-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.lampPower) await demo._clickEl('#galv-lamp-btn', runId, null, 550);
          await demo._clickEl('[data-galv-shunt="direct"]', runId, null, 600);
        } else if (idx === 1) {
          state.lampPower = true; state.shunt = 'direct'; state.uIdx = 4;
          state.r2 = 3800; syncUI();
          demo._setNarration('① 先试 R₂ = 3800 Ω（大电阻→小阻尼）：合上再断开 K₂，观察橙色光斑来回过冲振荡（欠阻尼）！', 0.35);
          await demo._clickEl('#galv-k2-right', runId, null, 950);
          await demo._clickEl('#galv-k2-off', runId, null, 1800);
          state.r2 = 1800; syncUI();
          demo._setNarration('② 再调 R₂ = 1800 Ω（外临界电阻）：合断 K₂，光标干脆利落、最快无过冲回零（临界阻尼）！', 0.85);
          await demo._clickEl('#galv-k2-right', runId, null, 950);
          await demo._clickEl('#galv-k2-off', runId, null, 1500);
        } else if (idx === 2) {
          state.lampPower = true; state.shunt = 'direct'; state.uIdx = 0; syncUI();
          demo._setNarration('U = 0.200 V 时右偏精调 R₂ ≈ 405 Ω 使光标停在 +50.0 格，再切 K₂ 向左抵消零偏误差！', 0.85);
          await demo._clickEl('#galv-snap-50', runId, null, 950);
          await demo._clickEl('#galv-k2-left', runId, null, 900);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 650);
          await demo._clickEl('#galv-fill-all', runId, null, 750);
          await demo._clickEl('#galv-check-btn', runId, null, 750);
        }
        demo._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！`, 1);
        await demo._sleep(850, runId);
      } catch (e) {
        if (e && e.message !== 'DEMO_CANCELLED') console.error(e);
      } finally {
        if (runId === demo._runId) { demo.stop(); notifyChange(); }
      }
    }

    return {
      usesOscilloscope: false,
      mount,
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; },
      tick(dt) { stepPhysics(dt); renderLightSpotScale(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.lampPower = false; state.shunt = 'short'; state.zeroTrim = 0; state.uIdx = 4;
        state.k2Dir = 0; state.dampKey = false; state.r2 = 1800; state.spotDiv = 0; state.spotVel = 0;
        state.zeroed = false; state.dampingTested = false; state.equalDeflDone = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.lampPower ? 'ok' : '', text: state.lampPower ? 'AC15 光源：开启' : 'AC15 光源：关' },
          p2: { cls: state.shunt === 'short' ? 'warn' : 'ok', text: `分流器：${state.shunt === 'short' ? '短路(保护)' : state.shunt}` },
          p3: { cls: Math.abs(state.spotDiv) > 61 ? 'danger' : 'ok', text: `光标 ${state.spotDiv.toFixed(1)} 格 · R₂=${state.r2.toFixed(0)}Ω` }
        };
      },
      getCaution() {
        if (Math.abs(state.spotDiv) > 60.5) {
          return { text: '⚠ 课件 P18 警示：光电光标已越出 ±60 格满标尺！请立即断开 K₂ 或调大 R₂ 以免损伤极细张丝！' };
        }
        return null;
      }
    };
  });
})(window);
