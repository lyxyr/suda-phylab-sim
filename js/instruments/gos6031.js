/* ==========================================================================
   GW INSTEK GOS-6031 (30MHz 读出型模拟示波器) 物理核心与 CRT 荧光屏渲染器
   完全还原苏州大学课件第 14~29 页：
   - 8×10 格刻度 + 中心 0.2 格细刻度
   - INTEN 亮度 / FOCUS 聚焦高斯模糊 / 开机预热渐亮
   - 真实扫描同步与触发系统 (AUTO/NORM, SOURCE, SLOPE, COUPLING, LEVEL)
   - CH1/CH2 (POSITION, VOLTS/DIV 14档, AC/DC, GND, Px10, ALT/CHOP, ADD, INV)
   - HORIZONTAL (POSITION, TIME/DIV 20档, MAG, X-Y)
   - CURSORS (OFF / ΔV / ΔT / 1/ΔT, C1-C2-TRK, VARIABLE COARSE/FINE & 屏上直拖)
   ========================================================================== */
(function (global) {
  'use strict';

  // 14 steps: 20V (CCW) -> 1mV (CW), matching Slide 17
  const VOLTS_DIV_STEPS = [
    { label: '20V',   short: '20V',  volts: 20     },
    { label: '10V',   short: '10V',  volts: 10     },
    { label: '5V',    short: '5V',   volts: 5      },
    { label: '2V',    short: '2V',   volts: 2      },
    { label: '1V',    short: '1V',   volts: 1      },
    { label: '0.5V',  short: '.5V',  volts: 0.5    },
    { label: '0.2V',  short: '.2V',  volts: 0.2    },
    { label: '0.1V',  short: '.1V',  volts: 0.1    },
    { label: '50mV',  short: '50mV', volts: 0.05   },
    { label: '20mV',  short: '20mV', volts: 0.02   },
    { label: '10mV',  short: '10mV', volts: 0.01   },
    { label: '5mV',   short: '5mV',  volts: 0.005  },
    { label: '2mV',   short: '2mV',  volts: 0.002  },
    { label: '1mV',   short: '1mV',  volts: 0.001  }
  ];

  // 20 steps: 0.5s (CCW) -> 0.2μs (CW), matching Slide 18
  const TIME_DIV_STEPS = [
    { label: '0.5s',  short: '.5s',   sec: 0.5      },
    { label: '0.2s',  short: '.2s',   sec: 0.2      },
    { label: '0.1s',  short: '.1s',   sec: 0.1      },
    { label: '50ms',  short: '50ms',  sec: 0.05     },
    { label: '20ms',  short: '20ms',  sec: 0.02     },
    { label: '10ms',  short: '10ms',  sec: 0.01     },
    { label: '5ms',   short: '5ms',   sec: 0.005    },
    { label: '2ms',   short: '2ms',   sec: 0.002    },
    { label: '1ms',   short: '1ms',   sec: 0.001    },
    { label: '500μs', short: '500μs', sec: 500e-6   },
    { label: '200μs', short: '200μs', sec: 200e-6   },
    { label: '100μs', short: '100μs', sec: 100e-6   },
    { label: '50μs',  short: '50μs',  sec: 50e-6    },
    { label: '20μs',  short: '20μs',  sec: 20e-6    },
    { label: '10μs',  short: '10μs',  sec: 10e-6    },
    { label: '5μs',   short: '5μs',   sec: 5e-6     },
    { label: '2μs',   short: '2μs',   sec: 2e-6     },
    { label: '1μs',   short: '1μs',   sec: 1e-6     },
    { label: '0.5μs', short: '.5μs',  sec: 0.5e-6   },
    { label: '0.2μs', short: '.2μs',  sec: 0.2e-6   }
  ];

  const TRIGGER_SOURCES = ['CH1', 'CH2', 'LINE', 'EXT'];
  const TRIGGER_COUPLINGS = ['AC', 'DC', 'HF REJ', 'LF REJ'];
  const CURSOR_MODES = ['OFF', 'DV', 'DT', 'FREQ'];

  class GOS6031Oscilloscope {
    constructor(canvas, signalSource, cableSystem, onStateChange) {
      this.canvas = canvas;
      this.signalSource = signalSource;
      this.cables = cableSystem;
      this.onStateChange = onStateChange || (() => {});

      this.knobs = {};
      this.warmup = 0; // 0..1 CRT filament glow
      this.freeRunPhase = 0;
      this.isTriggered = false;
      this.measuredFreqHz = 0;
      this.xyBurnTimer = 0;
      this.xyBurnWarning = false;
      this.savedSetup = null;
      this.externalSource = null;       // Optional Experiment 2 routing adapter
      this.showLissajousTangents = false; // Optional red tangent guide lines (Slides 9 & 18)
      this.lissajousPhaseTime = 0;

      // Cursor dragging directly on CRT screen
      this._draggingCursor = null;

      // Initial state: deliberately slightly off-center so Step 1 ("置中间位置") is meaningful!
      this.state = this._createInitialState();

      this._initControls();
      this._initCanvasCursorDrag();
      this._syncUI();
    }

    _createInitialState() {
      return {
        power: false,
        inten: 0.22,     // intentionally off-center (Step 1 centers to ~0.5)
        focus: 0.80,     // intentionally defocused (Step 1/2 centers to ~0.5)
        textVisible: true,
        illum: true,

        // Channels
        ch1: {
          enabled: true,
          position: 1.35,   // div offset (-4..+4), Step 1 centers to ~0
          voltsDivIdx: 1,   // 10V/div initially (student will tune to 2V or 1V)
          coupling: 'AC',   // 'AC' | 'DC'
          gnd: false,
          px10: false
        },
        ch2: {
          enabled: false,
          position: -1.1,
          voltsDivIdx: 4,   // 1V/div
          coupling: 'AC',
          gnd: false,
          px10: false,
          inv: false
        },
        vertMode: 'ALT', // 'ALT' | 'CHOP' | 'ADD'

        // Horizontal
        horiz: {
          position: -1.25,  // div offset (-5..+5), Step 1 centers to ~0
          timeDivIdx: 9,    // 500μs initially (too fast for 50Hz; student tunes to 5ms/10ms)
          mag: false,
          magFactor: 5,     // 5 / 10 / 20
          xyMode: false
        },

        // Trigger
        trigger: {
          mode: 'AUTO',     // 'AUTO' | 'NORM'
          source: 'CH2',    // intentionally on CH2 so Step 3 teaches switching SOURCE to CH1!
          slope: '+',       // '+' | '-'
          coupling: 'AC',   // 'AC' | 'DC' | 'HF REJ' | 'LF REJ'
          level: 2.8,       // div offset (-4..+4), intentionally high so student adjusts LEVEL
          holdoff: 0
        },

        // Cursors
        cursors: {
          mode: 'OFF',      // 'OFF' | 'DV' | 'DT' | 'FREQ'
          active: 'C1',     // 'C1' | 'C2' | 'TRK'
          fine: false,
          v1Div: -1.0,      // vertical div position (-4..+4, 0=center)
          v2Div: 1.0,
          t1Div: -2.0,      // horizontal div position (-5..+5, 0=center)
          t2Div: 2.0
        }
      };
    }

    reset() {
      this.state = this._createInitialState();
      this.warmup = 0;
      this.xyBurnTimer = 0;
      this.xyBurnWarning = false;
      this._syncKnobsFromState();
      this._syncUI();
      this.onStateChange();
    }

    centerAllAnalogKnobs() {
      this.state.inten = 0.56;
      this.state.focus = 0.50;
      this.state.ch1.position = 0;
      this.state.ch2.position = 0;
      this.state.horiz.position = 0;
      this.state.trigger.level = 0;
      this._syncKnobsFromState();
      this._syncUI();
      this.onStateChange();
    }

    getCh1VoltsDiv() {
      const base = VOLTS_DIV_STEPS[this.state.ch1.voltsDivIdx].volts;
      return this.state.ch1.px10 ? base * 10 : base;
    }

    getCh2VoltsDiv() {
      const base = VOLTS_DIV_STEPS[this.state.ch2.voltsDivIdx].volts;
      return this.state.ch2.px10 ? base * 10 : base;
    }

    getTimeDiv() {
      const base = TIME_DIV_STEPS[this.state.horiz.timeDivIdx].sec;
      return this.state.horiz.mag ? base / (this.state.horiz.magFactor || 5) : base;
    }

    getCursorReadings() {
      const c = this.state.cursors;
      const vDiv = this.getCh1VoltsDiv();
      const tDiv = this.getTimeDiv();
      const dV = Math.abs(c.v2Div - c.v1Div) * vDiv;
      const dT = Math.abs(c.t2Div - c.t1Div) * tDiv;
      const invDT = dT > 1e-9 ? (1 / dT) : 0;
      return {
        mode: c.mode,
        active: c.active,
        v1Div: c.v1Div,
        v2Div: c.v2Div,
        t1Div: c.t1Div,
        t2Div: c.t2Div,
        dV,
        dT,
        invDT
      };
    }

    _initControls() {
      const s = this.state;
      const bindBtn = (id, fn) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('click', () => {
            fn();
            if (global.SudaLab) global.SudaLab.playClick('key');
            this._syncUI();
            this.onStateChange();
          });
        }
      };

      // Power
      const pwrBtn = document.getElementById('osc-power-btn');
      if (pwrBtn) {
        pwrBtn.addEventListener('click', () => {
          s.power = !s.power;
          if (!s.power) {
            this.warmup = 0;
            this.xyBurnTimer = 0;
            this.xyBurnWarning = false;
          }
          if (global.SudaLab) global.SudaLab.playClick('toggle');
          this._syncUI();
          this.onStateChange();
        });
      }

      // Display knobs: INTEN, FOCUS
      this.knobs.inten = new global.RotaryKnob(document.getElementById('knob-inten'), {
        mode: 'continuous', min: 0, max: 1, value: s.inten, centerValue: 0.56, step: 0.04,
        formatTooltip: (v) => `${Math.round(v * 100)}%`,
        onChange: (v) => { s.inten = v; this.onStateChange(); }
      });

      this.knobs.focus = new global.RotaryKnob(document.getElementById('knob-focus'), {
        mode: 'continuous', min: 0, max: 1, value: s.focus, centerValue: 0.5, step: 0.04,
        formatTooltip: (v) => Math.abs(v - 0.5) < 0.08 ? '清晰' : `${Math.round(v * 100)}%`,
        onChange: (v) => { s.focus = v; this.onStateChange(); }
      });

      // VARIABLE cursor encoder
      this.knobs.variable = new global.RotaryKnob(document.getElementById('knob-variable'), {
        mode: 'endless',
        onDelta: (ticks) => {
          this._moveActiveCursor(ticks);
        }
      });

      // Cursor & Setup buttons
      bindBtn('btn-cursor-select', () => {
        const order = ['C1', 'C2', 'TRK'];
        s.cursors.active = order[(order.indexOf(s.cursors.active) + 1) % order.length];
      });

      bindBtn('btn-cursor-mode', () => {
        const idx = CURSOR_MODES.indexOf(s.cursors.mode);
        s.cursors.mode = CURSOR_MODES[(idx + 1) % CURSOR_MODES.length];
      });

      bindBtn('btn-cursor-fine', () => {
        s.cursors.fine = !s.cursors.fine;
      });

      bindBtn('btn-text-illum', () => {
        s.textVisible = !s.textVisible;
      });

      bindBtn('btn-setup-save', () => {
        this.savedSetup = JSON.parse(JSON.stringify(s));
        if (global.SudaLab) global.SudaLab.showToast('已保存当前示波器面板参数至 MEM 1');
      });

      bindBtn('btn-setup-recall', () => {
        if (!this.savedSetup) {
          if (global.SudaLab) global.SudaLab.showToast('MEM 1 尚无已存设置，请先点击 SAVE');
          return;
        }
        const pwr = s.power;
        Object.assign(s, JSON.parse(JSON.stringify(this.savedSetup)));
        s.power = pwr;
        this._syncKnobsFromState();
        if (global.SudaLab) global.SudaLab.showToast('已恢复 MEM 1 示波器设置');
      });

      // CH1
      bindBtn('btn-ch1-on', () => { s.ch1.enabled = !s.ch1.enabled; });
      bindBtn('btn-alt-chop', () => { s.vertMode = s.vertMode === 'ALT' ? 'CHOP' : 'ALT'; });
      bindBtn('btn-ch1-acdc', () => { s.ch1.coupling = s.ch1.coupling === 'AC' ? 'DC' : 'AC'; });
      bindBtn('btn-ch1-gnd', () => { s.ch1.gnd = !s.ch1.gnd; });
      bindBtn('btn-ch1-px10', () => { s.ch1.px10 = !s.ch1.px10; });

      this.knobs.ch1Pos = new global.RotaryKnob(document.getElementById('knob-ch1-pos'), {
        mode: 'continuous', min: -4, max: 4, value: s.ch1.position, centerValue: 0, step: 0.2,
        formatTooltip: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}格`,
        onChange: (v) => { s.ch1.position = v; this.onStateChange(); }
      });

      this.knobs.ch1Volts = new global.RotaryKnob(document.getElementById('knob-ch1-volts'), {
        mode: 'discrete', steps: VOLTS_DIV_STEPS, value: s.ch1.voltsDivIdx,
        minAngle: -140, maxAngle: 140, drawTicks: true,
        onChange: (idx) => { s.ch1.voltsDivIdx = idx; this._syncUI(); this.onStateChange(); }
      });

      // CH2
      bindBtn('btn-ch2-on', () => { s.ch2.enabled = !s.ch2.enabled; });
      bindBtn('btn-ch2-add', () => { s.vertMode = s.vertMode === 'ADD' ? 'ALT' : 'ADD'; });
      bindBtn('btn-ch2-inv', () => { s.ch2.inv = !s.ch2.inv; });
      bindBtn('btn-ch2-acdc', () => { s.ch2.coupling = s.ch2.coupling === 'AC' ? 'DC' : 'AC'; });
      bindBtn('btn-ch2-gnd', () => { s.ch2.gnd = !s.ch2.gnd; });
      bindBtn('btn-ch2-px10', () => { s.ch2.px10 = !s.ch2.px10; });

      this.knobs.ch2Pos = new global.RotaryKnob(document.getElementById('knob-ch2-pos'), {
        mode: 'continuous', min: -4, max: 4, value: s.ch2.position, centerValue: 0, step: 0.2,
        formatTooltip: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}格`,
        onChange: (v) => { s.ch2.position = v; this.onStateChange(); }
      });

      this.knobs.ch2Volts = new global.RotaryKnob(document.getElementById('knob-ch2-volts'), {
        mode: 'discrete', steps: VOLTS_DIV_STEPS, value: s.ch2.voltsDivIdx,
        minAngle: -140, maxAngle: 140, drawTicks: true,
        onChange: (idx) => { s.ch2.voltsDivIdx = idx; this._syncUI(); this.onStateChange(); }
      });

      // HORIZONTAL
      bindBtn('btn-horiz-mag', () => { s.horiz.mag = !s.horiz.mag; });
      bindBtn('btn-horiz-mag-step', () => {
        const factors = [5, 10, 20];
        s.horiz.magFactor = factors[(factors.indexOf(s.horiz.magFactor || 5) + 1) % factors.length];
        if (!s.horiz.mag) s.horiz.mag = true;
      });
      bindBtn('btn-horiz-x1mag', () => { s.horiz.mag = !s.horiz.mag; });
      bindBtn('btn-horiz-xy', () => {
        s.horiz.xyMode = !s.horiz.xyMode;
        this.xyBurnTimer = 0;
        this.xyBurnWarning = false;
      });

      this.knobs.horizPos = new global.RotaryKnob(document.getElementById('knob-horiz-pos'), {
        mode: 'continuous', min: -5, max: 5, value: s.horiz.position, centerValue: 0, step: 0.2,
        formatTooltip: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}格`,
        onChange: (v) => { s.horiz.position = v; this.onStateChange(); }
      });

      this.knobs.timeDiv = new global.RotaryKnob(document.getElementById('knob-time-div'), {
        mode: 'discrete', steps: TIME_DIV_STEPS, value: s.horiz.timeDivIdx,
        minAngle: -148, maxAngle: 148, drawTicks: true,
        onChange: (idx) => { s.horiz.timeDivIdx = idx; this._syncUI(); this.onStateChange(); }
      });

      // TRIGGER
      bindBtn('btn-trig-mode', () => { s.trigger.mode = s.trigger.mode === 'AUTO' ? 'NORM' : 'AUTO'; });
      bindBtn('btn-trig-tv', () => {
        if (global.SudaLab) global.SudaLab.showToast('TV 同步用于视频信号，本实验保持关闭即可');
      });
      bindBtn('btn-trig-source', () => {
        const i = TRIGGER_SOURCES.indexOf(s.trigger.source);
        s.trigger.source = TRIGGER_SOURCES[(i + 1) % TRIGGER_SOURCES.length];
      });
      bindBtn('btn-trig-slope', () => { s.trigger.slope = s.trigger.slope === '+' ? '-' : '+'; });
      bindBtn('btn-trig-coupling', () => {
        const i = TRIGGER_COUPLINGS.indexOf(s.trigger.coupling);
        s.trigger.coupling = TRIGGER_COUPLINGS[(i + 1) % TRIGGER_COUPLINGS.length];
      });

      this.knobs.trigLevel = new global.RotaryKnob(document.getElementById('knob-trig-level'), {
        mode: 'continuous', min: -4, max: 4, value: s.trigger.level, centerValue: 0, step: 0.2,
        formatTooltip: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}格`,
        onChange: (v) => { s.trigger.level = v; this.onStateChange(); }
      });

      this.knobs.trigHoldoff = new global.RotaryKnob(document.getElementById('knob-trig-holdoff'), {
        mode: 'continuous', min: 0, max: 1, value: s.trigger.holdoff, centerValue: 0, step: 0.05,
        formatTooltip: (v) => v < 0.05 ? 'MIN' : `${Math.round(v * 100)}%`,
        onChange: (v) => { s.trigger.holdoff = v; this.onStateChange(); }
      });

      // Arrow keyboard shortcut for cursor fine movement
      window.addEventListener('keydown', (e) => {
        if (!s.power || s.cursors.mode === 'OFF') return;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
        if (s.cursors.mode === 'DV' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          this._moveActiveCursor(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
        } else if ((s.cursors.mode === 'DT' || s.cursors.mode === 'FREQ') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          this._moveActiveCursor(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey);
        }
      });
    }

    _moveActiveCursor(ticks, forceFine) {
      const c = this.state.cursors;
      if (!this.state.power || c.mode === 'OFF') return;
      const step = (c.fine || forceFine) ? 0.02 : 0.08;
      const delta = ticks * step;

      if (c.mode === 'DV') {
        if (c.active === 'C1' || c.active === 'TRK') {
          c.v1Div = Math.max(-3.95, Math.min(3.95, c.v1Div + delta));
        }
        if (c.active === 'C2' || c.active === 'TRK') {
          c.v2Div = Math.max(-3.95, Math.min(3.95, c.v2Div + delta));
        }
      } else if (c.mode === 'DT' || c.mode === 'FREQ') {
        if (c.active === 'C1' || c.active === 'TRK') {
          c.t1Div = Math.max(-4.95, Math.min(4.95, c.t1Div + delta));
        }
        if (c.active === 'C2' || c.active === 'TRK') {
          c.t2Div = Math.max(-4.95, Math.min(4.95, c.t2Div + delta));
        }
      }
      this.onStateChange();
    }

    _initCanvasCursorDrag() {
      const c = this.canvas;
      if (!c) return;

      const getDivCoords = (e) => {
        const rect = c.getBoundingClientRect();
        const xFrac = (e.clientX - rect.left) / rect.width;
        const yFrac = (e.clientY - rect.top) / rect.height;
        return {
          xDiv: (xFrac - 0.5) * 10,
          yDiv: (0.5 - yFrac) * 8
        };
      };

      c.addEventListener('pointerdown', (e) => {
        if (!this.state.power || this.state.cursors.mode === 'OFF') return;
        const pos = getDivCoords(e);
        const cur = this.state.cursors;
        if (cur.mode === 'DV') {
          const d1 = Math.abs(pos.yDiv - cur.v1Div);
          const d2 = Math.abs(pos.yDiv - cur.v2Div);
          if (Math.min(d1, d2) < 0.7) {
            this._draggingCursor = d1 <= d2 ? 'C1' : 'C2';
            cur.active = this._draggingCursor;
            c.setPointerCapture(e.pointerId);
            this._syncUI();
          }
        } else if (cur.mode === 'DT' || cur.mode === 'FREQ') {
          const d1 = Math.abs(pos.xDiv - cur.t1Div);
          const d2 = Math.abs(pos.xDiv - cur.t2Div);
          if (Math.min(d1, d2) < 0.75) {
            this._draggingCursor = d1 <= d2 ? 'C1' : 'C2';
            cur.active = this._draggingCursor;
            c.setPointerCapture(e.pointerId);
            this._syncUI();
          }
        }
      });

      c.addEventListener('pointermove', (e) => {
        if (!this._draggingCursor) return;
        const pos = getDivCoords(e);
        const cur = this.state.cursors;
        if (cur.mode === 'DV') {
          const v = Math.max(-3.95, Math.min(3.95, pos.yDiv));
          if (this._draggingCursor === 'C1') cur.v1Div = v;
          else cur.v2Div = v;
        } else {
          const t = Math.max(-4.95, Math.min(4.95, pos.xDiv));
          if (this._draggingCursor === 'C1') cur.t1Div = t;
          else cur.t2Div = t;
        }
        this.onStateChange();
      });

      const stop = () => { this._draggingCursor = null; };
      c.addEventListener('pointerup', stop);
      c.addEventListener('pointercancel', stop);
    }

    _syncKnobsFromState() {
      const s = this.state;
      this.knobs.inten.setValue(s.inten, true);
      this.knobs.focus.setValue(s.focus, true);
      this.knobs.ch1Pos.setValue(s.ch1.position, true);
      this.knobs.ch1Volts.setValue(s.ch1.voltsDivIdx, true);
      this.knobs.ch2Pos.setValue(s.ch2.position, true);
      this.knobs.ch2Volts.setValue(s.ch2.voltsDivIdx, true);
      this.knobs.horizPos.setValue(s.horiz.position, true);
      this.knobs.timeDiv.setValue(s.horiz.timeDivIdx, true);
      this.knobs.trigLevel.setValue(s.trigger.level, true);
      this.knobs.trigHoldoff.setValue(s.trigger.holdoff, true);
    }

    _syncUI() {
      const s = this.state;
      const setCls = (id, cls, cond) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle(cls, !!cond);
      };
      const setTipVal = (id, valText) => {
        const el = document.getElementById(id);
        if (el) el.setAttribute('data-tip-val', valText);
      };

      setCls('osc-power-btn', 'on', s.power);
      setCls('osc-power-led', 'on-green', s.power);

      // Cursors (never overwrite real pill button inner text; update LEDs & live tooltip!)
      const modeNames = { OFF: '关闭 (OFF)', DV: '电压差 (ΔV)', DT: '时间差 (ΔT)', FREQ: '频率 (1/ΔT)' };
      setCls('btn-cursor-mode', 'active', s.power && s.cursors.mode !== 'OFF');
      setTipVal('btn-cursor-mode', `当前模式：${modeNames[s.cursors.mode]}`);
      setCls('btn-cursor-select', 'active', s.power && s.cursors.mode !== 'OFF');
      setTipVal('btn-cursor-select', `当前控制光标：${s.cursors.active}`);
      setCls('btn-cursor-fine', 'active-amber', s.power && s.cursors.fine);
      setCls('led-fine', 'on-amber', s.power && s.cursors.fine);
      setTipVal('btn-cursor-fine', s.cursors.fine ? '当前：FINE 细调' : '当前：COARSE 粗调');
      setCls('btn-text-illum', 'active', s.power && s.textVisible);
      setTipVal('btn-text-illum', s.textVisible ? '屏幕字符：开启' : '屏幕字符：关闭');

      // CH1
      setCls('btn-ch1-on', 'active', s.power && s.ch1.enabled);
      setCls('led-ch1', 'on-green', s.power && s.ch1.enabled);
      setTipVal('btn-ch1-on', s.ch1.enabled ? '当前：开启' : '当前：关闭');
      setTipVal('btn-alt-chop', `当前模式：${s.vertMode}`);
      setCls('btn-ch1-acdc', 'active-amber', s.power && s.ch1.coupling === 'DC');
      setTipVal('btn-ch1-acdc', `当前耦合：${s.ch1.coupling} (${s.ch1.coupling === 'AC' ? '交流 ~' : '直流 ='})`);
      setCls('btn-ch1-gnd', 'active-amber', s.power && s.ch1.gnd);
      setTipVal('btn-ch1-gnd', s.ch1.gnd ? '当前：已内部接地 (0V 基准)' : '当前：未接地（正常输入）');
      setCls('btn-ch1-px10', 'active', s.power && s.ch1.px10);
      setCls('led-ch1-var', 'on-amber', s.power && s.ch1.px10);

      // CH2
      setCls('btn-ch2-on', 'active', s.power && s.ch2.enabled);
      setCls('led-ch2', 'on-green', s.power && s.ch2.enabled);
      setCls('btn-ch2-add', 'active', s.power && s.vertMode === 'ADD');
      setCls('btn-ch2-inv', 'active', s.power && s.ch2.inv);
      setCls('btn-ch2-acdc', 'active-amber', s.power && s.ch2.coupling === 'DC');
      setTipVal('btn-ch2-acdc', `当前耦合：${s.ch2.coupling}`);
      setCls('btn-ch2-gnd', 'active-amber', s.power && s.ch2.gnd);
      setCls('btn-ch2-px10', 'active', s.power && s.ch2.px10);
      setCls('led-ch2-var', 'on-amber', s.power && s.ch2.px10);

      // Horizontal
      setCls('btn-horiz-mag', 'active', s.power && s.horiz.mag);
      setCls('led-mag', 'on-green', s.power && s.horiz.mag);
      setCls('led-time-var', 'on-amber', s.power && s.horiz.mag);
      setTipVal('btn-horiz-mag', s.horiz.mag ? `当前：扩展 ×${s.horiz.magFactor || 5}` : '当前：×1 常规');
      setTipVal('btn-horiz-mag-step', `扩展倍率：×${s.horiz.magFactor || 5}`);
      setCls('btn-horiz-xy', 'active-amber', s.power && s.horiz.xyMode);
      setTipVal('btn-horiz-xy', s.horiz.xyMode ? '当前：X-Y 模式' : '当前：时间扫描模式');

      // Trigger (dual AUTO/NORM rectangular LEDs just like Slide 14!)
      setCls('led-trig-auto', 'on-green', s.power && s.trigger.mode === 'AUTO');
      setCls('led-trig-norm', 'on-amber', s.power && s.trigger.mode === 'NORM');
      setTipVal('btn-trig-mode', `当前扫描模式：${s.trigger.mode}`);
      setCls('btn-trig-source', 'active', s.power && s.trigger.source === 'CH1');
      setTipVal('btn-trig-source', `当前触发源：${s.trigger.source}`);
      setTipVal('btn-trig-slope', s.trigger.slope === '+' ? '当前触发沿：上升沿 (∫)' : '当前触发沿：下降沿 (ʅ)');
      setTipVal('btn-trig-coupling', `当前触发耦合：${s.trigger.coupling}`);
    }

    /**
     * Evaluates trigger lock condition & frequency counter.
     */
    _computeTrigger(dt) {
      const s = this.state;
      const src = s.trigger.source;
      let wire = null;
      let chState = null;

      if (src === 'CH1') { wire = this.cables.wires.ch1; chState = s.ch1; }
      else if (src === 'CH2') { wire = this.cables.wires.ch2; chState = s.ch2; }

      let locked = false;
      let t0 = 0;
      let freqHz = 0;

      if (src === 'LINE') {
        // Internal 50Hz mains line trigger
        const trigV = s.trigger.level * 1.0;
        if (Math.abs(trigV) <= 3.0) {
          locked = true;
          freqHz = 50.0;
          t0 = 0;
        }
      } else if (this.externalSource && (src === 'CH1' || src === 'CH2') && chState && !chState.gnd) {
        const extSpec = this.externalSource.getChannelSpec(src.toLowerCase());
        if (extSpec && extSpec.active && extSpec.freq > 0 && extSpec.vpp > 0) {
          const vDiv = src === 'CH1' ? this.getCh1VoltsDiv() : this.getCh2VoltsDiv();
          const amp = extSpec.vpp / 2;
          const trigV = s.trigger.level * vDiv;
          if (extSpec.vpp / vDiv >= 0.2 && trigV >= -amp * 0.96 && trigV <= amp * 0.96) {
            locked = true;
            freqHz = extSpec.freq;
            const norm = Math.max(-0.999, Math.min(0.999, trigV / amp));
            let phase = Math.asin(norm) - (extSpec.phaseLeadRad || 0);
            if (s.trigger.slope === '-') phase = Math.PI - Math.asin(norm) - (extSpec.phaseLeadRad || 0);
            t0 = phase / (2 * Math.PI * extSpec.freq);
          }
        }
      } else if (wire && wire.target && chState && !chState.gnd) {
        const spec = this.signalSource.getSpec(wire.target);
        if (spec && (spec.type === 'ac' || spec.type === 'square')) {
          const vDiv = src === 'CH1' ? this.getCh1VoltsDiv() : this.getCh2VoltsDiv();
          const amp = spec.vpp / 2;
          const dc = s.trigger.coupling === 'DC' ? (wire.reversed ? -spec.dcOffset : spec.dcOffset) : 0;
          const minV = dc - amp;
          const maxV = dc + amp;
          const trigV = s.trigger.level * vDiv;

          // Needs at least ~0.2 div amplitude and level within [minV, maxV]
          if (spec.vpp / vDiv >= 0.25 && trigV >= minV + amp * 0.04 && trigV <= maxV - amp * 0.04) {
            locked = true;
            freqHz = spec.freq;
            if (spec.type === 'ac') {
              const norm = Math.max(-0.999, Math.min(0.999, (trigV - dc) / amp));
              let phase = Math.asin(norm); // rising crossing in [-pi/2, pi/2]
              if (wire.reversed) phase = Math.PI - phase;
              if (s.trigger.slope === '-') phase = Math.PI - phase;
              t0 = phase / (2 * Math.PI * spec.freq);
            } else {
              // Square wave edge
              t0 = s.trigger.slope === '+' ? 0 : (0.5 / spec.freq);
            }
          }
        }
      }

      this.isTriggered = s.power && locked;
      this.measuredFreqHz = this.isTriggered ? freqHz : 0;

      // Update TRIG'D green LED
      const trigLed = document.getElementById('led-trigd');
      if (trigLed) trigLed.classList.toggle('on-green', this.isTriggered);

      if (!locked) {
        // Unsynchronized rolling sweep speed (Slide 10: Ts ≠ nTy)
        this.freeRunPhase += dt * 4.3;
      }

      return { locked, t0 };
    }

    /**
     * Evaluates a channel voltage in vertical divisions (before position offset).
     */
    _sampleChannelDiv(chKey, tSec) {
      const s = this.state;
      const ch = s[chKey];
      if (ch.gnd) return 0;

      const vDiv = chKey === 'ch1' ? this.getCh1VoltsDiv() : this.getCh2VoltsDiv();
      if (this.externalSource) {
        let v = this.externalSource.sampleChannel(chKey, tSec, ch.coupling);
        if (chKey === 'ch2' && ch.inv) v = -v;
        return v / vDiv;
      }

      const wire = this.cables.wires[chKey];
      if (!wire.target) return 0;

      const spec = this.signalSource.getSpec(wire.target);
      let v = this.signalSource.sampleAt(wire.target, tSec, s.power, wire);

      // AC coupling blocks DC offset
      if (ch.coupling === 'AC' && spec) {
        const dc = wire.reversed ? -spec.dcOffset : spec.dcOffset;
        v -= dc;
      }

      if (chKey === 'ch2' && ch.inv) v = -v;
      return v / vDiv;
    }

    _formatEng(val, unit) {
      const abs = Math.abs(val);
      if (unit === 'V') {
        if (abs >= 10) return `${val.toFixed(1)}V`;
        if (abs >= 1) return `${val.toFixed(2)}V`;
        if (abs >= 0.01) return `${(val * 1000).toFixed(1)}mV`;
        return `${(val * 1000).toFixed(2)}mV`;
      }
      if (unit === 's') {
        if (abs >= 1) return `${val.toFixed(3)}s`;
        if (abs >= 1e-3) return `${(val * 1000).toFixed(2)}ms`;
        return `${(val * 1e6).toFixed(1)}μs`;
      }
      if (unit === 'Hz') {
        if (abs >= 1e6) return `${(val / 1e6).toFixed(4)}MHz`;
        if (abs >= 1e3) return `${(val / 1e3).toFixed(4)}kHz`;
        return `${val.toFixed(2)}Hz`;
      }
      return `${val.toFixed(2)}${unit}`;
    }

    stepAndRender(dt) {
      const s = this.state;
      if (s.power) {
        this.warmup = Math.min(1, this.warmup + dt * 1.45);
      } else {
        this.warmup = Math.max(0, this.warmup - dt * 4.0);
      }

      const trig = this._computeTrigger(dt);
      this.lissajousPhaseTime += dt;

      // Phosphor burn check (Slide 32 Caution #3)
      const hasAnySignal = this.externalSource
        ? (this.externalSource.getChannelSpec('ch1')?.active || this.externalSource.getChannelSpec('ch2')?.active)
        : (this.cables.wires.ch1.target || this.cables.wires.ch2.target);
      const isStaticDot = s.power && s.horiz.xyMode && s.inten > 0.72 && !hasAnySignal;
      if (isStaticDot) {
        this.xyBurnTimer += dt;
        if (this.xyBurnTimer > 3.5) this.xyBurnWarning = true;
      } else {
        this.xyBurnTimer = Math.max(0, this.xyBurnTimer - dt * 2);
        if (this.xyBurnTimer < 0.2) this.xyBurnWarning = false;
      }

      this._drawCRT(trig);
    }

    _drawCRT(trig) {
      const c = this.canvas;
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = c.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const w = Math.round(rect.width * dpr);
      const h = Math.round(rect.height * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }

      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      const W = rect.width;
      const H = rect.height;

      const s = this.state;
      const divW = W / 10;
      const divH = H / 8;
      const cx = W / 2;
      const cy = H / 2;

      // 1. Bluish-teal CRT phosphor glass background
      const bg = ctx.createRadialGradient(cx, cy, H * 0.08, cx, cy, W * 0.72);
      if (this.warmup > 0.02) {
        bg.addColorStop(0, '#1f5a61');
        bg.addColorStop(0.65, '#17454c');
        bg.addColorStop(1, '#0e2d33');
      } else {
        bg.addColorStop(0, '#15383e');
        bg.addColorStop(1, '#0b2024');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // 2. Etched 8x10 Graticule
      ctx.strokeStyle = this.warmup > 0.05 ? 'rgba(180, 238, 232, 0.26)' : 'rgba(160, 200, 200, 0.14)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 10; i++) {
        ctx.beginPath();
        ctx.moveTo(i * divW, 0);
        ctx.lineTo(i * divW, H);
        ctx.stroke();
      }
      for (let j = 1; j < 8; j++) {
        ctx.beginPath();
        ctx.moveTo(0, j * divH);
        ctx.lineTo(W, j * divH);
        ctx.stroke();
      }

      // Center axes with 0.2-div subdivision ticks (5 per div)
      ctx.strokeStyle = this.warmup > 0.05 ? 'rgba(205, 250, 245, 0.42)' : 'rgba(170, 210, 210, 0.2)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(0, cy); ctx.lineTo(W, cy);
      ctx.moveTo(cx, 0); ctx.lineTo(cx, H);
      ctx.stroke();

      const tickLen = 3.5;
      for (let i = 1; i < 50; i++) {
        const x = (i / 50) * W;
        ctx.beginPath();
        ctx.moveTo(x, cy - tickLen);
        ctx.lineTo(x, cy + tickLen);
        ctx.stroke();
      }
      for (let j = 1; j < 40; j++) {
        const y = (j / 40) * H;
        ctx.beginPath();
        ctx.moveTo(cx - tickLen, y);
        ctx.lineTo(cx + tickLen, y);
        ctx.stroke();
      }

      if (this.warmup <= 0.01) {
        ctx.restore();
        return;
      }

      // Brightness & focus parameters
      const intenAlpha = Math.min(1, Math.max(0.06, (s.inten * 1.15) * this.warmup));
      const defocus = Math.abs(s.focus - 0.5) * 2; // 0 = razor sharp, 1 = very blurry
      const blurPx = defocus * 5.2;
      const coreWidth = 1.65 + defocus * 2.8 + Math.max(0, s.inten - 0.78) * 3.5;

      // 3. Draw Traces
      const shouldDrawSweep = s.trigger.mode === 'AUTO' || trig.locked || s.horiz.xyMode;
      if (shouldDrawSweep) {
        ctx.save();
        if (blurPx > 0.25) {
          ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
        }

        const drawBeam = (pts, alphaScale = 1) => {
          if (pts.length < 2) return;
          // Outer phosphor bloom
          ctx.strokeStyle = `rgba(72, 245, 200, ${(intenAlpha * 0.32 * alphaScale).toFixed(3)})`;
          ctx.lineWidth = coreWidth + 5.5;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.beginPath();
          pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]));
          ctx.stroke();

          // Bright aqua-green phosphor core
          ctx.strokeStyle = `rgba(155, 255, 232, ${(intenAlpha * 0.96 * alphaScale).toFixed(3)})`;
          ctx.lineWidth = coreWidth;
          ctx.beginPath();
          pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]));
          ctx.stroke();
        };

        if (s.horiz.xyMode) {
          // High-precision X-Y Mode (CH1 -> X, CH2 -> Y) for Lissajous & Hysteresis Loops!
          const pts = [];
          const extX = this.externalSource ? this.externalSource.getChannelSpec('ch1') : null;
          const extY = this.externalSource ? this.externalSource.getChannelSpec('ch2') : null;

          if (this.externalSource && typeof this.externalSource.getCustomXYPoints === 'function') {
            const customPts = this.externalSource.getCustomXYPoints(s, this.getCh1VoltsDiv(), this.getCh2VoltsDiv());
            if (customPts && customPts.length > 1) {
              customPts.forEach(([xDiv, yDiv]) => {
                pts.push([cx + (xDiv + s.horiz.position) * divW, cy - (yDiv + s.ch2.position) * divH]);
              });
              drawBeam(pts);
            } else {
              const px = cx + s.horiz.position * divW;
              const py = cy - s.ch2.position * divH;
              ctx.fillStyle = `rgba(190, 255, 240, ${intenAlpha})`;
              ctx.beginPath();
              ctx.arc(px, py, 3 + defocus * 3 + s.inten * 2, 0, Math.PI * 2);
              ctx.fill();
            }
            if (typeof this.externalSource.drawCRTOverlay === 'function') {
              ctx.save();
              ctx.filter = 'none';
              this.externalSource.drawCRTOverlay(ctx, { W, H, cx, cy, divW, divH, s, vDivX: this.getCh1VoltsDiv(), vDivY: this.getCh2VoltsDiv() });
              ctx.restore();
            }
          } else {
          const isLissajousActive = !!(extX && extY && extX.active && extY.active && extX.freq > 0 && extY.freq > 0 && s.ch1.enabled && s.ch2.enabled && !s.ch1.gnd && !s.ch2.gnd);

          let minPx = W, maxPx = 0, minPy = H, maxPy = 0;

          if (isLissajousActive) {
            const fx = extX.freq;
            const fy = extY.freq;
            // Use clean base phase ~π/4 when exact rational ratio, slow realistic drift when slightly off
            const ratio = fx / fy;
            const nearestNice = [0.5, 1, 1.5, 2, 2.5, 3, 4].find((r) => Math.abs(ratio - r) < 0.008);
            const driftPhase = nearestNice ? 0.62 : (this.lissajousPhaseTime * 1.15);
            const windowSec = Math.max(0.08, 4 / Math.min(fx, fy));
            const N = 1100;
            const vDivX = this.getCh1VoltsDiv();
            const vDivY = this.getCh2VoltsDiv();
            const ampXDiv = (extX.vpp / 2) / vDivX;
            const ampYDiv = (extY.vpp / 2) / vDivY;
            const invY = s.ch2.inv ? -1 : 1;

            for (let i = 0; i <= N; i++) {
              const t = (i / N) * windowSec;
              const xDiv = ampXDiv * Math.sin(2 * Math.PI * fx * t + driftPhase) + s.horiz.position;
              const yDiv = invY * ampYDiv * Math.sin(2 * Math.PI * fy * t) + s.ch2.position;
              const px = cx + xDiv * divW;
              const py = cy - yDiv * divH;
              if (px < minPx) minPx = px;
              if (px > maxPx) maxPx = px;
              if (py < minPy) minPy = py;
              if (py > maxPy) maxPy = py;
              pts.push([px, py]);
            }
            drawBeam(pts);

            // Optional Red Tangent Lines + Contact Dots for counting Nx & Ny (Slides 9 & 18)
            if (this.showLissajousTangents && nearestNice) {
              ctx.save();
              ctx.filter = 'none';
              ctx.strokeStyle = 'rgba(255, 86, 86, 0.92)';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([6, 4]);
              // Horizontal tangent line along top bound (counts Nx!)
              ctx.beginPath();
              ctx.moveTo(Math.max(8, minPx - 18), minPy);
              ctx.lineTo(Math.min(W - 8, maxPx + 18), minPy);
              // Vertical tangent line along right bound (counts Ny!)
              ctx.moveTo(maxPx, Math.max(8, minPy - 16));
              ctx.lineTo(maxPx, Math.min(H - 8, maxPy + 16));
              ctx.stroke();
              ctx.setLineDash([]);

              // Find exact tangent contact points (local maxima of y -> minPy, and maxima of x -> maxPx)
              const tolY = Math.max(2.5, (maxPy - minPy) * 0.015);
              const tolX = Math.max(2.5, (maxPx - minPx) * 0.015);
              const hContacts = [];
              const vContacts = [];
              pts.forEach(([px, py]) => {
                if (Math.abs(py - minPy) < tolY && !hContacts.some((p) => Math.abs(p[0] - px) < 14)) {
                  hContacts.push([px, minPy]);
                }
                if (Math.abs(px - maxPx) < tolX && !vContacts.some((p) => Math.abs(p[1] - py) < 14)) {
                  vContacts.push([maxPx, py]);
                }
              });

              ctx.fillStyle = '#ffdf4d';
              ctx.strokeStyle = '#d91c1c';
              ctx.lineWidth = 1.6;
              hContacts.concat(vContacts).forEach(([px, py]) => {
                ctx.beginPath();
                ctx.arc(px, py, 4.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              });

              ctx.font = '700 11px "JetBrains Mono", Consolas, monospace';
              ctx.fillStyle = '#ff9999';
              ctx.fillText(`水平切线 Nx=${hContacts.length}`, Math.max(10, minPx), Math.max(16, minPy - 8));
              ctx.fillText(`竖直切线 Ny=${vContacts.length}`, Math.min(W - 115, maxPx + 6), Math.max(28, minPy + 16));
              ctx.restore();
            }
          } else {
            const N = 360;
            for (let i = 0; i <= N; i++) {
              const t = (i / N) * 0.04;
              const xDiv = (s.ch1.enabled ? this._sampleChannelDiv('ch1', t) : 0) + s.horiz.position;
              const yDiv = (s.ch2.enabled ? this._sampleChannelDiv('ch2', t) : 0) + s.ch2.position;
              pts.push([cx + xDiv * divW, cy - yDiv * divH]);
            }
            drawBeam(pts);
            const noSig = this.externalSource
              ? (!extX?.active && !extY?.active)
              : (!this.cables.wires.ch1.target && !this.cables.wires.ch2.target);
            if (noSig) {
              const px = cx + s.horiz.position * divW;
              const py = cy - s.ch2.position * divH;
              ctx.fillStyle = `rgba(190, 255, 240, ${intenAlpha})`;
              ctx.beginPath();
              ctx.arc(px, py, 3 + defocus * 3 + s.inten * 2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          }
        } else {
          const tDiv = this.getTimeDiv();
          const N = 420;
          const drawChannelTrace = (chKey, ghostOffset = 0, alphaScale = 1) => {
            const ch = s[chKey];
            const pts = [];
            for (let i = 0; i <= N; i++) {
              const xFrac = i / N;
              const xDiv = (xFrac - 0.5) * 10; // -5..+5
              const tRel = (xDiv - s.horiz.position) * tDiv;
              const tAbs = trig.locked
                ? (trig.t0 + tRel)
                : (tRel + (this.freeRunPhase + ghostOffset) * tDiv * 1.37);

              let yDiv;
              if (s.vertMode === 'ADD' && chKey === 'ch1' && s.ch1.enabled && s.ch2.enabled) {
                yDiv = this._sampleChannelDiv('ch1', tAbs) + this._sampleChannelDiv('ch2', tAbs) + ch.position;
              } else {
                yDiv = this._sampleChannelDiv(chKey, tAbs) + ch.position;
              }
              pts.push([xFrac * W, cy - yDiv * divH]);
            }
            drawBeam(pts, alphaScale);
          };

          const renderCh = (chKey) => {
            drawChannelTrace(chKey, 0, chKey === 'ch2' && s.ch1.enabled ? 0.88 : 1);
            // If unsynchronized AC signal, draw phosphor persistence ghosts (Slide 10 Ts ≠ nTy visual!)
            let isPeriodic = false;
            if (this.externalSource) {
              const es = this.externalSource.getChannelSpec(chKey);
              isPeriodic = !!(es && es.active && es.freq > 0);
            } else {
              const wObj = this.cables.wires[chKey];
              const spec = wObj?.target ? this.signalSource.getSpec(wObj.target) : null;
              isPeriodic = !!(spec && (spec.type === 'ac' || spec.type === 'square'));
            }
            if (!trig.locked && isPeriodic && !s[chKey].gnd) {
              drawChannelTrace(chKey, 0.37, 0.42);
              drawChannelTrace(chKey, 0.71, 0.25);
            }
          };

          if (s.vertMode === 'ADD' && s.ch1.enabled && s.ch2.enabled) {
            renderCh('ch1');
          } else {
            if (s.ch1.enabled) renderCh('ch1');
            if (s.ch2.enabled) renderCh('ch2');
            // Dual-trace channel labels on left edge so student distinguishes CH1(U) & CH2(U_R)
            if (s.ch1.enabled && s.ch2.enabled) {
              ctx.save();
              ctx.filter = 'none';
              ctx.font = '700 9.5px "JetBrains Mono", Consolas, monospace';
              ctx.fillStyle = `rgba(160, 255, 232, ${(intenAlpha * 0.9).toFixed(2)})`;
              ctx.fillText('1▸', 4, cy - s.ch1.position * divH - 3);
              ctx.fillStyle = `rgba(120, 235, 255, ${(intenAlpha * 0.9).toFixed(2)})`;
              ctx.fillText('2▸', 4, cy - s.ch2.position * divH + 10);
              ctx.restore();
            }
          }
        }
        ctx.restore();
      }

      // 4. Cursors (Horizontal dashed for ΔV, Vertical dashed for ΔT / 1/ΔT)
      if (s.cursors.mode !== 'OFF') {
        const cur = s.cursors;
        ctx.save();
        if (blurPx > 0.35) ctx.filter = `blur(${(blurPx * 0.65).toFixed(1)}px)`;

        const drawCursorLine = (isHoriz, divVal, isActive, label) => {
          ctx.strokeStyle = isActive
            ? `rgba(175, 255, 236, ${(intenAlpha * 0.96).toFixed(2)})`
            : `rgba(115, 235, 205, ${(intenAlpha * 0.62).toFixed(2)})`;
          ctx.lineWidth = isActive ? 1.55 : 1.15;
          ctx.setLineDash(isActive ? [7, 4] : [3, 5]);

          ctx.beginPath();
          if (isHoriz) {
            const y = cy - divVal * divH;
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = `rgba(175, 255, 236, ${intenAlpha.toFixed(2)})`;
            ctx.font = '700 10px "JetBrains Mono", Consolas, monospace';
            ctx.fillText(isActive ? `▸${label}` : label, 6, y - 4);
          } else {
            const x = cx + divVal * divW;
            ctx.moveTo(x, 0);
            ctx.lineTo(x, H);
            ctx.stroke();
            ctx.setLineDash([]);
            // Small downward triangle marker like Slide 15
            ctx.fillStyle = `rgba(175, 255, 236, ${intenAlpha.toFixed(2)})`;
            if (isActive) {
              ctx.beginPath();
              ctx.moveTo(x, divH * 0.92);
              ctx.lineTo(x - 4.5, divH * 0.72);
              ctx.lineTo(x + 4.5, divH * 0.72);
              ctx.closePath();
              ctx.fill();
            }
            ctx.font = '700 10px "JetBrains Mono", Consolas, monospace';
            ctx.fillText(label, x + 4, divH * 1.15);
          }
        };

        if (cur.mode === 'DV') {
          drawCursorLine(true, cur.v1Div, cur.active === 'C1' || cur.active === 'TRK', 'C1');
          drawCursorLine(true, cur.v2Div, cur.active === 'C2' || cur.active === 'TRK', 'C2');
        } else {
          drawCursorLine(false, cur.t1Div, cur.active === 'C1' || cur.active === 'TRK', 'C1');
          drawCursorLine(false, cur.t2Div, cur.active === 'C2' || cur.active === 'TRK', 'C2');
        }
        ctx.restore();
      }

      // 5. Subtle Trigger Level Edge Arrow on right border
      if (s.trigger.source === 'CH1' || s.trigger.source === 'CH2') {
        const ch = s.trigger.source === 'CH1' ? s.ch1 : s.ch2;
        const trigY = cy - (s.trigger.level + ch.position) * divH;
        if (trigY > 4 && trigY < H - 4) {
          ctx.fillStyle = this.isTriggered
            ? `rgba(140, 255, 224, ${(intenAlpha * 0.85).toFixed(2)})`
            : `rgba(255, 215, 100, ${(intenAlpha * 0.75).toFixed(2)})`;
          ctx.beginPath();
          ctx.moveTo(W - 9, trigY);
          ctx.lineTo(W - 2, trigY - 4);
          ctx.lineTo(W - 2, trigY + 4);
          ctx.closePath();
          ctx.fill();
        }
      }

      // 6. On-Screen Vector Readout Text (Exact Slide 15, 27, 28, 29 layout!)
      if (s.textVisible) {
        ctx.save();
        if (blurPx > 0.35) ctx.filter = `blur(${(blurPx * 0.75).toFixed(1)}px)`;
        const fontSize = Math.max(11, Math.round(W * 0.029));
        ctx.font = `700 ${fontSize}px "JetBrains Mono", "Consolas", monospace`;
        ctx.fillStyle = `rgba(155, 255, 232, ${(intenAlpha * 0.94).toFixed(2)})`;
        ctx.shadowColor = 'rgba(72, 245, 200, 0.55)';
        ctx.shadowBlur = 5;

        // Top-left: Cursor measurement readout
        const cr = this.getCursorReadings();
        if (cr.mode === 'DV') {
          ctx.fillText(`ΔV1= ${this._formatEng(cr.dV, 'V')}`, divW * 0.45, divH * 0.65);
        } else if (cr.mode === 'DT') {
          ctx.fillText(`ΔT= ${this._formatEng(cr.dT, 's')}`, divW * 0.45, divH * 0.65);
        } else if (cr.mode === 'FREQ') {
          const txt = cr.dT > 1e-9 ? this._formatEng(cr.invDT, 'Hz') : '---';
          ctx.fillText(`1/ΔT= ${txt}`, divW * 0.45, divH * 0.65);
        }

        // Bottom-left: CH1 & CH2 scale + coupling symbol (~ AC, = DC, ⊥ GND)
        const coupSym = (ch) => ch.gnd ? '⊥' : (ch.coupling === 'AC' ? '~' : '=');
        const fmtChScale = (idx, px10) => {
          const v = VOLTS_DIV_STEPS[idx].volts * (px10 ? 10 : 1);
          if (v >= 1) return `${v % 1 === 0 ? v.toFixed(0) : v}V`;
          if (v >= 0.1) return `.${Math.round(v * 10)}V`;
          return `${Math.round(v * 1000)}mV`;
        };

        const rowBottomY = H - divH * 0.34;
        const rowUpperY = H - divH * 0.86;

        if (s.ch1.enabled) {
          ctx.fillText(`${fmtChScale(s.ch1.voltsDivIdx, s.ch1.px10)}${coupSym(s.ch1)}`, divW * 0.4, rowBottomY);
        }
        if (s.ch2.enabled) {
          ctx.fillText(`${fmtChScale(s.ch2.voltsDivIdx, s.ch2.px10)}${coupSym(s.ch2)}`, divW * 2.15, rowBottomY);
        }

        // Bottom-right-center: Hardware Frequency Counter (f=...) & TIME/DIV
        let freqStr = 'f=0.00Hz';
        if (this.measuredFreqHz > 0) {
          const jitter = Math.sin(performance.now() * 0.0035) * 0.014;
          const fDisp = this.measuredFreqHz + jitter;
          if (fDisp >= 1000) freqStr = `f=${(fDisp / 1000).toFixed(4)} kHz`;
          else freqStr = `f=${fDisp.toFixed(4)} Hz`;
        }
        ctx.fillText(freqStr, divW * 5.25, rowUpperY);

        const tLabel = s.horiz.xyMode ? 'X-Y' : TIME_DIV_STEPS[s.horiz.timeDivIdx].short + (s.horiz.mag ? `×${s.horiz.magFactor || 5}` : '');
        ctx.fillText(tLabel, divW * 5.25, rowBottomY);

        // Bottom-right: Trigger indicator (CH1∫AC)
        const slopeSym = s.trigger.slope === '+' ? '∫' : 'ʅ';
        ctx.fillText(`${s.trigger.source}${slopeSym}${s.trigger.coupling}`, divW * 7.45, rowBottomY);

        ctx.restore();
      }

      ctx.restore();
    }
  }

  global.GOS6031Oscilloscope = GOS6031Oscilloscope;
  global.VOLTS_DIV_STEPS = VOLTS_DIV_STEPS;
  global.TIME_DIV_STEPS = TIME_DIV_STEPS;
})(window);
