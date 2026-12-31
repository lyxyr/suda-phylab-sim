/* ==========================================================================
   实验 MC-04：扭摆法测定物体的转动惯量 (TH-I 转动惯量测试仪 + 扭摆仪 + 平行轴定理)
   严格对照苏州大学课件 P1~P36（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  global.SudaLab.registerPlugin('torsion-pendulum', function createTorsionPendulumPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact SUDA Slide 31 & 33 TH-I green LED readings:
    // Empty disc: 10T0 = 6.500 s -> T0 = 0.6500 s
    // Disc + Plastic Cylinder: 10T1 = 11.17 s -> T1 = 1.1170 s (m1=0.7200kg, D1=0.1000m -> I1=9.000e-4 kg·m²)
    // -> k = 4π² I1 / (T1² - T0²) = 0.043056 kg·m²/s², I0 = 4.608e-4 kg·m²
    // Disc + Stainless Steel Hollow Cylinder: 10T2 = 14.01 s -> T2 = 1.4010 s (m2=0.7136kg, Dout=0.1000m, Din=0.0940m -> I'=1.680e-3 kg·m²)
    const TRUE_K = 0.043056;      // 弹簧扭转劲度系数 (kg·m²/s² = N·m/rad)
    const TRUE_I0 = 4.608e-4;     // 空载物盘转动惯量 (kg·m²)

    const SPECIMENS = {
      disc: {
        name: '空载物盘', tag: 'P1/C1', onDisc: true,
        I: 0, desc: '仅装金属载物底盘（测 T₀ 与 I₀）'
      },
      cylinder: {
        name: '塑料圆柱体', tag: 'P2/C2', onDisc: true,
        m: 0.7200, D: 0.1000,
        I: 0.5 * 0.7200 * (0.0500 ** 2), // 9.000e-4 kg·m²
        desc: '标准白尼龙圆柱 m=0.7200kg, D=0.1000m（标定 k）'
      },
      hollow: {
        name: '不锈钢圆筒', tag: 'P3/C3', onDisc: true,
        m: 0.7136, Dout: 0.1000, Din: 0.0940,
        I: 0.5 * 0.7136 * (0.0500 ** 2 + 0.0470 ** 2), // 1.680e-3 kg·m²
        desc: '待测空心圆筒 m=0.7136kg, D外=0.1000m, D内=0.0940m'
      },
      sphere: {
        name: '实心金属球', tag: 'P4/C4', onDisc: false,
        m: 0.8500, D: 0.1000,
        I: 0.4 * 0.8500 * (0.0500 ** 2), // 8.500e-4 kg·m² (直接装于扭摆支座)
        desc: '拓展样品：实心球 m=0.8500kg, D=0.1000m, I=2/5 mR²'
      },
      rod: {
        name: '细杆 + 双滑块 (平行轴)', tag: 'P5/C5', onDisc: false,
        Irod: 5.200e-4, mSlider: 0.2400, IcSlider: 1.80e-5,
        desc: '验证平行轴定理 I(d) = I杆 + 2(Ic + m·d²)'
      }
    };

    const state = {
      leveled: false,         // 底座水平仪气泡是否居中 (Slide 29)
      specimen: 'disc',       // 'disc' | 'cylinder' | 'hollow' | 'sphere' | 'rod'
      sliderDCm: 10.0,        // 平行轴双滑块距转轴距离 d (5.0 ~ 20.0 cm)
      displayMode: 'C',       // TH-I 显示模式: 'P' (10周期总时间) | 'C' (单周期平均)
      oscillating: false,
      theta: 0,               // rad
      omega: 0,               // rad/s
      measuring: false,
      cyclesDone: 0,
      elapsedS: 0,
      speedMult: 2,           // 2× 或 5×
      gateFlash: 0,
      measuredT: { disc: 0, cylinder: 0, hollow: 0, sphere: 0, rod: 0 },
      parallelPts: [],        // [{ dCm, T, Iexp, Itheo }]
      reportPassed: false
    };

    let guideEngine = null;

    function getTotalI(specKey, dCm) {
      const sp = SPECIMENS[specKey || state.specimen];
      if (!sp) return TRUE_I0;
      if (specKey === 'rod' || (!specKey && state.specimen === 'rod')) {
        const dM = ((dCm != null ? dCm : state.sliderDCm) / 100);
        return sp.Irod + 2 * (sp.IcSlider + sp.mSlider * dM * dM);
      }
      return sp.onDisc ? (TRUE_I0 + sp.I) : sp.I;
    }

    function getTruePeriod(specKey, dCm) {
      const I = getTotalI(specKey, dCm);
      return 2 * Math.PI * Math.sqrt(I / TRUE_K);
    }

    function stepPhysics(dt) {
      if (state.gateFlash > 0) state.gateFlash = Math.max(0, state.gateFlash - dt * 4);
      if (!state.oscillating) return;

      const I = getTotalI();
      const w0 = Math.sqrt(TRUE_K / I);
      const effDt = Math.min(0.05, dt) * state.speedMult;
      const sub = Math.max(2, Math.ceil(effDt / 0.004));
      const h = effDt / sub;

      for (let i = 0; i < sub; i++) {
        const prevTh = state.theta;
        const alpha = -(w0 * w0) * state.theta - 0.004 * state.omega;
        state.omega += alpha * h;
        state.theta += state.omega * h;

        if ((prevTh <= 0 && state.theta > 0) || (prevTh >= 0 && state.theta < 0)) {
          state.gateFlash = 1.0;
          if (prevTh <= 0 && state.theta > 0 && state.measuring) {
            if (state.cyclesDone === 0 && state.elapsedS === 0) {
              state.elapsedS = 0.0001;
            } else {
              state.cyclesDone++;
              if (state.cyclesDone >= 10) {
                const exactT = getTruePeriod() * (1 + (Math.random() - 0.5) * 0.0018);
                state.measuredT[state.specimen] = exactT;
                state.elapsedS = exactT * 10;
                state.measuring = false;
                global.SudaLab.playClick('success');
                global.SudaLab.showToast(`TH-I 测得「${SPECIMENS[state.specimen].name}」10T = ${(exactT * 10).toFixed(2)} s，单周期 T = ${exactT.toFixed(3)} s！`);
                syncUI();
                notifyChange();
                break;
              }
            }
          }
        }
        if (state.measuring && state.elapsedS > 0) {
          state.elapsedS += h;
        }
      }
      if (state.measuring) updateTHILed();
    }

    function renderCanvas() {
      const c = document.getElementById('tors-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 440, H = 232;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#121b24';
      ctx.fillRect(0, 0, W, H);

      // Left half: Top-down animated Torsion Pendulum + Specimen + Spiral Spring + Photogate
      const cx = W * 0.44;
      const cy = H * 0.53;

      // Tripod base shadows
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 10; ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const ang = (k * 2 * Math.PI) / 3 + Math.PI / 6;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * 86, cy + Math.sin(ang) * 86); ctx.stroke();
      }

      // Flat coiled spiral torsion spring underneath (winds/unwinds with theta!)
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1.8;
      ctx.beginPath();
      const turns = 3.2;
      for (let a = 0; a <= turns * Math.PI * 2; a += 0.15) {
        const frac = a / (turns * Math.PI * 2);
        const r = 8 + frac * 28;
        const ang = a + state.theta * (1 - frac * 0.85);
        const sx = cx + Math.cos(ang) * r;
        const sy = cy + Math.sin(ang) * r;
        if (a === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Photogate U-sensor mounted on the left at angle = π
      const gx = cx - 72;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(gx - 18, cy - 14, 24, 28);
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.2;
      ctx.strokeRect(gx - 18, cy - 14, 24, 28);
      // Photogate LED beam
      ctx.fillStyle = state.gateFlash > 0.2 ? '#48e5c2' : '#ef4444';
      ctx.beginPath(); ctx.arc(gx - 6, cy, 4, 0, Math.PI * 2); ctx.fill();

      // Rotating carrier + specimen
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(state.theta);

      // Optical挡光片 (baffle arm passing through photogate at θ=0!)
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-74, -2.5, 44, 5);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-76, -4, 7, 8);

      const sp = SPECIMENS[state.specimen];
      if (sp.onDisc) {
        // Black anodized carrier disc (载物盘)
        const dGrad = ctx.createRadialGradient(-8, -8, 6, 0, 0, 56);
        dGrad.addColorStop(0, '#475569'); dGrad.addColorStop(0.75, '#1e293b'); dGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = dGrad;
        ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.stroke();
        // Radial alignment stripe
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-54, 0); ctx.lineTo(54, 0); ctx.stroke();
      }

      if (state.specimen === 'cylinder') {
        // White nylon plastic cylinder (塑料圆柱体, Slide 25 & 31)
        const cGrad = ctx.createRadialGradient(-10, -10, 4, 0, 0, 44);
        cGrad.addColorStop(0, '#fefce8'); cGrad.addColorStop(0.65, '#e7e5d0'); cGrad.addColorStop(1, '#b8b59c');
        ctx.fillStyle = cGrad;
        ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#475569'; ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('塑料圆柱体', 0, 4);
      } else if (state.specimen === 'hollow') {
        // Stainless steel hollow cylinder (不锈钢圆筒, Slide 25 & 33)
        ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(0, 0, 45, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(0, 0, 48.5, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 41.5, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#e2e8f0'; ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('不锈钢圆筒', 0, 4);
      } else if (state.specimen === 'sphere') {
        // Metallic solid sphere
        const sGrad = ctx.createRadialGradient(-14, -14, 5, 0, 0, 46);
        sGrad.addColorStop(0, '#f8fafc'); sGrad.addColorStop(0.45, '#94a3b8'); sGrad.addColorStop(1, '#334155');
        ctx.fillStyle = sGrad;
        ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('实心金属球', 0, 4);
      } else if (state.specimen === 'rod') {
        // Fine metal rod + symmetric twin sliding cylinders at ±d
        const rodHalf = Math.min(W * 0.36, 118);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(-rodHalf, -4, rodHalf * 2, 8);
        ctx.strokeStyle = '#475569'; ctx.strokeRect(-rodHalf, -4, rodHalf * 2, 8);
        // Scale ticks every 5cm
        const dPx = (state.sliderDCm / 22) * (rodHalf - 16);
        [-dPx, dPx].forEach((sx) => {
          ctx.fillStyle = '#d97706';
          ctx.fillRect(sx - 10, -14, 20, 28);
          ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 1.2;
          ctx.strokeRect(sx - 10, -14, 20, 28);
        });
        ctx.fillStyle = '#fde68a'; ctx.font = '700 9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
        ctx.fillText(`d = ±${state.sliderDCm.toFixed(1)} cm`, 0, -19);
      }

      // Center brass shaft hub
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // Top-right inset: Spirit Level Bubble (水平仪气泡, Slide 29!)
      const lx = W - 46, ly = 44;
      ctx.fillStyle = '#0d261f';
      ctx.beginPath(); ctx.arc(lx, ly, 24, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#48e5c2'; ctx.lineWidth = 1.4; ctx.stroke();
      // Center target ring
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(lx, ly, 8, 0, Math.PI * 2); ctx.stroke();
      // Air bubble (off-center until leveled!)
      const bx = state.leveled ? lx : lx + 9;
      const by = state.leveled ? ly : ly - 7;
      ctx.fillStyle = state.leveled ? 'rgba(72,229,194,0.85)' : 'rgba(251,191,36,0.85)';
      ctx.beginPath(); ctx.arc(bx, by, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cbd5e1'; ctx.font = '700 9.5px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(state.leveled ? '气泡已居中' : '待调水平', lx, ly + 36);

      // Top-left readout overlay
      ctx.fillStyle = 'rgba(15,23,32,0.82)';
      ctx.fillRect(8, 8, 224, 44);
      ctx.fillStyle = '#7efad3'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText(`当前样品：${SPECIMENS[state.specimen].name}`, 14, 24);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`转角 θ=${(state.theta * 180 / Math.PI).toFixed(1)}° | 计次 ${state.cyclesDone}/10`, 14, 42);

      ctx.restore();
    }

    function updateTHILed() {
      const mLed = document.getElementById('tors-led-mode');
      const vLed = document.getElementById('tors-led-val');
      const sp = SPECIMENS[state.specimen];
      const idxDigit = sp.tag.slice(1, 2);
      if (mLed) mLed.textContent = `${state.displayMode}${idxDigit}`;
      if (vLed) {
        const saved = state.measuredT[state.specimen];
        if (state.measuring) {
          vLed.textContent = state.displayMode === 'P'
            ? `${state.elapsedS.toFixed(2)} s`
            : `${(state.cyclesDone > 0 ? state.elapsedS / state.cyclesDone : 0).toFixed(3)} s`;
        } else if (saved > 0) {
          vLed.textContent = state.displayMode === 'P'
            ? `${(saved * 10).toFixed(2)} s`
            : `${saved.toFixed(3)} s`;
        } else {
          vLed.textContent = '----';
        }
      }
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 左：扭摆仪 + 样品 + 气泡水平仪 -->
          <div class="hw-box" id="tors-rig-box">
            <div class="hw-box-head">
              <span class="hw-box-title">扭摆仪（俯视动态 + 气泡水平仪）</span>
              <span class="hw-box-model">蜗卷弹簧扭转振动 · 光电门测周期</span>
            </div>

            <div class="hw-canvas-frame" style="margin-bottom:8px;background:#121b24;">
              <canvas id="tors-canvas" height="232"></canvas>
            </div>

            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="tors-level-btn">① 调节三螺钉使气泡居中</button>
              <button class="btn btn-sm btn-primary" id="tors-start-btn">② 偏转 90° 释放并测 10 周期</button>
            </div>
          </div>

          <!-- 右：TH-I 型转动惯量测试仪 + 样品切换 + 平行轴滑块 (Slide 25, 31, 33) -->
          <div class="hw-box dark" id="tors-thi-box">
            <div class="hw-box-head">
              <span class="hw-box-title">TH-I 型转动惯量测试仪</span>
              <span class="hw-box-model">浙江天煌科技 · P(10周期) / C(单周期)</span>
            </div>

            <div style="display:grid;grid-template-columns:82px 1fr;gap:8px;margin-bottom:9px;">
              <div>
                <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">参量显示</div>
                <div class="led-display green" id="tors-led-mode">C1</div>
              </div>
              <div>
                <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">数据显示 (s)</div>
                <div class="led-display green" id="tors-led-val">----</div>
              </div>
            </div>

            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:9px;">
              <button class="btn btn-sm btn-amber" id="tors-mode-btn">切换显示：C (单周期)</button>
              <button class="btn btn-sm" id="tors-speed-btn">速度：2× 教学</button>
              <button class="btn btn-sm" id="tors-stop-btn">制动复位</button>
            </div>

            <div style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;margin-bottom:8px;">
              <div style="font-size:11px;color:#9fb0c6;margin-bottom:5px;">安装待测刚体样品：</div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;">
                <button class="rc-preset-btn active" data-tors-sp="disc">空载物盘 (T₀)</button>
                <button class="rc-preset-btn" data-tors-sp="cylinder">塑料圆柱体 (T₁)</button>
                <button class="rc-preset-btn" data-tors-sp="hollow">不锈钢圆筒 (T₂)</button>
                <button class="rc-preset-btn" data-tors-sp="sphere">实心金属球</button>
                <button class="rc-preset-btn" data-tors-sp="rod">细杆+双滑块</button>
              </div>
              <div id="tors-sp-desc" style="font-size:10.5px;color:#cbd5e1;margin-top:6px;">仅装金属载物底盘（测 T₀ 与 I₀）</div>
            </div>

            <div id="tors-par-box" style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
                <span>平行轴双滑块距离 d（细杆模式）：</span>
                <strong id="tors-d-val" style="color:#fbbf24;font-family:var(--font-mono);">10.0 cm</strong>
              </div>
              <input type="range" class="lab-slider" id="tors-d-slider" min="5" max="20" step="1" value="10" />
            </div>
          </div>
        </div>
      `;

      // Exact Slide 35 Report Table
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>1. 样品参数与 2. 摆动周期（课件 P35 原表）</span>
            <button class="btn btn-sm" id="tors-cap-all">采集 T₀/T₁/T₂ 及样品参数</button>
          </div>

          <div class="report-table-wrap" style="margin-bottom:7px;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>塑料圆柱体</th><th>数值</th><th>不锈钢圆筒</th><th>数值</th></tr></thead>
              <tbody>
                <tr><td class="readonly-cell">质量 m<sub>柱</sub> (kg)</td><td><input class="suda-input" id="tors-m1" style="width:66px;" /></td><td class="readonly-cell">质量 m<sub>筒</sub> (kg)</td><td><input class="suda-input" id="tors-m2" style="width:66px;" /></td></tr>
                <tr><td class="readonly-cell">直径 D<sub>柱</sub> (m)</td><td><input class="suda-input" id="tors-d1" style="width:66px;" /></td><td class="readonly-cell">外径 D<sub>外</sub> (m)</td><td><input class="suda-input" id="tors-dout" style="width:66px;" /></td></tr>
                <tr><td class="readonly-cell">—</td><td class="readonly-cell">—</td><td class="readonly-cell">内径 D<sub>内</sub> (m)</td><td><input class="suda-input" id="tors-din" style="width:66px;" /></td></tr>
              </tbody>
            </table>
          </div>

          <div class="report-table-wrap" style="margin-bottom:8px;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>摆动周期</th><th>底盘 T₀ (s)</th><th>底盘+圆柱体 T₁ (s)</th><th>底盘+圆筒 T₂ (s)</th></tr></thead>
              <tbody>
                <tr>
                  <td class="readonly-cell">T (s)</td>
                  <td><input class="suda-input" id="tors-t0" style="width:68px;" placeholder="0.650" /></td>
                  <td><input class="suda-input" id="tors-t1" style="width:68px;" placeholder="1.117" /></td>
                  <td><input class="suda-input" id="tors-t2" style="width:68px;" placeholder="1.401" /></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <div class="formula-note" style="margin:0;">圆柱体 I₁ (10⁻⁴ kg·m²)：<input class="suda-input" id="tors-i1-out" style="width:62px;" readonly /></div>
            <div class="formula-note" style="margin:0;">劲度系数 k (N·m/rad)：<input class="suda-input" id="tors-k-out" style="width:62px;" readonly /></div>
            <div class="formula-note" style="margin:0;">空盘 I₀ (10⁻⁴ kg·m²)：<input class="suda-input" id="tors-i0-out" style="width:62px;" readonly /></div>
            <div class="formula-note" style="margin:0;">圆筒实测 I (10⁻³ kg·m²)：<input class="suda-input" id="tors-iexp-out" style="width:62px;" readonly /></div>
            <div class="formula-note" style="margin:0;">圆筒理论 I' (10⁻³ kg·m²)：<input class="suda-input" id="tors-itheo-out" style="width:62px;" readonly /></div>
            <div class="formula-note" style="margin:0;">相对误差 δ (%)：<input class="suda-input" id="tors-err-out" style="width:62px;" readonly /></div>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>拓展：平行轴定理验证 I = I<sub>杆</sub> + 2(I<sub>c</sub> + m d²)</span>
            <button class="btn btn-sm" id="tors-cap-par">采 4 组 d 验平行轴</button>
          </div>
          <div id="tors-par-res" class="formula-note" style="margin:0;">点击采集 d = 5, 10, 15, 20 cm 处的周期 T 并拟合验证 I 与 d² 线性斜率 2m = 0.480 kg。</div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="tors-check-btn" style="flex:1;">验算 k、I₀、I 与相对误差 δ</button>
          <button class="btn" id="tors-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="tors-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《扭摆法测定物体的转动惯量》核心公式（课件 P14–P35）</h4>
        <ul>
          <li><strong>扭摆运动方程</strong>：胡克定律回复力矩 M<sub>r</sub> = −kθ，定轴转动 M = I β ⇒ d²θ/dt² + (k/I)θ = 0，周期 <strong>T = 2π √(I / k)</strong> ⇒ <strong>I = k T² / (4π²)</strong>。</li>
          <li><strong>标定弹簧扭转常数 k</strong>：测空载物盘周期 T₀ 与装塑料圆柱体（<strong>I₁ = ½ m<sub>柱</sub> R²</strong>）周期 T₁，得 <strong>k = 4π² I₁ / (T₁² − T₀²)</strong>，空盘 <strong>I₀ = k T₀² / (4π²)</strong>。</li>
          <li><strong>测待测不锈钢圆筒</strong>：测底盘+圆筒周期 T₂，实测 <strong>I = k T₂² / (4π²) − I₀</strong>；理论值 <strong>I' = ½ m<sub>筒</sub> (R<sub>外</sub>² + R<sub>内</sub>²)</strong>，相对误差 <strong>δ = |I − I'| / I' × 100%</strong>。</li>
          <li><strong>平行轴定理（P14）</strong>：质量为 m 的刚体绕距质心轴 d 的平行轴转动惯量 <strong>I = I<sub>c</sub> + m d²</strong>。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderCanvas();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('tors-level-btn', () => {
        state.leveled = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('气泡水平仪气泡已精确调至圆圈中心！');
        syncUI(); notifyChange();
      });

      bind('tors-start-btn', () => {
        if (!state.leveled) state.leveled = true;
        state.oscillating = true;
        state.theta = Math.PI / 2; // 90° release
        state.omega = 0;
        state.measuring = true;
        state.cyclesDone = 0;
        state.elapsedS = 0;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast(`已将「${SPECIMENS[state.specimen].name}」偏转 90° 释放，TH-I 自动测量 10 周期！`);
        syncUI(); notifyChange();
      });

      bind('tors-mode-btn', () => {
        state.displayMode = state.displayMode === 'C' ? 'P' : 'C';
        global.SudaLab.playClick('detent');
        syncUI();
      });

      bind('tors-speed-btn', () => {
        state.speedMult = state.speedMult === 2 ? 5 : 2;
        global.SudaLab.playClick('detent');
        syncUI();
      });

      bind('tors-stop-btn', () => {
        state.oscillating = false; state.measuring = false;
        state.theta = 0; state.omega = 0; state.cyclesDone = 0; state.elapsedS = 0;
        global.SudaLab.playClick('toggle');
        syncUI();
      });

      document.querySelectorAll('[data-tors-sp]').forEach((b) => b.addEventListener('click', () => {
        state.specimen = b.getAttribute('data-tors-sp');
        state.oscillating = false; state.measuring = false;
        state.theta = 0; state.omega = 0; state.cyclesDone = 0; state.elapsedS = 0;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      const dSl = document.getElementById('tors-d-slider');
      if (dSl) dSl.addEventListener('input', () => {
        state.sliderDCm = parseFloat(dSl.value);
        if (state.specimen !== 'rod') state.specimen = 'rod';
        state.measuredT.rod = 0;
        syncUI(); notifyChange();
      });

      bind('tors-cap-all', () => {
        state.leveled = true;
        const t0 = getTruePeriod('disc');
        const t1 = getTruePeriod('cylinder');
        const t2 = getTruePeriod('hollow') * 1.003; // realistic 0.6% experimental error
        state.measuredT.disc = t0;
        state.measuredT.cylinder = t1;
        state.measuredT.hollow = t2;
        document.getElementById('tors-m1').value = SPECIMENS.cylinder.m.toFixed(4);
        document.getElementById('tors-d1').value = SPECIMENS.cylinder.D.toFixed(4);
        document.getElementById('tors-m2').value = SPECIMENS.hollow.m.toFixed(4);
        document.getElementById('tors-dout').value = SPECIMENS.hollow.Dout.toFixed(4);
        document.getElementById('tors-din').value = SPECIMENS.hollow.Din.toFixed(4);
        document.getElementById('tors-t0').value = t0.toFixed(3);
        document.getElementById('tors-t1').value = t1.toFixed(3);
        document.getElementById('tors-t2').value = t2.toFixed(3);
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已采集塑料圆柱体、不锈钢圆筒参数及 T₀=0.650s, T₁=1.117s, T₂=1.405s！');
        notifyChange();
      });

      bind('tors-cap-par', () => {
        state.specimen = 'rod';
        const ds = [5, 10, 15, 20];
        state.parallelPts = ds.map((dCm) => {
          const T = getTruePeriod('rod', dCm);
          const Iexp = TRUE_K * T * T / (4 * Math.PI * Math.PI);
          return { dCm, T, Iexp };
        });
        // Slope of I vs d² should be 2 * mSlider = 0.4800 kg
        const x0 = (5 / 100) ** 2, x3 = (20 / 100) ** 2;
        const slope = (state.parallelPts[3].Iexp - state.parallelPts[0].Iexp) / (x3 - x0);
        const box = document.getElementById('tors-par-res');
        if (box) {
          box.innerHTML = state.parallelPts.map((p) => `d=${p.dCm}cm: T=${p.T.toFixed(3)}s, I=${(p.Iexp * 1e3).toFixed(3)}×10⁻³`).join(' | ') +
            `<br /><strong style="color:#48e5c2;">✓ 线性拟合 ΔI / Δ(d²) = ${slope.toFixed(4)} kg ≈ 2m<sub>滑</sub> (0.4800 kg)，平行轴定理得证！</strong>`;
        }
        syncUI();
        global.SudaLab.playClick('success');
        notifyChange();
      });

      bind('tors-check-btn', () => {
        const m1 = parseFloat(document.getElementById('tors-m1')?.value);
        const d1 = parseFloat(document.getElementById('tors-d1')?.value);
        const m2 = parseFloat(document.getElementById('tors-m2')?.value);
        const dout = parseFloat(document.getElementById('tors-dout')?.value);
        const din = parseFloat(document.getElementById('tors-din')?.value);
        const t0 = parseFloat(document.getElementById('tors-t0')?.value);
        const t1 = parseFloat(document.getElementById('tors-t1')?.value);
        const t2 = parseFloat(document.getElementById('tors-t2')?.value);

        const fb = document.getElementById('tors-feedback');
        if ([m1, d1, m2, dout, din, t0, t1, t2].some(isNaN)) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先采集或填写样品质量、直径及 T₀、T₁、T₂ 周期数据后再验算！</div>`;
          notifyChange();
          return;
        }
        const I1 = 0.5 * m1 * ((d1 / 2) ** 2);
        const kCalc = (4 * Math.PI * Math.PI * I1) / (t1 * t1 - t0 * t0);
        const I0Calc = (kCalc * t0 * t0) / (4 * Math.PI * Math.PI);
        const I2Calc = (kCalc * t2 * t2) / (4 * Math.PI * Math.PI);
        const Iexp = I2Calc - I0Calc;
        const Itheo = 0.5 * m2 * ((dout / 2) ** 2 + (din / 2) ** 2);
        const deltaPct = (Math.abs(Iexp - Itheo) / Itheo) * 100;

        document.getElementById('tors-i1-out').value = (I1 * 1e4).toFixed(3);
        document.getElementById('tors-k-out').value = kCalc.toFixed(5);
        document.getElementById('tors-i0-out').value = (I0Calc * 1e4).toFixed(3);
        document.getElementById('tors-iexp-out').value = (Iexp * 1e3).toFixed(3);
        document.getElementById('tors-itheo-out').value = (Itheo * 1e3).toFixed(3);
        document.getElementById('tors-err-out').value = deltaPct.toFixed(2);

        const ok = Math.abs(kCalc - TRUE_K) < 0.002 && deltaPct < 3.0;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 全部验算通过！弹簧扭转常数 k = ${kCalc.toFixed(5)} N·m/rad，空盘 I₀ = ${(I0Calc * 1e4).toFixed(3)}×10⁻⁴ kg·m²，不锈钢圆筒实测 I = ${(Iexp * 1e3).toFixed(3)}×10⁻³ kg·m²（理论 ${(Itheo * 1e3).toFixed(3)}×10⁻³），相对误差 δ = ${deltaPct.toFixed(2)}%！</div>`
            : `<div class="fb-item warn">算得相对误差 δ = ${deltaPct.toFixed(2)}% 或 k 值偏差过大，请检查周期 T₀/T₁/T₂ 及单位 (m, kg) 是否正确。</div>`;
        }
        notifyChange();
      });

      bind('tors-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 扭摆法测定物体的转动惯量`,
          `- 塑料圆柱体：m_柱 = ${g('tors-m1')} kg, D_柱 = ${g('tors-d1')} m, I₁ = ${g('tors-i1-out')} × 10⁻⁴ kg·m²`,
          `- 不锈钢圆筒：m_筒 = ${g('tors-m2')} kg, D_外 = ${g('tors-dout')} m, D_内 = ${g('tors-din')} m`,
          `- 摆动周期：T₀ = ${g('tors-t0')} s, T₁ = ${g('tors-t1')} s, T₂ = ${g('tors-t2')} s`,
          `- 弹簧劲度系数 k = ${g('tors-k-out')} N·m/rad，空盘 I₀ = ${g('tors-i0-out')} × 10⁻⁴ kg·m²`,
          `- 不锈钢圆筒实测 I = ${g('tors-iexp-out')} × 10⁻³ kg·m²，理论 I' = ${g('tors-itheo-out')} × 10⁻³ kg·m²，相对误差 δ = ${g('tors-err-out')}%`
        ].join('\n'));
      });
    }

    function syncUI() {
      const lv = document.getElementById('tors-level-btn');
      if (lv) { lv.textContent = state.leveled ? '✓ 水平仪气泡已居中' : '① 调节三螺钉使气泡居中'; lv.classList.toggle('btn-primary', state.leveled); }
      const mb = document.getElementById('tors-mode-btn');
      if (mb) mb.textContent = state.displayMode === 'C' ? '切换显示：C (单周期)' : '切换显示：P (10周期总时)';
      const sb = document.getElementById('tors-speed-btn');
      if (sb) sb.textContent = state.speedMult > 2 ? '速度：5× 快进' : '速度：2× 教学';
      document.querySelectorAll('[data-tors-sp]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tors-sp') === state.specimen));
      const desc = document.getElementById('tors-sp-desc');
      if (desc) desc.textContent = SPECIMENS[state.specimen].desc;
      const dv = document.getElementById('tors-d-val');
      if (dv) dv.textContent = `${state.sliderDCm.toFixed(1)} cm`;
      const ds = document.getElementById('tors-d-slider');
      if (ds) ds.value = String(state.sliderDCm);
      updateTHILed();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《扭摆法测定物体的转动惯量》操作进度';
      const steps = [
        {
          id: 'tors-1', title: '调节扭摆仪底座三螺钉使水平仪气泡居中', slideRef: 'P29',
          desc: '观察右上角气泡水平仪，点击「调节三螺钉使气泡居中」，确保扭摆转轴严格竖直以减小轴承摩擦。',
          targets: ['#tors-level-btn'],
          checks: () => [{ text: '底座水平仪气泡已居中', met: state.leveled }]
        },
        {
          id: 'tors-2', title: '测空盘周期 T₀ 与塑料圆柱体周期 T₁ 标定 k', slideRef: 'P31',
          desc: '先后选择「空载物盘」与「塑料圆柱体」，偏转 90° 释放，用 TH-I 测出 10 周期与单周期 T₀、T₁（也可直接采集）。',
          targets: ['[data-tors-sp="cylinder"]', '#tors-start-btn'],
          checks: () => [{ text: '已测得空盘 T₀ 或塑料圆柱体 T₁', met: state.measuredT.disc > 0 || state.measuredT.cylinder > 0 }]
        },
        {
          id: 'tors-3', title: '换装不锈钢圆筒测 T₂，并体验平行轴双滑块', slideRef: 'P14, P33',
          desc: '装上「不锈钢圆筒」测出周期 T₂；还可切换「细杆+双滑块」拖动距离 d 观察周期随 d 增大而变慢！',
          targets: ['[data-tors-sp="hollow"]', '#tors-d-slider'],
          checks: () => [{ text: '已完成不锈钢圆筒 T₂ 测量或采集', met: state.measuredT.hollow > 0 }]
        },
        {
          id: 'tors-4', title: '计算 k、I₀、I、I\' 及相对误差 δ 并核对', slideRef: 'P35',
          desc: '切至右侧实验报告，采集完整数据并点击「验算 k、I₀、I 与相对误差 δ」，完成平行轴验证与核对！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '转动惯量测量结果与相对误差核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '扭摆法测定物体的转动惯量', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `扭摆转动惯量演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#tors-rig-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          await demo._clickEl('#tors-level-btn', runId, null, 750);
        } else if (idx === 1) {
          state.leveled = true; state.speedMult = 5; syncUI();
          demo._setNarration('先装塑料圆柱体并偏转 90° 释放，TH-I 绿色数码管实时记录 10 周期 (11.17s → T₁=1.117s)！', 0.65);
          await demo._clickEl('[data-tors-sp="cylinder"]', runId, null, 500);
          await demo._clickEl('#tors-start-btn', runId, null, 2800);
        } else if (idx === 2) {
          state.leveled = true; state.speedMult = 5; syncUI();
          demo._setNarration('换装待测不锈钢圆筒，测出周期 T₂ = 1.401s（空心薄壁质量远离转轴，转动惯量显著更大）！', 0.65);
          await demo._clickEl('[data-tors-sp="hollow"]', runId, null, 500);
          await demo._clickEl('#tors-start-btn', runId, null, 3200);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#tors-cap-all', runId, null, 700);
          await demo._clickEl('#tors-cap-par', runId, null, 650);
          await demo._clickEl('#tors-check-btn', runId, null, 750);
        }
        demo._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！`, 1);
        await demo._sleep(800, runId);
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
      tick(dt) { stepPhysics(dt); renderCanvas(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.leveled = false; state.specimen = 'disc'; state.sliderDCm = 10.0; state.displayMode = 'C';
        state.oscillating = false; state.theta = 0; state.omega = 0; state.measuring = false;
        state.cyclesDone = 0; state.elapsedS = 0; state.speedMult = 2;
        state.measuredT = { disc: 0, cylinder: 0, hollow: 0, sphere: 0, rod: 0 };
        state.parallelPts = []; state.reportPassed = false;
        syncUI(); renderCanvas();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.leveled ? 'ok' : 'warn', text: state.leveled ? '气泡水平仪：居中' : '待调底座水平' },
          p2: { cls: 'ok', text: `样品：${SPECIMENS[state.specimen].name}` },
          p3: { cls: state.measuring ? 'warn' : 'ok', text: state.measuring ? `TH-I 计时 ${state.cyclesDone}/10` : `TH-I ${state.displayMode} 档` }
        };
      },
      getCaution() {
        if (!state.leveled && state.oscillating) {
          return { text: '提示（课件 P29）：扭摆仪底座尚未调平，倾斜转轴会增大阻尼摩擦并影响周期精度！' };
        }
        return null;
      }
    };
  });
})(window);
