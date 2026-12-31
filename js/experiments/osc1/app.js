/* ==========================================================================
   苏州大学物理虚拟实验室 · 统一主控制器
   无缝整合：《示波器的使用（一）》 & 《示波器的使用（二）》于同一网页一键切换
   ========================================================================== */
(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    if (global.SudaLab) global.SudaLab.initTooltip();

    let currentExp = 'oscilloscope-1'; // 'oscilloscope-1' | 'oscilloscope-2' | plugin id
    let activePlugin = null;
    let isGuidedMode = true;

    // Populate categorized 36-experiment selector dropdown
    const expSel = document.getElementById('exp-select');
    if (expSel && global.SudaLab) {
      const cats = global.SudaLab.registry.categories.filter((c) => c.id !== 'all');
      expSel.innerHTML = cats.map((cat) => {
        const list = global.SudaLab.registry.experiments.filter((e) => e.category === cat.id);
        return `<optgroup label="${cat.name}">${list.map((e) =>
          `<option value="${e.id}" ${e.status !== 'ready' ? 'disabled' : ''}>${e.status === 'ready' ? '● ' : '○ '}${e.title}</option>`
        ).join('')}</optgroup>`;
      }).join('');
    }

    const stageEl = document.getElementById('bench-stage');
    const cableSvg = document.getElementById('cable-overlay');
    const crtCanvas = document.getElementById('crt-canvas');
    const dfCanvas = document.getElementById('df-meter-canvas');
    const dfZoomCanvas = document.getElementById('df-zoom-canvas');

    let osc, sig, df, cables, guide, report, demo;
    let sdg, rc, guide2, report2, demo2;
    let lastStatusSync = 0;

    // Experiment 2 wiring state
    const exp2Wiring = {
      mode: 'none', // 'none' | 'rc' | 'rc-wrong' | 'lissajous'
      gnd: true
    };

    // External signal routing adapter for GW GOS-6031 when in Experiment 2
    const exp2ExternalSource = {
      getChannelSpec(chKey) {
        if (exp2Wiring.mode === 'rc') {
          if (!sdg || !sdg.isActiveOutput()) return { active: false, freq: 0, vpp: 0 };
          const phys = rc.getRCPhysics(sdg.freqHz);
          if (chKey === 'ch1') {
            return { active: true, freq: sdg.freqHz, vpp: sdg.vpp, phaseLeadRad: 0 };
          }
          if (chKey === 'ch2') {
            return {
              active: !phys.openCircuit && !phys.zeroR,
              freq: sdg.freqHz,
              vpp: sdg.vpp * phys.gain,
              phaseLeadRad: phys.phaseLeadRad
            };
          }
        } else if (exp2Wiring.mode === 'rc-wrong') {
          if (!sdg || !sdg.isActiveOutput()) return { active: false, freq: 0, vpp: 0 };
          return { active: true, freq: sdg.freqHz, vpp: sdg.vpp, phaseLeadRad: 0 };
        } else if (exp2Wiring.mode === 'lissajous') {
          if (chKey === 'ch1') {
            if (!sdg || !sdg.isActiveOutput()) return { active: false, freq: 0, vpp: 0 };
            return { active: true, freq: sdg.freqHz, vpp: sdg.vpp, phaseLeadRad: 0 };
          }
          if (chKey === 'ch2') {
            const s1 = sig.getSpec('S1');
            if (!sig.power || !s1) return { active: false, freq: 0, vpp: 0 };
            return { active: true, freq: 50.0, vpp: s1.vpp, phaseLeadRad: 0 };
          }
        }
        return { active: false, freq: 0, vpp: 0 };
      },

      sampleChannel(chKey, tSec) {
        let v = 0;
        if (exp2Wiring.mode === 'rc') {
          if (sdg && sdg.isActiveOutput()) {
            const phys = rc.getRCPhysics(sdg.freqHz);
            if (chKey === 'ch1') {
              v = sdg.sampleAt(tSec);
            } else if (chKey === 'ch2' && !phys.openCircuit && !phys.zeroR) {
              const amp = (sdg.vpp / 2) * phys.gain;
              v = amp * Math.sin(2 * Math.PI * sdg.freqHz * tSec + phys.phaseLeadRad);
            }
          }
        } else if (exp2Wiring.mode === 'rc-wrong') {
          if (sdg && sdg.isActiveOutput()) v = sdg.sampleAt(tSec);
        } else if (exp2Wiring.mode === 'lissajous') {
          if (chKey === 'ch1' && sdg && sdg.isActiveOutput()) {
            v = sdg.sampleAt(tSec);
          } else if (chKey === 'ch2' && sig.power) {
            const s1 = sig.getSpec('S1');
            if (s1) v = (s1.vpp / 2) * Math.sin(2 * Math.PI * 50.0 * tSec);
          }
        }

        // Slide 20 Caution #2: poor ground introduces 50Hz distortion
        if (!exp2Wiring.gnd && exp2Wiring.mode !== 'none') {
          const hum = 1.25 * Math.sin(2 * Math.PI * 50 * tSec + 0.8) + 0.45 * Math.sin(2 * Math.PI * 150 * tSec);
          v = v * 0.72 + hum;
        }
        return v;
      }
    };

    function syncSig2MirrorUI() {
      const sw2 = document.getElementById('sig2-power-switch');
      const lamp2 = document.getElementById('sig2-power-lamp');
      if (sw2) sw2.classList.toggle('on', sig.power);
      if (lamp2) lamp2.classList.toggle('on', sig.power);
    }

    function setExp2Wiring(mode) {
      exp2Wiring.mode = mode;
      if (mode === 'none') exp2Wiring.gnd = true;
      if (global.SudaLab) {
        global.SudaLab.playClick('toggle');
        const names = {
          rc: '已连接 RC 相位差电路（CH1 测总电压 U，CH2 测电阻电压 U_R）',
          'rc-wrong': '已演示错误接线：CH1 与 CH2 同时接在总电压 U 上（两波形将无相位差！）',
          lissajous: '已连接李萨如测频电路（CH1 接 SDG1010 fx，CH2 接信号源 S1 50Hz fy）',
          none: '已拔除实验二全部连线'
        };
        if (names[mode]) global.SudaLab.showToast(names[mode]);
      }
      handleSystemChange();
    }

    function renderExp2Cables() {
      if (!cableSvg || !stageEl) return;
      const stageRect = stageEl.getBoundingClientRect();
      cableSvg.setAttribute('viewBox', `0 0 ${Math.max(1, stageRect.width)} ${Math.max(1, stageRect.height)}`);

      const getPt = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return null;
        return { x: r.left - stageRect.left + r.width / 2, y: r.top - stageRect.top + r.height / 2 };
      };

      const drawCord = (p1, p2, color, droop = 38, width = 3.4) => {
        if (!p1 || !p2) return '';
        const mx = (p1.x + p2.x) / 2;
        const my = Math.max(p1.y, p2.y) + droop;
        return (
          `<path d="M ${p1.x} ${p1.y} Q ${mx} ${my + 5} ${p2.x} ${p2.y}" fill="none" stroke="rgba(0,0,0,0.42)" stroke-width="${width + 2}" stroke-linecap="round"/>` +
          `<path d="M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>` +
          `<circle cx="${p1.x}" cy="${p1.y}" r="5" fill="${color}" stroke="#f8fafc" stroke-width="1.3"/>` +
          `<circle cx="${p2.x}" cy="${p2.y}" r="5" fill="${color}" stroke="#f8fafc" stroke-width="1.3"/>`
        );
      };

      const parts = [];
      const pCh1 = getPt('[data-wire-port="ch1"]');
      const pCh2 = getPt('[data-wire-port="ch2"]');
      const pSdg = getPt('[data-exp2-port="sdg-ch1"]');
      const pC1 = getPt('[data-exp2-port="c-in"]');
      const pC2 = getPt('[data-exp2-port="c-out"]');
      const pR1 = getPt('[data-exp2-port="r-in"]');
      const pR2 = getPt('[data-exp2-port="r-out"]');
      const pSigS1 = getPt('[data-exp2-port="sig2-s1"]');
      const pSigGnd = getPt('[data-exp2-port="sig2-gnd"]');

      // Toggle port highlight classes
      document.querySelectorAll('[data-exp2-port]').forEach((el) => el.classList.remove('connected'));
      const markConn = (sel) => { const el = document.querySelector(sel); if (el) el.classList.add('connected'); };

      if (exp2Wiring.mode === 'rc') {
        parts.push(drawCord(pSdg, pCh1, '#ef4444', 36));
        parts.push(drawCord(pSdg, pC1, '#ef4444', 28, 3));
        parts.push(drawCord(pC2, pR1, '#f59e0b', 22, 3));
        parts.push(drawCord(pR1, pCh2, '#3b82f6', 48));
        if (exp2Wiring.gnd) {
          parts.push(drawCord(pR2, pSdg, '#181c22', 42, 2.5));
        }
        ['[data-exp2-port="sdg-ch1"]', '[data-exp2-port="c-in"]', '[data-exp2-port="c-out"]', '[data-exp2-port="r-in"]', '[data-exp2-port="r-out"]'].forEach(markConn);
      } else if (exp2Wiring.mode === 'rc-wrong') {
        parts.push(drawCord(pSdg, pCh1, '#ef4444', 32));
        parts.push(drawCord(pSdg, pCh2, '#3b82f6', 48));
        markConn('[data-exp2-port="sdg-ch1"]');
      } else if (exp2Wiring.mode === 'lissajous') {
        parts.push(drawCord(pSdg, pCh1, '#ef4444', 34));
        parts.push(drawCord(pSigS1, pCh2, '#3b82f6', 44));
        if (exp2Wiring.gnd) {
          parts.push(drawCord(pSigGnd, pCh2, '#181c22', 56, 2.4));
        }
        markConn('[data-exp2-port="sdg-ch1"]');
        markConn('[data-exp2-port="sig2-s1"]');
        if (exp2Wiring.gnd) markConn('[data-exp2-port="sig2-gnd"]');
      }

      cableSvg.innerHTML = parts.join('');
    }

    function renderActiveCables() {
      if (currentExp === 'oscilloscope-1') {
        if (cables) cables.render();
      } else if (currentExp === 'oscilloscope-2') {
        renderExp2Cables();
      } else if (activePlugin && typeof activePlugin.renderCables === 'function') {
        activePlugin.renderCables(cableSvg, stageEl);
      } else if (cableSvg) {
        cableSvg.innerHTML = '';
      }
    }

    function handleSystemChange() {
      syncSig2MirrorUI();
      if (currentExp === 'oscilloscope-1') {
        updateSignalRouting();
      }
      if (osc) osc._computeTrigger(0);
      updateStatusPills();
      updateWiringUI();
      updateExp2WiringUI();
      renderActiveCables();
      if (currentExp === 'oscilloscope-1' && guide) guide.evaluate();
      else if (currentExp === 'oscilloscope-2' && guide2) guide2.evaluate();
      else if (activePlugin && typeof activePlugin.onSystemChange === 'function') activePlugin.onSystemChange();
    }

    // ---- Instantiate ALL Instruments ----
    sig = new global.SignalSource(handleSystemChange);
    cables = new global.CableSystem(stageEl, cableSvg, () => {
      if (currentExp === 'oscilloscope-1' && cables.wires.df.target === 'S4' && sig.power) {
        df.triggerDcKick();
        if (global.SudaLab) global.SudaLab.showToast('提示：DF2175A 是交流毫伏表，接直流 S4 仅瞬时摆动后回零');
      }
      handleSystemChange();
    });
    df = new global.DF2175AMeter(dfCanvas, dfZoomCanvas, handleSystemChange);
    osc = new global.GOS6031Oscilloscope(crtCanvas, sig, cables, handleSystemChange);
    sdg = new global.SDG1010Generator(handleSystemChange);
    rc = new global.RCExperimentBench(handleSystemChange);

    // Exp 1 Guide, Report, Animator
    report = new global.Osc1Report({
      osc, sig, df,
      onChange: () => { if (guide) guide.evaluate(); }
    });
    guide = new global.Osc1Guide({
      osc, sig, df, cables, report,
      onStepChange: () => {}
    });
    demo = new global.DemoAnimator({ osc, sig, df, cables, report, guide });
    guide.ctx.demo = demo;

    // Exp 2 Guide, Report, Animator
    report2 = new global.Osc2Report({
      osc, sdg, rc,
      getExp2Wiring: () => exp2Wiring,
      onChange: () => { if (guide2) guide2.evaluate(); }
    });
    guide2 = new global.Osc2Guide({
      osc, sig, sdg, rc,
      getExp2Wiring: () => exp2Wiring,
      setExp2Wiring,
      report2,
      demo,
      onStepChange: () => {}
    });
    demo2 = new global.Osc2DemoRunner(demo, {
      osc, sig, sdg, rc,
      getExp2Wiring: () => exp2Wiring,
      setExp2Wiring,
      guide2,
      onSystemUpdate: handleSystemChange
    });
    guide2.ctx.demo2 = demo2;

    // Mirror power toggle on Exp 2 Signal Source copy
    const sw2 = document.getElementById('sig2-power-switch');
    if (sw2) {
      sw2.addEventListener('click', () => {
        sig.setPower(!sig.power);
        if (global.SudaLab) global.SudaLab.playClick('toggle');
      });
    }

    // ---- 36-Experiment Hub UI, Report Handbook UI & Seamless Experiment Switcher ----
    const catalogUI = global.LabCatalogUI ? new global.LabCatalogUI((id) => switchExperiment(id)) : null;
    const openExportModal = (mdText) => {
      const ta = document.getElementById('export-md-text');
      const modal = document.getElementById('modal-export');
      if (ta) ta.value = mdText;
      if (modal) modal.classList.add('open');
    };
    const handbookUI = global.LabHandbookUI ? new global.LabHandbookUI({
      sidebarEl: document.getElementById('handbook-sidebar-wrap'),
      modalEl: document.getElementById('handbook-modal-wrap'),
      openExport: openExportModal
    }) : null;
    if (handbookUI) handbookUI.setExperiment(currentExp);

    function playFullCourseDemo() {
      const meta = global.SudaLab ? global.SudaLab.getExperimentMeta(currentExp) : null;
      const expTitle = meta ? meta.title : currentExp;
      if (currentExp === 'oscilloscope-1' && guide && demo) {
        const runners = guide.steps.map((step, i) => async () => {
          guide.setActive(i);
          await demo.playStep(i, step.title);
        });
        demo.playSequence(runners, expTitle);
      } else if (currentExp === 'oscilloscope-2' && guide2 && demo2 && demo) {
        const runners = guide2.steps.map((step, i) => async () => {
          guide2.setActive(i);
          await demo2.playStep(i, step.title);
        });
        demo.playSequence(runners, expTitle);
      } else if (global.PluginGuideEngine && global.PluginGuideEngine._current && demo) {
        const pg = global.PluginGuideEngine._current;
        const runners = pg.steps.map((step, i) => async () => {
          pg.setActive(i);
          if (pg.onStepDemo) await pg.onStepDemo(i, step.title);
        });
        demo.playSequence(runners, expTitle);
      } else if (global.SudaLab) {
        global.SudaLab.showToast('当前实验未加载引导步骤');
      }
    }

    function switchExperiment(expId) {
      const meta = global.SudaLab ? global.SudaLab.getExperimentMeta(expId) : null;
      if (!meta || meta.status !== 'ready') return;
      if (demo) demo.stop();

      // Unmount previous plugin cleanly
      if (activePlugin && typeof activePlugin.unmount === 'function') {
        activePlugin.unmount();
      }
      if (global.PluginGuideEngine) global.PluginGuideEngine._current = null;
      activePlugin = null;
      currentExp = expId;

      const isPlugin = (expId !== 'oscilloscope-1' && expId !== 'oscilloscope-2');
      document.body.classList.toggle('exp-1', expId === 'oscilloscope-1');
      document.body.classList.toggle('exp-2', expId === 'oscilloscope-2');
      document.body.classList.toggle('exp-plugin', isPlugin);
      document.body.classList.remove('hide-shared-osc');

      if (expSel) expSel.value = expId;
      if (catalogUI) catalogUI.setCurrentExp(expId);
      if (handbookUI) handbookUI.setExperiment(expId);

      osc.showLissajousTangents = false;
      if (expId === 'oscilloscope-1') {
        osc.externalSource = null;
        document.title = '苏州大学物理虚拟实验室 · 示波器的使用（一）';
      } else if (expId === 'oscilloscope-2') {
        osc.externalSource = exp2ExternalSource;
        document.title = '苏州大学物理虚拟实验室 · 示波器的使用（二）';
      } else {
        const factory = global.SudaLab.getPlugin(expId);
        if (factory) {
          activePlugin = factory({
            osc, demo,
            stageEl: document.getElementById('plugin-stage'),
            guideTitleEl: document.getElementById('plugin-guide-title'),
            guideStepsEl: document.getElementById('plugin-guide-steps'),
            guideProgTextEl: document.getElementById('plugin-guide-progress-text'),
            guideProgFillEl: document.getElementById('plugin-guide-progress-fill'),
            reportEl: document.getElementById('plugin-report-wrap'),
            principlesEl: document.getElementById('plugin-principles-wrap'),
            notifyChange: handleSystemChange,
            openExport: (mdText) => {
              const ta = document.getElementById('export-md-text');
              const modal = document.getElementById('modal-export');
              if (ta) ta.value = mdText;
              if (modal) modal.classList.add('open');
            }
          });
          if (activePlugin.usesOscilloscope === false) {
            document.body.classList.add('hide-shared-osc');
            osc.externalSource = null;
          } else {
            osc.externalSource = activePlugin.oscAdapter || null;
          }
          if (typeof activePlugin.mount === 'function') activePlugin.mount();
          if (typeof activePlugin.setGuidedMode === 'function') activePlugin.setGuidedMode(isGuidedMode);
          document.title = `苏州大学物理虚拟实验室 · ${meta.title}`;
        }
      }

      // Sync badge count & spotlight
      const guideBadge = document.getElementById('guide-tab-badge');
      if (guideBadge) {
        if (expId === 'oscilloscope-1') guideBadge.textContent = `${guide.completedSet.size}/${guide.steps.length}`;
        else if (expId === 'oscilloscope-2') guideBadge.textContent = `${guide2.completedSet.size}/${guide2.steps.length}`;
      }

      handleSystemChange();
      setTimeout(() => {
        renderActiveCables();
        if (expId === 'oscilloscope-2') sdg._drawWavePreview();
      }, 60);

      if (global.SudaLab) {
        global.SudaLab.playClick('key');
        global.SudaLab.showToast(`已切换至【${meta.title}】`);
      }
    }

    if (expSel) {
      expSel.addEventListener('change', () => switchExperiment(expSel.value));
    }

    function updateSignalRouting() {
      const dfWire = cables.wires.df;
      const vrms = dfWire.target ? sig.getAcRms(dfWire.target, dfWire) : 0;
      df.updateInput(vrms);
    }

    function updateStatusPills() {
      const setPill = (id, stateClass, text) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.className = `status-pill ${stateClass}`;
        el.querySelector('.pill-txt').textContent = text;
      };

      // 1. Oscilloscope power & sync
      if (!osc.state.power) {
        setPill('pill-osc', '', '示波器：关机');
      } else if (osc.state.horiz.xyMode) {
        setPill('pill-osc', 'ok', '示波器：X-Y 李萨如模式');
      } else if (osc.isTriggered) {
        setPill('pill-osc', 'ok', `示波器：已同步 (${osc.state.trigger.source})`);
      } else {
        setPill('pill-osc', 'warn', '示波器：自由扫描 / 未触发');
      }

      const banner = document.getElementById('caution-banner');
      const bannerTxt = document.getElementById('caution-text');

      if (currentExp === 'oscilloscope-1') {
        const w1 = cables.wires.ch1;
        const wdf = cables.wires.df;
        const hasNoGnd = (w1.target && w1.target !== 'CAL' && !w1.gnd) || (wdf.target && !wdf.gnd);
        const hasReverse = (w1.target && w1.reversed) || (wdf.target && wdf.reversed);

        if (hasReverse) setPill('pill-wire', 'danger', '接线：极性反接！');
        else if (hasNoGnd) setPill('pill-wire', 'warn', '接线：接地夹未接 GND');
        else if (w1.target || wdf.target || cables.wires.ch2.target) {
          const parts = [];
          if (w1.target) parts.push(`${w1.target}→CH1`);
          if (cables.wires.ch2.target) parts.push(`${cables.wires.ch2.target}→CH2`);
          if (wdf.target) parts.push(`${wdf.target}→毫伏表`);
          setPill('pill-wire', 'ok', `接线：${parts.join(' / ')}`);
        } else {
          setPill('pill-wire', '', '接线：未连线');
        }

        const dfSt = df.getStatus();
        if (!dfSt.power) setPill('pill-df', '', 'DF2175A：关机');
        else if (dfSt.overload) setPill('pill-df', 'danger', `DF2175A：超量程 (${dfSt.rangeLabel})！`);
        else if (dfSt.inGoodZone) setPill('pill-df', 'ok', `DF2175A：${dfSt.rangeLabel} 档（>1/2 最佳读数区）`);
        else setPill('pill-df', 'warn', `DF2175A：${dfSt.rangeLabel} 档（指针 < 1/2）`);

        if (banner && bannerTxt) {
          if (dfSt.overload) {
            banner.className = 'caution-banner visible';
            bannerTxt.textContent = '⚠ 有效值电压表过载警告：输入电压超过当前量程，请立即向右（顺时针）调高 DF2175A 量程以免损坏表头指针！';
          } else if (osc.xyBurnWarning) {
            banner.className = 'caution-banner visible';
            bannerTxt.textContent = '⚠ 注意事项 3：电子束正长时间高亮度轰击荧光屏固定点，可能烧坏荧光粉！请调低 INTEN 亮度或退出 X-Y 模式。';
          } else if (hasReverse) {
            banner.className = 'caution-banner visible';
            bannerTxt.textContent = '⚠ 注意事项 1：检测到测试线正、负极（输出与地）反接！波形与直流极性将倒置，请恢复正常极性。';
          } else if (hasNoGnd && sig.power) {
            banner.className = 'caution-banner visible amber';
            bannerTxt.textContent = '⚠ 注意事项 2：黑色接地夹未接 GND，线路接地不良已引入工频干扰导致波形严重失真！';
          } else {
            banner.className = 'caution-banner';
          }
        }
      } else if (currentExp === 'oscilloscope-2') {
        // Experiment 2 Status Pills & Cautions (Slide 20!)
        const modeMap = {
          none: ['', '实验二电路：未连线'],
          rc: [exp2Wiring.gnd ? 'ok' : 'warn', exp2Wiring.gnd ? '电路：RC 串联 (CH1=U, CH2=U_R)' : '电路：RC 接地不良！'],
          'rc-wrong': ['danger', '电路：CH1/CH2 同接 U（无相位差！）'],
          lissajous: [exp2Wiring.gnd ? 'ok' : 'warn', '电路：李萨如 (CH1=SDG1010, CH2=S1 50Hz)']
        };
        const [mCls, mTxt] = modeMap[exp2Wiring.mode] || ['', '未连线'];
        setPill('pill-wire', mCls, mTxt);

        if (!sdg.power) {
          setPill('pill-df', '', 'SDG1010：关机');
        } else if (sdg.outputCh1) {
          setPill('pill-df', 'ok', `SDG1010：${sdg.freqHz}Hz ${sdg.waveform} [ON] · R=${rc.getR().toFixed(0)}Ω C=${rc.getC_uF().toFixed(3)}μF`);
        } else {
          setPill('pill-df', 'warn', `SDG1010：${sdg.freqHz}Hz [Output 未开]`);
        }

        if (banner && bannerTxt) {
          if (exp2Wiring.mode === 'rc-wrong') {
            banner.className = 'caution-banner visible';
            bannerTxt.textContent = '⚠ 课件注意事项 3：屏幕两正弦信号无相位差！这是因为 CH1 与 CH2 接在同一节点上，请将 CH2 改接至电阻箱两端测 U_R。';
          } else if (exp2Wiring.mode === 'rc' && sdg.isActiveOutput() && rc.getR() <= 0) {
            banner.className = 'caution-banner visible amber';
            bannerTxt.textContent = '⚠ 课件注意事项 3：当前电阻箱置于 0 Ω 档，导致 U_R = 0 无法观察相位差！请将电阻箱调至 200 / 500 / 1000 Ω。';
          } else if (!exp2Wiring.gnd && exp2Wiring.mode !== 'none') {
            banner.className = 'caution-banner visible amber';
            bannerTxt.textContent = '⚠ 课件注意事项 2：测试线接地不良已引入工频干扰导致波形失真，请重新接好 GND 接地夹！';
          } else if (osc.xyBurnWarning) {
            banner.className = 'caution-banner visible';
            bannerTxt.textContent = '⚠ 注意：X-Y 模式下无信号高亮度静止光点易烧坏荧光屏，请接入信号或调低亮度！';
          } else {
            banner.className = 'caution-banner';
          }
        }
      } else if (activePlugin) {
        const pills = typeof activePlugin.getStatusPills === 'function' ? activePlugin.getStatusPills() : null;
        if (pills) {
          if (pills.p1) setPill('pill-osc', pills.p1.cls || '', pills.p1.text);
          if (pills.p2) setPill('pill-wire', pills.p2.cls || '', pills.p2.text);
          if (pills.p3) setPill('pill-df', pills.p3.cls || '', pills.p3.text);
        }
        const caution = typeof activePlugin.getCaution === 'function' ? activePlugin.getCaution() : null;
        if (banner && bannerTxt) {
          if (caution && caution.text) {
            banner.className = `caution-banner visible ${caution.amber ? 'amber' : ''}`;
            bannerTxt.textContent = caution.text;
          } else {
            banner.className = 'caution-banner';
          }
        }
      }
    }

    function updateWiringUI() {
      const w1 = cables.wires.ch1;
      const wdf = cables.wires.df;
      const setAct = (id, cond) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', !!cond);
      };
      setAct('wire-s1-ch1', w1.target === 'S1' && !wdf.target);
      setAct('wire-s4-ch1', w1.target === 'S4' && !wdf.target);
      setAct('wire-s1-df', wdf.target === 'S1' && !w1.target);
      setAct('wire-cal-ch1', w1.target === 'CAL');

      const gndBtn = document.getElementById('wire-fault-gnd');
      const revBtn = document.getElementById('wire-fault-rev');
      const activeW = w1.target ? w1 : (wdf.target ? wdf : null);
      if (gndBtn) gndBtn.classList.toggle('active', !!(activeW && !activeW.gnd));
      if (revBtn) revBtn.classList.toggle('active', !!(activeW && activeW.reversed));

      const statusLine = document.getElementById('wire-status-line');
      if (statusLine) {
        const items = [];
        if (w1.target) items.push(`CH1 ← ${w1.target}${w1.reversed ? '(反接)' : ''}${w1.gnd ? '+GND' : '(未接地)'}`);
        if (cables.wires.ch2.target) items.push(`CH2 ← ${cables.wires.ch2.target}`);
        if (wdf.target) items.push(`DF2175A ← ${wdf.target}${wdf.gnd ? '+GND' : '(未接地)'}`);
        statusLine.textContent = items.length ? `当前连接：${items.join('  |  ')}` : '点击任意 BNC 接口与信号端即可手动插线，或使用上方快捷接线';
      }
    }

    function updateExp2WiringUI() {
      const setAct = (id, cond) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', !!cond);
      };
      setAct('wire2-rc', exp2Wiring.mode === 'rc');
      setAct('wire2-lissajous', exp2Wiring.mode === 'lissajous');
      setAct('wire2-rc-wrong', exp2Wiring.mode === 'rc-wrong');
      setAct('wire2-fault-gnd', !exp2Wiring.gnd);

      const tanBtn = document.getElementById('btn-toggle-tangents');
      if (tanBtn) {
        tanBtn.classList.toggle('active', osc.showLissajousTangents);
        tanBtn.textContent = osc.showLissajousTangents ? '📐 红切线计数：开' : '📐 红切线计数：关';
      }

      const st = document.getElementById('wire2-status-line');
      if (st) {
        if (exp2Wiring.mode === 'rc') {
          const phys = rc.getRCPhysics(sdg.freqHz);
          st.textContent = `RC 串联回路：SDG1010 (${sdg.freqHz}Hz) → C(${rc.getC_uF().toFixed(3)}μF) + R(${rc.getR().toFixed(1)}Ω)  |  理论相位差 φ ≈ ${phys.phaseDeg.toFixed(1)}° (Δt ≈ ${phys.dtMs.toFixed(3)}ms)`;
        } else if (exp2Wiring.mode === 'lissajous') {
          st.textContent = `李萨如测频电路：CH1(X) ← SDG1010 (${sdg.freqHz}Hz)  |  CH2(Y) ← 信号源 S1 (50.0Hz)`;
        } else if (exp2Wiring.mode === 'rc-wrong') {
          st.textContent = '⚠ 演示接错：CH1 与 CH2 均直接连在 SDG1010 输出端（两路信号完全同相）';
        } else {
          st.textContent = '请选择上方「RC 相位差接线」或「李萨如测频接线」开始实验二';
        }
      }
    }

    // Exp 1 wiring presets
    document.querySelectorAll('[data-wire-preset]').forEach((btn) => {
      btn.addEventListener('click', () => cables.applyPreset(btn.getAttribute('data-wire-preset')));
    });
    const gndFaultBtn = document.getElementById('wire-fault-gnd');
    if (gndFaultBtn) gndFaultBtn.addEventListener('click', () => cables.toggleFault('gnd'));
    const revFaultBtn = document.getElementById('wire-fault-rev');
    if (revFaultBtn) revFaultBtn.addEventListener('click', () => cables.toggleFault('reverse'));

    // Exp 2 wiring presets
    const bindId = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    bindId('wire2-rc', () => setExp2Wiring('rc'));
    bindId('wire2-lissajous', () => setExp2Wiring('lissajous'));
    bindId('wire2-rc-wrong', () => setExp2Wiring(exp2Wiring.mode === 'rc-wrong' ? 'rc' : 'rc-wrong'));
    bindId('wire2-clear', () => setExp2Wiring('none'));
    bindId('wire2-fault-gnd', () => {
      exp2Wiring.gnd = !exp2Wiring.gnd;
      if (global.SudaLab) global.SudaLab.playClick('toggle');
      handleSystemChange();
    });
    bindId('btn-toggle-tangents', () => {
      osc.showLissajousTangents = !osc.showLissajousTangents;
      if (global.SudaLab) {
        global.SudaLab.playClick('key');
        global.SudaLab.showToast(osc.showLissajousTangents ? '已开启李萨如红切线计数辅助（X-Y 模式下可见 Nx / Ny 切点）' : '已关闭红切线辅助');
      }
      handleSystemChange();
    });

    // Mode Switcher (预习引导模式 vs 自由练习模式)
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        isGuidedMode = btn.getAttribute('data-mode') === 'guided';
        guide.setEnabled(isGuidedMode);
        guide2.setEnabled(isGuidedMode);
        if (activePlugin && typeof activePlugin.setGuidedMode === 'function') {
          activePlugin.setGuidedMode(isGuidedMode);
        }
        if (global.SudaLab) {
          global.SudaLab.playClick('key');
          global.SudaLab.showToast(isGuidedMode ? '已切换至【预习引导模式】：实时高亮目标旋钮并逐步核验' : '已切换至【自由练习模式】：关闭旋钮高亮提示，独立闭卷练习');
        }
      });
    });

    // Sidebar Tabs (预习引导 vs 实验报告数据表)
    document.querySelectorAll('.sidebar-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.getAttribute('data-tab');
        document.querySelectorAll('.sidebar-tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        const pane = document.getElementById(`pane-${target}`);
        if (pane) pane.classList.add('active');
        if (global.SudaLab) global.SudaLab.playClick('key');
      });
    });

    // Topbar buttons
    bindId('btn-random-bench', () => {
      const btn = document.getElementById('btn-random-bench');
      if (sig.benchMode === 'standard') {
        sig.randomizeBench();
        report.clear();
        btn.textContent = '恢复标准参数';
        if (global.SudaLab) global.SudaLab.showToast('已生成全新未知 S1/S4 信号参数，快用仪器重新测量吧！');
      } else {
        sig.restoreStandardBench();
        report.clear();
        btn.textContent = '随机换题自测';
        if (global.SudaLab) global.SudaLab.showToast('已恢复为苏州大学课件标准参数台');
      }
    });

    bindId('btn-reset-lab', () => {
      if (demo) demo.stop();
      osc.reset();
      sig.setPower(false);
      if (currentExp === 'oscilloscope-1') {
        df.setPower(false);
        df.setRangeIdx(11);
        cables.applyPreset('clear');
        report.clear();
        guide.resetProgress();
      } else if (currentExp === 'oscilloscope-2') {
        sdg.reset();
        rc.reset();
        exp2Wiring.mode = 'none';
        exp2Wiring.gnd = true;
        osc.showLissajousTangents = false;
        report2.clear();
        guide2.resetProgress();
        handleSystemChange();
      } else if (activePlugin && typeof activePlugin.reset === 'function') {
        activePlugin.reset();
        handleSystemChange();
      }
      if (global.SudaLab) global.SudaLab.showToast('当前实验台器材与数据表已全部重置');
    });

    bindId('btn-toggle-cn', () => {
      const btn = document.getElementById('btn-toggle-cn');
      const on = document.body.classList.toggle('show-cn-labels');
      btn.textContent = on ? '中文标注：开' : '中文标注：关';
      btn.classList.toggle('btn-primary', on);
      if (global.SudaLab) {
        global.SudaLab.playClick('key');
        global.SudaLab.showToast(on ? '已开启面板中文对照标注浮层' : '已还原 100% 纯原机丝印面板');
      }
      setTimeout(() => renderActiveCables(), 40);
    });

    bindId('btn-toggle-sound', () => {
      const btn = document.getElementById('btn-toggle-sound');
      if (!global.SudaLab) return;
      const next = !global.SudaLab.isSoundEnabled();
      global.SudaLab.setSoundEnabled(next);
      btn.textContent = next ? '音效：开' : '音效：关';
      if (next) global.SudaLab.playClick('key');
    });

    // Modals & Full-Course Demo Playback
    const openModal = (id) => { const m = document.getElementById(id); if (m) m.classList.add('open'); };
    const closeAllModals = () => document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
    bindId('btn-play-all-demo', playFullCourseDemo);
    bindId('btn-guide-play-all', playFullCourseDemo);
    bindId('btn-open-principles', () => {
      if (handbookUI) handbookUI.render();
      openModal('modal-principles');
    });
    bindId('df-canvas-wrap', () => {
      openModal('modal-df-zoom');
      setTimeout(() => df.render(dfZoomCanvas), 30);
    });
    document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeAllModals));
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => { if (e.target === bd) closeAllModals(); });
    });

    bindId('btn-copy-md', () => {
      const ta = document.getElementById('export-md-text');
      if (!ta) return;
      ta.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ta.value).then(() => {
          if (global.SudaLab) global.SudaLab.showToast('已复制 Markdown 实验记录到剪贴板！');
        });
      } else {
        document.execCommand('copy');
        if (global.SudaLab) global.SudaLab.showToast('已复制 Markdown 实验记录！');
      }
    });

    window.addEventListener('resize', () => renderActiveCables());
    window.addEventListener('scroll', () => renderActiveCables(), { passive: true });

    // Initial sync
    handleSystemChange();
    setTimeout(() => renderActiveCables(), 80);

    // Main 60FPS Simulation & Render Loop
    let prevTime = performance.now();
    function tick(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      if (!document.body.classList.contains('hide-shared-osc')) {
        osc.stepAndRender(dt);
      }
      if (activePlugin && typeof activePlugin.tick === 'function') {
        activePlugin.tick(dt);
      }
      if (currentExp === 'oscilloscope-1') {
        df.stepPhysics(dt);
        df.render(dfCanvas);
        const zoomModal = document.getElementById('modal-df-zoom');
        if (zoomModal && zoomModal.classList.contains('open')) {
          df.render(dfZoomCanvas);
          const zInfo = document.getElementById('df-zoom-info');
          if (zInfo) {
            const st = df.getStatus();
            zInfo.textContent = `当前量程：${st.rangeLabel}（${st.scaleType === 10 ? '请读上排 0–10 刻度' : '请读中排 0–3 刻度'}） · 指针偏转 ${Math.round(Math.min(1, st.fraction) * 100)}%`;
          }
        }
      }

      if (now - lastStatusSync > 450) {
        lastStatusSync = now;
        updateStatusPills();
      }

      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
})(window);
