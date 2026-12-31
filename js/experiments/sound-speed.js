/* ==========================================================================
   实验 MC-01：空气中声速的测量 (SV-DH 声速测定仪 + 游标鼓轮 + 38kHz 信号源 + 示波器)
   严格对照苏州大学叶超老师课件 P1~P15（共振干涉驻波法 + 李萨如相位法 + 逐差法）
   ========================================================================== */
(function (global) {
  'use strict';

  global.SudaLab.registerPlugin('sound-speed', function createSoundSpeedPlugin(host) {
    const { osc, demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact Slide 15 constants: T = 273.15 + 15 = 288.15 K -> v_theory = 340.43 m/s, f = 38.000 kHz -> λ = 8.9587 mm
    const state = {
      genPower: false,
      freqKHz: 38.000,
      tempC: 15.0,
      posMm: 20.00,      // Movable transducer S2 position in mm (10.00 .. 95.00 mm)
      method: 'standing', // 'standing' (共振干涉法) | 'phase' (相位法 X-Y)
      recordedStanding: 0,
      recordedPhase: 0,
      reportPassed: false
    };

    let guideEngine = null;

    function getPhysics() {
      const T = 273.15 + state.tempC;
      const vTheory = 331.45 * Math.sqrt(T / 273.15); // 340.43 m/s at 15°C
      const vTrue = vTheory * 1.0012; // tiny realistic 0.12% room lab offset (~340.84 m/s)
      const lambdaMm = (vTrue / (state.freqKHz * 1000)) * 1000; // ~8.969 mm
      const halfLambdaMm = lambdaMm / 2; // ~4.485 mm
      // Reference starting resonance peak at L0 = 22.40 mm
      const phaseRad = (2 * Math.PI * (state.posMm - 22.40)) / lambdaMm;
      // Standing wave resonance amplitude (Airy-like resonant envelope + gentle attenuation with distance)
      const atten = Math.exp(-(state.posMm - 20) * 0.0045);
      const resonant = 1 / Math.sqrt(1 + 5.2 * Math.pow(Math.sin(phaseRad), 2));
      const ch2Vpp = 0.55 + 5.4 * atten * resonant;
      return { T, vTheory, vTrue, lambdaMm, halfLambdaMm, phaseRad, ch2Vpp };
    }

    const oscAdapter = {
      getChannelSpec(chKey) {
        if (!state.genPower) return { active: false, freq: 0, vpp: 0 };
        const ph = getPhysics();
        const f = state.freqKHz * 1000;
        if (chKey === 'ch1') return { active: true, freq: f, vpp: 4.0, phaseLeadRad: 0 };
        if (chKey === 'ch2') return { active: true, freq: f, vpp: ph.ch2Vpp, phaseLeadRad: -ph.phaseRad };
        return { active: false, freq: 0, vpp: 0 };
      },
      sampleChannel(chKey, tSec) {
        if (!state.genPower) return 0;
        const ph = getPhysics();
        const f = state.freqKHz * 1000;
        if (chKey === 'ch1') return 2.0 * Math.sin(2 * Math.PI * f * tSec);
        if (chKey === 'ch2') return (ph.ch2Vpp / 2) * Math.sin(2 * Math.PI * f * tSec - ph.phaseRad);
        return 0;
      },
      getCustomXYPoints(s, vDivX, vDivY) {
        if (!state.genPower || !s.ch1.enabled || !s.ch2.enabled || s.ch1.gnd || s.ch2.gnd) return null;
        const ph = getPhysics();
        const ax = 2.0 / vDivX;
        const ay = (ph.ch2Vpp / 2) / vDivY;
        const pts = [];
        const N = 220;
        for (let i = 0; i <= N; i++) {
          const th = (i / N) * 2 * Math.PI;
          pts.push([ax * Math.sin(th), ay * Math.sin(th - ph.phaseRad)]);
        }
        return pts;
      }
    };

    function mount() {
      osc.state.power = true; osc.warmup = 1;
      osc.state.horiz.xyMode = false;
      osc.state.ch1.enabled = false;
      osc.state.ch2.enabled = true; // Slide 13: 观察 CH2 信号振幅达到最大！
      osc.state.ch2.coupling = 'AC'; osc.state.ch2.gnd = false;
      osc.state.trigger.source = 'CH2';
      osc.knobs.ch1Volts.setValue(4, false); // 1V/div
      osc.knobs.ch2Volts.setValue(4, false); // 1V/div
      osc.knobs.timeDiv.setValue(13, false); // 20μs/div (for 38kHz, T≈26.3μs)
      osc.knobs.ch2Pos.setValue(0, false);
      osc.knobs.horizPos.setValue(0, false);
      osc.knobs.trigLevel.setValue(0, false);
      osc.knobs.inten.setValue(0.60, false);
      osc.knobs.focus.setValue(0.50, false);
      osc._syncUI();

      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 1:1 超声波信号发生器 (Slide 11 & 13: 38.000000 kHz 绿屏) -->
          <div class="hw-box dark" id="snd-gen-box">
            <div class="hw-box-head">
              <span class="hw-box-title">超声波专用信号发生器</span>
              <span class="hw-box-model">压电换能器驱动源 (35~42 kHz)</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">
              <div class="led-display green off" id="snd-led-freq" style="flex:1;font-size:18px;">38.0000 kHz</div>
              <button class="btn btn-sm" id="snd-pwr-btn" style="background:#d92d29;color:#fff;border-color:#7a1310;min-width:74px;">电源：关</button>
            </div>

            <div style="margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;color:#9fb0c6;margin-bottom:4px;">
                <span>频率调节（谐振频率 38.000 kHz）</span>
                <span>室温 t = <strong id="snd-temp-val">15.0 °C</strong></span>
              </div>
              <input type="range" class="lab-slider" id="snd-f-slider" min="35" max="42" step="0.1" value="38" />
            </div>

            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-sm btn-primary" id="snd-mode-stand">1. 共振干涉法（驻波扫描）</button>
              <button class="btn btn-sm" id="snd-mode-phase">2. 相位法（示波器 X-Y）</button>
            </div>
          </div>

          <!-- 1:1 SV-DH 声速测定仪 + 精密主尺与微调鼓轮 (Slide 11, 13, 14) -->
          <div class="hw-box" id="snd-track-box">
            <div class="hw-box-head">
              <span class="hw-box-title">声速测定仪 · 换能器导轨与鼓轮读数</span>
              <span class="rc-live-val" id="snd-pos-val">L = 20.00 mm (2.000 cm)</span>
            </div>

            <!-- Live Track + Drum Precision Scale Canvas -->
            <div class="hw-canvas-frame" style="margin-bottom:8px;">
              <canvas id="snd-drum-canvas" height="118"></canvas>
            </div>

            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
              <button class="btn btn-sm" id="snd-nudge-m1" title="减 0.10mm">-0.1</button>
              <button class="btn btn-sm" id="snd-nudge-m01" title="微调 -0.02mm">-0.02</button>
              <input type="range" class="lab-slider" id="snd-pos-slider" min="15" max="85" step="0.02" value="20" style="flex:1;" />
              <button class="btn btn-sm" id="snd-nudge-p01" title="微调 +0.02mm">+0.02</button>
              <button class="btn btn-sm" id="snd-nudge-p1" title="加 0.10mm">+0.1</button>
            </div>

            <div id="snd-peak-hint" style="font-size:11px;font-family:var(--font-mono);color:#143d34;background:rgba(255,255,255,0.55);padding:4px 8px;border-radius:5px;">
              CH2 接收信号峰峰值：-- V（单向转动转轮避免空程差，寻找极大值/斜直线）
            </div>
          </div>
        </div>
      `;

      // Exact Slide 15 Data Table (逐差法!)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>声速测量数据记录表（课件 P15 · 单位 cm）</span>
            <button class="btn btn-sm" id="snd-record-cur">抄录当前 L</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr>
                  <th style="width:44px;">序号</th>
                  <th>驻波法 (cm)</th>
                  <th>相位法 (cm)</th>
                </tr>
              </thead>
              <tbody>
                ${[1,2,3,4,5,6,7,8].map((n) => `
                  <tr>
                    <td class="readonly-cell">L<sub>${n}</sub></td>
                    <td><input class="suda-input" id="snd-st-${n}" placeholder="cm" /></td>
                    <td><input class="suda-input" id="snd-ph-${n}" placeholder="cm" /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>逐差法计算结果（f = 38 kHz, t = 15°C）</span>
            <button class="btn btn-sm" id="snd-calc-btn">逐差法验算</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>方法</th><th>λ (cm)</th><th>v (m/s)</th><th>相对误差 δ%</th></tr></thead>
              <tbody>
                <tr>
                  <td class="readonly-cell">驻波法</td>
                  <td><input class="suda-input" id="snd-st-lam" placeholder="0.896" /></td>
                  <td><input class="suda-input" id="snd-st-v" placeholder="340.5" /></td>
                  <td><input class="suda-input" id="snd-st-err" placeholder="%" /></td>
                </tr>
                <tr>
                  <td class="readonly-cell">相位法</td>
                  <td><input class="suda-input" id="snd-ph-lam" placeholder="0.896" /></td>
                  <td><input class="suda-input" id="snd-ph-v" placeholder="340.5" /></td>
                  <td><input class="suda-input" id="snd-ph-err" placeholder="%" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="formula-note">
            <strong>λ = [(L<sub>5</sub>-L<sub>1</sub>)+(L<sub>6</sub>-L<sub>2</sub>)+(L<sub>7</sub>-L<sub>3</sub>)+(L<sub>8</sub>-L<sub>4</sub>)] / 8</strong>；
            <strong>v = λf</strong>；<strong>v<sub>理</sub> = 331.45·√(288.15/273.15) = 340.43 m/s</strong>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="snd-check-btn" style="flex:1;">核对声速数据</button>
          <button class="btn" id="snd-export-btn">导出记录</button>
        </div>
        <div class="report-feedback" id="snd-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《空气中声速的测量》原理与公式（课件 P6–P15）</h4>
        <ul>
          <li><strong>压电换能器</strong>：发射端 S₁ 利用逆压电效应将 38 kHz 电振荡转为超声波；接收端 S₂ 利用正压电效应将声压转为电信号。</li>
          <li><strong>1. 共振干涉法（驻波法）</strong>：两换能器间形成驻波，每移动 <strong>λ/2</strong>，CH2 接收信号振幅达到一次极大值；连续测 8 个极大值位置 L₁～L₈。</li>
          <li><strong>2. 相位法（X-Y 模式）</strong>：将 S₁、S₂ 分别接示波器 X、Y 通道，每移动 <strong>λ/2</strong>，相位差变 π，荧光屏李萨如图形交替变成 <strong>45° 与 135° 斜直线</strong>；连续测 8 个斜直线位置 L₁～L₈。</li>
          <li><strong>逐差法</strong>：<strong>λ = [(L<sub>5</sub>-L<sub>1</sub>)+(L<sub>6</sub>-L<sub>2</sub>)+(L<sub>7</sub>-L<sub>3</sub>)+(L<sub>8</sub>-L<sub>4</sub>)] / 8</strong>，<strong>v = λf</strong>，与 15°C 理论声速 <strong>v<sub>理</sub> = 340.43 m/s</strong> 比较求相对误差 δ。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawDrumCanvas();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('snd-pwr-btn', () => {
        state.genPower = !state.genPower;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('snd-mode-stand', () => {
        state.method = 'standing';
        osc.state.horiz.xyMode = false;
        osc.state.ch1.enabled = false; osc.state.ch2.enabled = true;
        osc.state.trigger.source = 'CH2';
        osc._syncUI(); syncUI(); notifyChange();
      });

      bind('snd-mode-phase', () => {
        state.method = 'phase';
        osc.state.horiz.xyMode = true;
        osc.state.ch1.enabled = true; osc.state.ch2.enabled = true;
        osc._syncUI(); syncUI(); notifyChange();
      });

      const fSl = document.getElementById('snd-f-slider');
      if (fSl) fSl.addEventListener('input', () => { state.freqKHz = parseFloat(fSl.value); syncUI(); notifyChange(); });

      const setPos = (v) => {
        state.posMm = Math.max(15, Math.min(85, +v.toFixed(2)));
        syncUI(); drawDrumCanvas(); notifyChange();
      };
      const pSl = document.getElementById('snd-pos-slider');
      if (pSl) pSl.addEventListener('input', () => setPos(parseFloat(pSl.value)));
      bind('snd-nudge-m1', () => { setPos(state.posMm - 0.1); global.SudaLab.playClick('detent'); });
      bind('snd-nudge-m01', () => { setPos(state.posMm - 0.02); global.SudaLab.playClick('detent'); });
      bind('snd-nudge-p01', () => { setPos(state.posMm + 0.02); global.SudaLab.playClick('detent'); });
      bind('snd-nudge-p1', () => { setPos(state.posMm + 0.1); global.SudaLab.playClick('detent'); });

      // Record current drum position (in cm!) into next empty slot of active method
      bind('snd-record-cur', () => {
        const prefix = state.method === 'phase' ? 'snd-ph' : 'snd-st';
        for (let n = 1; n <= 8; n++) {
          const el = document.getElementById(`${prefix}-${n}`);
          if (el && el.value.trim() === '') {
            el.value = (state.posMm / 10).toFixed(3);
            if (state.method === 'phase') state.recordedPhase = n;
            else state.recordedStanding = n;
            global.SudaLab.playClick('key');
            global.SudaLab.showToast(`已将 L${n} = ${(state.posMm / 10).toFixed(3)} cm 记入${state.method === 'phase' ? '相位法' : '驻波法'}表！`);
            notifyChange();
            return;
          }
        }
        global.SudaLab.showToast('当前方法的 L1~L8 已填满，可点击「逐差法验算」');
      });

      const calcRow = (prefix) => {
        const vals = [];
        for (let n = 1; n <= 8; n++) {
          const v = parseFloat(document.getElementById(`${prefix}-${n}`)?.value);
          if (!isNaN(v)) vals.push(v);
        }
        if (vals.length === 8) {
          const lamCm = ((vals[4] - vals[0]) + (vals[5] - vals[1]) + (vals[6] - vals[2]) + (vals[7] - vals[3])) / 8;
          const vMs = (lamCm / 100) * (state.freqKHz * 1000);
          const vTh = getPhysics().vTheory;
          const err = Math.abs(vMs - vTh) / vTh * 100;
          document.getElementById(`${prefix}-lam`).value = lamCm.toFixed(4);
          document.getElementById(`${prefix}-v`).value = vMs.toFixed(2);
          document.getElementById(`${prefix}-err`).value = err.toFixed(2);
          return true;
        }
        return false;
      };

      bind('snd-calc-btn', () => {
        const a = calcRow('snd-st');
        const b = calcRow('snd-ph');
        if (!a && !b) global.SudaLab.showToast('请先测满任意一种方法的 8 个位置 L1~L8（单位 cm）');
        else global.SudaLab.showToast('已按课件 P15 逐差法公式自动算得 λ、v 及相对误差 δ！');
      });

      bind('snd-check-btn', () => {
        const ph = getPhysics();
        const checkOne = (prefix) => {
          const lam = parseFloat(document.getElementById(`${prefix}-lam`)?.value);
          const v = parseFloat(document.getElementById(`${prefix}-v`)?.value);
          const okL = !isNaN(lam) && Math.abs(lam - ph.lambdaMm / 10) / (ph.lambdaMm / 10) < 0.04;
          const okV = !isNaN(v) && Math.abs(v - ph.vTheory) / ph.vTheory < 0.04;
          const elL = document.getElementById(`${prefix}-lam`);
          const elV = document.getElementById(`${prefix}-v`);
          if (elL) { elL.classList.remove('valid','invalid'); elL.classList.add(okL ? 'valid' : 'invalid'); }
          if (elV) { elV.classList.remove('valid','invalid'); elV.classList.add(okV ? 'valid' : 'invalid'); }
          return okL && okV;
        };
        const ok1 = checkOne('snd-st');
        const ok2 = checkOne('snd-ph');
        state.reportPassed = ok1 || ok2;
        const fb = document.getElementById('snd-feedback');
        if (fb) {
          if (ok1 && ok2) fb.innerHTML = `<div class="fb-item ok">🎉 驻波法与相位法双方法声速均核对通过！理论值 v = ${ph.vTheory.toFixed(2)} m/s，误差在 4% 以内！</div>`;
          else if (ok1 || ok2) fb.innerHTML = `<div class="fb-item ok">✓ 已完成一种方法的声速核对！建议把另一种方法也测完对比精度。</div>`;
          else fb.innerHTML = `<div class="fb-item warn">请确认 L₁～L₈ 单位为 cm（如 2.240 cm），相邻极值间隔约 λ/2 ≈ 0.448 cm，再点「逐差法验算」。</div>`;
        }
        notifyChange();
      });

      bind('snd-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 空气中声速的测量`,
          ``,
          `- **参数**：$f = ${state.freqKHz.toFixed(3)}\\text{ kHz}$，$t = ${state.tempC.toFixed(1)}^\\circ\\text{C}$，$v_{\\text{理}} = ${getPhysics().vTheory.toFixed(2)}\\text{ m/s}$`,
          ``,
          `| 方法 | L1 | L2 | L3 | L4 | L5 | L6 | L7 | L8 | λ(cm) | v(m/s) | δ(%) |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          `| 驻波法 | ${[1,2,3,4,5,6,7,8].map((n) => g(`snd-st-${n}`)).join(' | ')} | ${g('snd-st-lam')} | ${g('snd-st-v')} | ${g('snd-st-err')} |`,
          `| 相位法 | ${[1,2,3,4,5,6,7,8].map((n) => g(`snd-ph-${n}`)).join(' | ')} | ${g('snd-ph-lam')} | ${g('snd-ph-v')} | ${g('snd-ph-err')} |`
        ].join('\n'));
      });
    }

    function drawDrumCanvas() {
      const c = document.getElementById('snd-drum-canvas');
      if (!c) return;
      const W = c.clientWidth || 380, H = 118;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);

      // Bench track backdrop
      ctx.fillStyle = '#18222c'; ctx.fillRect(0, 0, W, H);

      // Upper half: Ultrasonic interferometer stainless guide rails + S1 (fixed) & S2 (movable)
      ctx.fillStyle = '#7c8894';
      ctx.fillRect(14, 18, W - 28, 5);
      ctx.fillRect(14, 46, W - 28, 5);

      // Fixed emitter S1 on left
      ctx.fillStyle = '#c8cfd6';
      ctx.fillRect(22, 12, 18, 44);
      ctx.fillStyle = '#1d242c'; ctx.font = 'bold 9px monospace';
      ctx.fillText('S1', 26, 37);

      // Movable receiver S2
      const frac = (state.posMm - 15) / 70;
      const s2x = 58 + frac * (W - 115);

      // Acoustic standing-wave visual ripples between S1 and S2 when powered
      if (state.genPower) {
        const ph = getPhysics();
        ctx.strokeStyle = 'rgba(72, 229, 194, 0.5)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let x = 42; x <= s2x; x += 2) {
          const distMm = ((x - 42) / Math.max(1, s2x - 42)) * state.posMm;
          const y = 34 + Math.sin((2 * Math.PI * distMm) / ph.lambdaMm) * 9 * Math.cos(performance.now() * 0.008);
          if (x === 42) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      ctx.fillStyle = '#e2c15a';
      ctx.fillRect(s2x, 12, 20, 44);
      ctx.fillStyle = '#1b1d20'; ctx.fillText('S2', s2x + 4, 37);

      // Lower half: Close-up Main Scale (mm) + Micrometer Drum (0..50, 0.01mm/div)
      ctx.fillStyle = '#e8ecf0';
      ctx.fillRect(14, 66, W - 28, 42);
      ctx.strokeStyle = '#333b42'; ctx.lineWidth = 1;
      ctx.strokeRect(14, 66, W - 28, 42);

      // Main ruler ticks centered around current mm
      const centerX = W * 0.45;
      const pxPerMm = 12;
      ctx.strokeStyle = '#1b2024'; ctx.fillStyle = '#1b2024'; ctx.font = 'bold 9px monospace';
      for (let mm = Math.floor(state.posMm) - 10; mm <= Math.ceil(state.posMm) + 10; mm++) {
        if (mm < 0 || mm > 100) continue;
        const x = centerX + (mm - state.posMm) * pxPerMm;
        if (x < 18 || x > W - 92) continue;
        const is5 = mm % 5 === 0;
        ctx.beginPath(); ctx.moveTo(x, 66); ctx.lineTo(x, is5 ? 84 : 76); ctx.stroke();
        if (is5) ctx.fillText(String(mm), x - 6, 97);
      }

      // Red vernier index line
      ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(centerX, 66); ctx.lineTo(centerX, 108); ctx.stroke();

      // Right micrometer drum cylinder showing 0.00..0.99 mm (two turns per mm or 0..100 hundredths)
      const drumX = W - 86;
      ctx.fillStyle = '#363d45'; ctx.fillRect(drumX, 66, 72, 42);
      const fracMm = state.posMm - Math.floor(state.posMm);
      const hundredths = Math.round(fracMm * 100) % 100;
      ctx.fillStyle = '#f5f7f9'; ctx.font = 'bold 10px monospace';
      ctx.fillText('鼓轮读数', drumX + 12, 80);
      ctx.fillStyle = '#48e5c2'; ctx.font = 'bold 13px monospace';
      ctx.fillText(`.${String(hundredths).padStart(2, '0')} mm`, drumX + 10, 99);
    }

    function syncUI() {
      const ph = getPhysics();
      const ledF = document.getElementById('snd-led-freq');
      const pwrBtn = document.getElementById('snd-pwr-btn');
      if (ledF) { ledF.textContent = `${state.freqKHz.toFixed(4)} kHz`; ledF.classList.toggle('off', !state.genPower); }
      if (pwrBtn) {
        pwrBtn.textContent = state.genPower ? '电源：开 (ON)' : '电源：关';
        pwrBtn.style.background = state.genPower ? '#168049' : '#d92d29';
      }
      document.getElementById('snd-mode-stand')?.classList.toggle('btn-primary', state.method === 'standing');
      document.getElementById('snd-mode-phase')?.classList.toggle('btn-primary', state.method === 'phase');
      const posVal = document.getElementById('snd-pos-val');
      if (posVal) posVal.textContent = `L = ${state.posMm.toFixed(2)} mm (${(state.posMm / 10).toFixed(3)} cm)`;
      const pSl = document.getElementById('snd-pos-slider');
      if (pSl) pSl.value = String(state.posMm);

      const hint = document.getElementById('snd-peak-hint');
      if (hint) {
        const modPi = Math.abs(Math.sin(ph.phaseRad));
        const atPeak = state.genPower && modPi < 0.08;
        if (!state.genPower) hint.textContent = '请先开启超声波信号发生器电源（38.000 kHz）';
        else if (state.method === 'standing') {
          hint.innerHTML = atPeak
            ? `<strong style="color:#0a7040;">★ 极大值共振点！CH2 峰峰值 = ${ph.ch2Vpp.toFixed(2)} V（可点右侧「抄录当前 L」）</strong>`
            : `CH2 接收信号峰峰值 = ${ph.ch2Vpp.toFixed(2)} V（继续缓慢增大 L 寻找极大值）`;
        } else {
          const deg = (((ph.phaseRad * 180 / Math.PI) % 360) + 360) % 360;
          hint.innerHTML = atPeak
            ? `<strong style="color:#0a7040;">★ 李萨如图形已变为斜直线（${Math.cos(ph.phaseRad) > 0 ? '45°' : '135°'}）！可抄录 L！</strong>`
            : `当前相位差 ≈ ${deg.toFixed(0)}°（X-Y 屏呈椭圆，继续移动至 45° / 135° 斜直线）`;
        }
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《空气中声速的测量》操作进度';
      const steps = [
        {
          id: 'sn-1', title: '开启 38 kHz 超声波信号源', slideRef: 'P13',
          desc: '按下超声波信号发生器电源键，确认输出频率为 38.000 kHz，示波器显示 CH2 接收到的正弦驻波信号。',
          targets: ['#snd-pwr-btn'],
          checks: () => [{ text: '信号源开机且频率在 38.0 kHz 附近', met: state.genPower && Math.abs(state.freqKHz - 38) < 0.3 }]
        },
        {
          id: 'sn-2', title: '共振干涉法（驻波法）寻找振幅极大值', slideRef: 'P13',
          desc: '保持「1. 共振干涉法」，单向缓慢移动 S2（拖动滑块或点 +0.1 / +0.02 微调），观察 CH2 正弦波振幅周期性达到极大值（间距 λ/2 ≈ 4.48mm），依次记下 8 个位置 L1~L8！',
          targets: ['#snd-pos-slider', '#snd-record-cur'],
          checks: () => [
            { text: '已找到驻波极大值并记录至少 2 个位置（当前 ' + state.recordedStanding + '/8）', met: state.recordedStanding >= 2 }
          ]
        },
        {
          id: 'sn-3', title: '相位法（X-Y 模式）观测 45°/135° 斜直线', slideRef: 'P14',
          desc: '点击「2. 相位法（示波器 X-Y）」，缓慢移动 S2 观察荧光屏李萨如椭圆在 45° 与 135° 斜直线间周期变化，记录 8 个斜直线位置 L1~L8！',
          targets: ['#snd-mode-phase', '#snd-pos-slider'],
          checks: () => [
            { text: '切至 X-Y 相位法并记录至少 2 个斜直线位置（当前 ' + state.recordedPhase + '/8）', met: state.recordedPhase >= 2 }
          ]
        },
        {
          id: 'sn-4', title: '逐差法计算波长 λ 与空气中声速 v', slideRef: 'P15',
          desc: '切至「实验报告数据表」，点击「逐差法验算」与「核对声速数据」，对比 15°C 理论声速 340.43 m/s 计算相对误差 δ！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '逐差法波长 λ 与声速 v 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '空气中声速的测量', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `声速测量演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#osc-chassis', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.genPower) await demo._clickEl('#snd-pwr-btn', runId, null, 700);
          demo._setNarration('已开启 38.000 kHz 超声波信号源，示波器 CH2 呈现稳定的超声波接收正弦波！', 0.9);
          await demo._sleep(1000, runId);
        } else if (idx === 1) {
          state.genPower = true;
          document.getElementById('snd-mode-stand')?.click();
          const ph = getPhysics();
          demo._setNarration('单向缓慢增大位移 L——注意看示波器 CH2 正弦波幅度周期性忽大忽小，每隔 λ/2 ≈ 4.48mm 达到一次极大值！', 0.5);
          for (let k = 0; k < 4; k++) {
            const target = 22.40 + k * ph.halfLambdaMm;
            const steps = 12;
            const start = state.posMm;
            for (let s = 1; s <= steps; s++) {
              state.posMm = +(start + (target - start) * (s / steps)).toFixed(2);
              syncUI(); drawDrumCanvas(); notifyChange();
              await demo._sleep(70, runId);
            }
            demo._setNarration(`★ 找到第 ${k + 1} 个极大值位置 L${k + 1} = ${(state.posMm / 10).toFixed(3)} cm！`, 0.25 + k * 0.22);
            document.getElementById('snd-record-cur')?.click();
            await demo._sleep(750, runId);
          }
        } else if (idx === 2) {
          state.genPower = true;
          document.getElementById('snd-mode-phase')?.click();
          const ph = getPhysics();
          demo._setNarration('已切至 X-Y 相位法！缓慢移动 S2，看李萨如椭圆在 45° 斜线 ↔ 椭圆 ↔ 135° 斜线之间周期变化！', 0.5);
          state.posMm = 20.0;
          for (let k = 0; k < 3; k++) {
            const target = 22.40 + k * ph.halfLambdaMm;
            const start = state.posMm;
            for (let s = 1; s <= 14; s++) {
              state.posMm = +(start + (target - start) * (s / 14)).toFixed(2);
              syncUI(); drawDrumCanvas(); notifyChange();
              await demo._sleep(80, runId);
            }
            demo._setNarration(`★ 图形变为 ${k % 2 === 0 ? '45°' : '135°'} 斜直线！记下 L${k + 1} = ${(state.posMm / 10).toFixed(3)} cm`, 0.3 + k * 0.28);
            document.getElementById('snd-record-cur')?.click();
            await demo._sleep(850, runId);
          }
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
      usesOscilloscope: true,
      oscAdapter,
      mount,
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; },
      tick() { if (state.genPower) drawDrumCanvas(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.genPower = false; state.freqKHz = 38.0; state.posMm = 20.0; state.method = 'standing';
        state.recordedStanding = 0; state.recordedPhase = 0; state.reportPassed = false;
        syncUI(); drawDrumCanvas();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p2: { cls: state.genPower ? 'ok' : '', text: state.genPower ? `超声源：${state.freqKHz.toFixed(3)} kHz (${state.method === 'phase' ? '相位法' : '驻波法'})` : '超声源：关机' },
          p3: { cls: 'ok', text: `鼓轮位置：${(state.posMm / 10).toFixed(3)} cm` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
