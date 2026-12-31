/* ==========================================================================
   实时交互接线引擎与 SVG 柔性同轴电缆/鳄鱼夹连线绘制器
   ========================================================================== */
(function (global) {
  'use strict';

  class CableSystem {
    constructor(stageEl, svgEl, onChange) {
      this.stageEl = stageEl;
      this.svgEl = svgEl;
      this.onChange = onChange || (() => {});

      // Active connections for the 3 instrument inputs
      this.wires = {
        ch1: { target: null, gnd: true, reversed: false },
        ch2: { target: null, gnd: true, reversed: false },
        df:  { target: null, gnd: true, reversed: false }
      };

      // Interactive click-to-wire selection state
      this.selectedPort = null; // 'ch1' | 'ch2' | 'df' | 'S1' | 'S2' | 'S3' | 'S4' | 'CAL'

      this._bindPortClicks();
      window.addEventListener('resize', () => this.render());
      window.addEventListener('scroll', () => this.render(), { passive: true });
    }

    _bindPortClicks() {
      const inputPorts = ['ch1', 'ch2', 'df'];
      const sourcePorts = ['S1', 'S2', 'S3', 'S4', 'CAL'];

      document.querySelectorAll('[data-wire-port]').forEach((el) => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const port = el.getAttribute('data-wire-port');

          if (port === 'GND') {
            // Clicking GND toggles ground clip of whichever active wire is connected
            const activeInput = this.selectedPort && inputPorts.includes(this.selectedPort)
              ? this.selectedPort
              : (this.wires.ch1.target ? 'ch1' : (this.wires.df.target ? 'df' : (this.wires.ch2.target ? 'ch2' : null)));
            if (activeInput && this.wires[activeInput].target) {
              this.wires[activeInput].gnd = !this.wires[activeInput].gnd;
              if (global.SudaLab) {
                global.SudaLab.playClick('toggle');
                global.SudaLab.showToast(
                  this.wires[activeInput].gnd
                    ? `已夹好 ${activeInput.toUpperCase()} 黑色接地夹至 GND`
                    : `已断开 ${activeInput.toUpperCase()} 接地夹（将引入接地失真）`
                );
              }
              this._notify();
            } else if (global.SudaLab) {
              global.SudaLab.showToast('请先将示波器或毫伏表接入某路信号端（如 S1 或 S4）');
            }
            return;
          }

          if (!this.selectedPort) {
            this.selectedPort = port;
            this._updatePortHighlights();
            if (global.SudaLab) {
              global.SudaLab.playClick('key');
              const hint = inputPorts.includes(port)
                ? `已选中 ${this._portLabel(port)}，请点击信号源端口（S1 / S4 等）完成接线`
                : `已选中 ${port} 端口，请点击示波器 CH1/CH2 或毫伏表 INPUT 完成接线`;
              global.SudaLab.showToast(hint);
            }
            return;
          }

          if (this.selectedPort === port) {
            // Clicking same port disconnects it if it's an input
            if (inputPorts.includes(port) && this.wires[port].target) {
              this.wires[port].target = null;
              this.wires[port].gnd = true;
              this.wires[port].reversed = false;
              if (global.SudaLab) global.SudaLab.showToast(`已拔出 ${this._portLabel(port)} 测试线`);
            }
            this.selectedPort = null;
            this._updatePortHighlights();
            this._notify();
            return;
          }

          // Connect one input port with one source port
          let inputId = null;
          let sourceId = null;
          if (inputPorts.includes(this.selectedPort) && sourcePorts.includes(port)) {
            inputId = this.selectedPort;
            sourceId = port;
          } else if (sourcePorts.includes(this.selectedPort) && inputPorts.includes(port)) {
            inputId = port;
            sourceId = this.selectedPort;
          } else {
            // Switch selection to newly clicked port
            this.selectedPort = port;
            this._updatePortHighlights();
            return;
          }

          if (inputId === 'df' && sourceId === 'CAL') {
            if (global.SudaLab) global.SudaLab.showToast('CAL 端口仅供示波器探头校准使用，请连接信号源 S1');
            this.selectedPort = null;
            this._updatePortHighlights();
            return;
          }

          this.connect(inputId, sourceId, true, false);
          this.selectedPort = null;
          this._updatePortHighlights();
        });
      });

      document.addEventListener('click', () => {
        if (this.selectedPort) {
          this.selectedPort = null;
          this._updatePortHighlights();
        }
      });
    }

    _portLabel(id) {
      if (id === 'ch1') return '示波器 CH1';
      if (id === 'ch2') return '示波器 CH2';
      if (id === 'df') return 'DF2175A INPUT';
      return id;
    }

    connect(inputId, sourceId, gnd = true, reversed = false) {
      if (!this.wires[inputId]) return;
      this.wires[inputId] = { target: sourceId, gnd, reversed };
      if (global.SudaLab) {
        global.SudaLab.playClick('toggle');
        if (sourceId) {
          global.SudaLab.showToast(`接线完成：${sourceId} → ${this._portLabel(inputId)}${gnd ? '（已共地 GND）' : '（未接地）'}`);
        } else {
          global.SudaLab.showToast(`已断开 ${this._portLabel(inputId)} 连线`);
        }
      }
      this._notify();
    }

    applyPreset(preset) {
      if (preset === 's1-ch1') {
        this.wires.ch1 = { target: 'S1', gnd: true, reversed: false };
        this.wires.df.target = null;
      } else if (preset === 's4-ch1') {
        this.wires.ch1 = { target: 'S4', gnd: true, reversed: false };
        this.wires.df.target = null;
      } else if (preset === 's1-df') {
        this.wires.df = { target: 'S1', gnd: true, reversed: false };
        this.wires.ch1.target = null;
      } else if (preset === 's1-both') {
        this.wires.ch1 = { target: 'S1', gnd: true, reversed: false };
        this.wires.df = { target: 'S1', gnd: true, reversed: false };
      } else if (preset === 'cal-ch1') {
        this.wires.ch1 = { target: 'CAL', gnd: true, reversed: false };
      } else if (preset === 'clear') {
        this.wires.ch1 = { target: null, gnd: true, reversed: false };
        this.wires.ch2 = { target: null, gnd: true, reversed: false };
        this.wires.df = { target: null, gnd: true, reversed: false };
      }
      this.selectedPort = null;
      if (global.SudaLab) global.SudaLab.playClick('toggle');
      this._notify();
    }

    toggleFault(faultType) {
      const activeKey = this.wires.ch1.target ? 'ch1' : (this.wires.df.target ? 'df' : null);
      if (!activeKey) {
        if (global.SudaLab) global.SudaLab.showToast('请先连接一路测试线后再演示接线故障');
        return;
      }
      if (faultType === 'gnd') {
        this.wires[activeKey].gnd = !this.wires[activeKey].gnd;
      } else if (faultType === 'reverse') {
        this.wires[activeKey].reversed = !this.wires[activeKey].reversed;
      }
      if (global.SudaLab) global.SudaLab.playClick('toggle');
      this._notify();
    }

    _notify() {
      this._updatePortHighlights();
      this.render();
      this.onChange(this.wires);
    }

    _updatePortHighlights() {
      const connectedSources = new Set();
      Object.entries(this.wires).forEach(([k, w]) => {
        const inEl = document.querySelector(`[data-wire-port="${k}"]`);
        if (inEl) {
          inEl.classList.toggle('connected', !!w.target);
          inEl.classList.toggle('selected-port', this.selectedPort === k);
        }
        if (w.target) {
          connectedSources.add(w.target);
          if (w.gnd && w.target !== 'CAL') connectedSources.add('GND');
        }
      });

      ['S1', 'S2', 'S3', 'S4', 'GND', 'CAL'].forEach((src) => {
        const el = document.querySelector(`[data-wire-port="${src}"]`);
        if (!el) return;
        el.classList.toggle('connected', connectedSources.has(src));
        el.classList.toggle('selected-port', this.selectedPort === src);
      });
    }

    _getCenter(portName) {
      const el = document.querySelector(`[data-wire-port="${portName}"]`);
      if (!el || !this.stageEl) return null;
      const stageRect = this.stageEl.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return {
        x: rect.left - stageRect.left + rect.width / 2,
        y: rect.top - stageRect.top + rect.height / 2
      };
    }

    render() {
      if (!this.svgEl || !this.stageEl) return;
      const stageRect = this.stageEl.getBoundingClientRect();
      this.svgEl.setAttribute('viewBox', `0 0 ${Math.max(1, stageRect.width)} ${Math.max(1, stageRect.height)}`);

      const paths = [];
      const colors = {
        ch1: { sig: '#ef4444', gnd: '#1e293b', jacket: '#334155' },
        ch2: { sig: '#3b82f6', gnd: '#1e293b', jacket: '#334155' },
        df:  { sig: '#f59e0b', gnd: '#1e293b', jacket: '#475569' }
      };

      const gndPt = this._getCenter('GND');

      Object.entries(this.wires).forEach(([inputId, w], idx) => {
        if (!w.target) return;
        const pFrom = this._getCenter(inputId);
        const pTo = this._getCenter(w.target);
        if (!pFrom || !pTo) return;

        const c = colors[inputId];
        const sigEnd = w.reversed && gndPt && w.target !== 'CAL' ? gndPt : pTo;
        const gndEnd = w.reversed && gndPt && w.target !== 'CAL' ? pTo : gndPt;

        const droop = 42 + idx * 14;
        const midX = (pFrom.x + sigEnd.x) / 2;
        const midY = Math.max(pFrom.y, sigEnd.y) + droop;

        // Soft shadow path
        paths.push(
          `<path d="M ${pFrom.x} ${pFrom.y} Q ${midX} ${midY + 6} ${sigEnd.x} ${sigEnd.y}" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="6" stroke-linecap="round"/>`
        );
        // Main colored signal cable
        paths.push(
          `<path d="M ${pFrom.x} ${pFrom.y} Q ${midX} ${midY} ${sigEnd.x} ${sigEnd.y}" fill="none" stroke="${c.sig}" stroke-width="3.6" stroke-linecap="round"/>`
        );
        // Specular highlight
        paths.push(
          `<path d="M ${pFrom.x} ${pFrom.y} Q ${midX} ${midY} ${sigEnd.x} ${sigEnd.y}" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="1" stroke-linecap="round"/>`
        );

        // Ground alligator lead (black dashed/solid thinner wire)
        if (w.gnd && gndEnd && w.target !== 'CAL') {
          const gMidX = (pFrom.x + gndEnd.x) / 2 + 16;
          const gMidY = Math.max(pFrom.y, gndEnd.y) + droop + 16;
          paths.push(
            `<path d="M ${pFrom.x} ${pFrom.y} Q ${gMidX} ${gMidY + 4} ${gndEnd.x} ${gndEnd.y}" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="4.5" stroke-linecap="round"/>`
          );
          paths.push(
            `<path d="M ${pFrom.x} ${pFrom.y} Q ${gMidX} ${gMidY} ${gndEnd.x} ${gndEnd.y}" fill="none" stroke="#181c22" stroke-width="2.6" stroke-linecap="round"/>`
          );
          paths.push(
            `<circle cx="${gndEnd.x}" cy="${gndEnd.y}" r="5" fill="#181c22" stroke="#94a3b8" stroke-width="1.5"/>`
          );
        }

        // Plug caps
        paths.push(
          `<circle cx="${pFrom.x}" cy="${pFrom.y}" r="5.5" fill="${c.sig}" stroke="#f8fafc" stroke-width="1.5"/>`
        );
        paths.push(
          `<circle cx="${sigEnd.x}" cy="${sigEnd.y}" r="5.5" fill="${c.sig}" stroke="#f8fafc" stroke-width="1.5"/>`
        );
      });

      this.svgEl.innerHTML = paths.join('');
    }
  }

  global.CableSystem = CableSystem;
})(window);
