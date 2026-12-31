/* ==========================================================================
   实验报告全套资料工作台 (LabHandbookUI)
   为全部 36 项苏州大学普通物理实验提供：
   1. 可直接抄写入实验报告的正式文字版：实验目的 / 仪器 / 原理与公式 / 操作步骤 / 注意事项
   2. 完整参考示例数据表格与分步数据处理/不确定度演算
   3. 苏州大学原版 PPT 思考题 + 常见实验考题与详细解析（可折叠自测 + 一键复制）
   4. 一键导出完整实验报告草稿
   ========================================================================== */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function copyPlainText(text, okMsg) {
    const done = () => {
      if (global.SudaLab) {
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(okMsg || '已复制到剪贴板，可直接粘贴到实验报告！');
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      done();
    } catch (_) {}
  }

  class LabHandbookUI {
    constructor(opts) {
      this.sidebarEl = opts.sidebarEl;
      this.modalEl = opts.modalEl;
      this.openExport = opts.openExport;
      this.currentExpId = 'oscilloscope-1';
      this.activeSubTab = 'report'; // 'report' | 'sample' | 'qa'
      this.showAllAnswers = true;
    }

    setExperiment(expId) {
      this.currentExpId = expId;
      this.render();
    }

    buildReportProseText(meta, hb) {
      const lines = [
        `【实验名称】${meta ? meta.title : this.currentExpId}`,
        hb.author ? `【课件来源】${hb.author}` : '',
        '',
        '一、实验目的',
        ...(hb.objectives || []),
        '',
        '二、实验仪器与用具',
        ...(hb.instruments || []).map((x, i) => `${i + 1}. ${x}`),
        '',
        '三、实验原理',
        ...(hb.principles || []).map((p) => `${p.heading}\n${p.body}`),
        ...(hb.formulas && hb.formulas.length ? ['\n【核心计算公式】', ...hb.formulas.map((f) => `· ${f.label}：${f.expr}${f.note ? `（${f.note}）` : ''}`)] : []),
        '',
        '四、实验内容与操作步骤',
        ...(hb.steps || []),
        '',
        '五、实验注意事项',
        ...(hb.precautions || [])
      ];
      return lines.filter((l) => l !== undefined).join('\n');
    }

    buildSampleText(meta, hb) {
      const sd = hb.sampleData || {};
      const lines = [
        `【${meta ? meta.title : this.currentExpId} · 示例数据与数据处理演算】`,
        ''
      ];
      (sd.tables || []).forEach((t) => {
        lines.push(t.caption || '数据表');
        lines.push('| ' + (t.headers || []).join(' | ') + ' |');
        lines.push('| ' + (t.headers || []).map(() => ':---:').join(' | ') + ' |');
        (t.rows || []).forEach((r) => lines.push('| ' + r.join(' | ') + ' |'));
        lines.push('');
      });
      if (sd.calculations && sd.calculations.length) {
        lines.push('【数据处理与不确定度演算示例】');
        sd.calculations.forEach((c) => lines.push(c));
      }
      return lines.join('\n');
    }

    buildQAText(meta, hb) {
      const lines = [
        `【${meta ? meta.title : this.currentExpId} · 思考题与参考解答】`,
        ''
      ];
      (hb.questions || []).forEach((item, i) => {
        lines.push(`思考题 ${i + 1}：${item.q}`);
        lines.push(`参考解答：${item.a}`);
        lines.push('');
      });
      return lines.join('\n');
    }

    buildFullDraft(meta, hb) {
      return [
        this.buildReportProseText(meta, hb),
        '',
        '----------------------------------------',
        '',
        this.buildSampleText(meta, hb),
        '',
        '----------------------------------------',
        '',
        this.buildQAText(meta, hb)
      ].join('\n');
    }

    _buildMarkup(meta, hb, scope) {
      const isModal = scope === 'modal';
      if (!hb) {
        return `<div class="hb-empty">当前实验的完整报告抄写资料正在整理中…</div>`;
      }

      const sd = hb.sampleData || { tables: [], calculations: [] };
      const qs = hb.questions || [];

      const reportPane = `
        <div class="hb-pane ${this.activeSubTab === 'report' ? 'active' : ''}" data-hb-pane="report">
          <div class="hb-copy-bar">
            <span class="hb-copy-tip">✍️ 以下文字已按苏大物理实验报告标准格式编排，可直接抄写或复制整理</span>
            <button class="btn btn-sm btn-primary" data-hb-act="copy-report">📋 复制原理与步骤</button>
          </div>

          <div class="hb-card">
            <h4>一、实验目的</h4>
            <ul class="hb-list">${(hb.objectives || []).map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
          </div>

          <div class="hb-card">
            <h4>二、实验仪器与用具</h4>
            <div class="hb-inst-chips">${(hb.instruments || []).map((x) => `<span class="hb-inst-chip">${esc(x)}</span>`).join('')}</div>
          </div>

          <div class="hb-card">
            <h4>三、实验原理（报告抄写版）</h4>
            ${(hb.principles || []).map((p) => `
              <div class="hb-para-block">
                <div class="hb-para-title">${esc(p.heading)}</div>
                <p class="hb-para-body">${esc(p.body)}</p>
              </div>
            `).join('')}
            ${(hb.formulas && hb.formulas.length) ? `
              <div class="hb-formula-list">
                ${hb.formulas.map((f) => `
                  <div class="hb-formula-item">
                    <span class="hb-f-label">${esc(f.label)}</span>
                    <code class="hb-f-expr">${esc(f.expr)}</code>
                    ${f.note ? `<span class="hb-f-note">${esc(f.note)}</span>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div class="hb-card">
            <h4>四、实验内容与操作步骤（报告抄写版）</h4>
            <ol class="hb-step-list">${(hb.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
          </div>

          ${(hb.precautions && hb.precautions.length) ? `
            <div class="hb-card hb-card-warn">
              <h4>五、实验注意事项与常见排错</h4>
              <ul class="hb-list">${hb.precautions.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
            </div>
          ` : ''}
        </div>
      `;

      const samplePane = `
        <div class="hb-pane ${this.activeSubTab === 'sample' ? 'active' : ''}" data-hb-pane="sample">
          <div class="hb-copy-bar">
            <span class="hb-copy-tip">📊 ${esc(sd.title || '标准示例实验数据与完整演算步骤（仅供参考格式与有效数字，请以实测数据为准）')}</span>
            <button class="btn btn-sm btn-primary" data-hb-act="copy-sample">📋 复制示例数据</button>
          </div>

          ${(sd.tables || []).map((t) => `
            <div class="hb-card">
              <h4>${esc(t.caption || '参考数据表')}</h4>
              <div class="report-table-wrap">
                <table class="suda-table suda-table-compact">
                  <thead><tr>${(t.headers || []).map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
                  <tbody>
                    ${(t.rows || []).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `).join('')}

          ${(sd.calculations && sd.calculations.length) ? `
            <div class="hb-card">
              <h4>数据处理与不确定度演算示例</h4>
              <ul class="hb-calc-list">${sd.calculations.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
            </div>
          ` : ''}
        </div>
      `;

      const qaPane = `
        <div class="hb-pane ${this.activeSubTab === 'qa' ? 'active' : ''}" data-hb-pane="qa">
          <div class="hb-copy-bar">
            <span class="hb-copy-tip">💡 收录苏大原课件思考题 / 问题讨论及高频实验报告问答（共 ${qs.length} 题）</span>
            <div style="display:flex;gap:5px;">
              <button class="btn btn-sm" data-hb-act="toggle-all-ans">${this.showAllAnswers ? '🙈 隐藏答案自测' : '👁 展开全部答案'}</button>
              <button class="btn btn-sm btn-primary" data-hb-act="copy-qa">📋 复制问答</button>
            </div>
          </div>

          <div class="hb-qa-list">
            ${qs.map((item, i) => `
              <div class="hb-qa-card ${this.showAllAnswers ? 'open' : ''}">
                <div class="hb-qa-q" data-hb-qa="${i}">
                  <span class="hb-qa-num">Q${i + 1}</span>
                  <span class="hb-qa-qtxt">${esc(item.q)}</span>
                  <span class="hb-qa-chev">${this.showAllAnswers ? '▾' : '▸'}</span>
                </div>
                <div class="hb-qa-a">
                  <strong>参考解答：</strong>${esc(item.a)}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;

      return `
        <div class="hb-root ${isModal ? 'hb-modal-mode' : ''}">
          <div class="hb-header-strip">
            <div class="hb-title-line">
              <strong>${esc(meta ? meta.title : this.currentExpId)}</strong>
              ${hb.author ? `<span class="hb-author-tag">${esc(hb.author)}</span>` : ''}
            </div>
            <div class="hb-top-actions">
              ${!isModal ? `<button class="btn btn-sm" data-hb-act="expand-modal" title="大窗展开舒适阅读与抄写">🔍 大窗阅读</button>` : ''}
              <button class="btn btn-sm btn-amber" data-hb-act="export-full">📥 导出完整报告草稿</button>
            </div>
          </div>

          <div class="hb-subtabs">
            <button class="hb-subtab ${this.activeSubTab === 'report' ? 'active' : ''}" data-hb-sub="report">📝 原理与步骤</button>
            <button class="hb-subtab ${this.activeSubTab === 'sample' ? 'active' : ''}" data-hb-sub="sample">📊 示例数据</button>
            <button class="hb-subtab ${this.activeSubTab === 'qa' ? 'active' : ''}" data-hb-sub="qa">💡 思考题 (${qs.length})</button>
          </div>

          <div class="hb-body">
            ${reportPane}
            ${samplePane}
            ${qaPane}
          </div>
        </div>
      `;
    }

    _bindContainer(rootEl, meta, hb) {
      if (!rootEl) return;
      rootEl.querySelectorAll('[data-hb-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.activeSubTab = btn.getAttribute('data-hb-sub');
          if (global.SudaLab) global.SudaLab.playClick('key');
          this.render();
        });
      });

      rootEl.querySelectorAll('[data-hb-qa]').forEach((qEl) => {
        qEl.addEventListener('click', () => {
          const card = qEl.closest('.hb-qa-card');
          if (!card) return;
          const isOpen = card.classList.toggle('open');
          const ch = qEl.querySelector('.hb-qa-chev');
          if (ch) ch.textContent = isOpen ? '▾' : '▸';
          if (global.SudaLab) global.SudaLab.playClick('key');
        });
      });

      rootEl.querySelectorAll('[data-hb-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.getAttribute('data-hb-act');
          if (!hb) return;
          if (act === 'copy-report') {
            copyPlainText(this.buildReportProseText(meta, hb), '已复制【实验目的/仪器/原理/步骤/注意事项】到剪贴板！');
          } else if (act === 'copy-sample') {
            copyPlainText(this.buildSampleText(meta, hb), '已复制【示例实验数据与演算过程】到剪贴板！');
          } else if (act === 'copy-qa') {
            copyPlainText(this.buildQAText(meta, hb), '已复制【全部思考题与参考解答】到剪贴板！');
          } else if (act === 'toggle-all-ans') {
            this.showAllAnswers = !this.showAllAnswers;
            this.render();
          } else if (act === 'expand-modal') {
            const modal = document.getElementById('modal-principles');
            if (modal) modal.classList.add('open');
          } else if (act === 'export-full') {
            if (this.openExport) this.openExport(this.buildFullDraft(meta, hb));
          }
        });
      });
    }

    render() {
      const meta = global.SudaLab ? global.SudaLab.getExperimentMeta(this.currentExpId) : null;
      const hb = global.SudaLab ? global.SudaLab.getHandbook(this.currentExpId) : null;

      if (this.sidebarEl) {
        this.sidebarEl.innerHTML = this._buildMarkup(meta, hb, 'sidebar');
        this._bindContainer(this.sidebarEl, meta, hb);
      }
      if (this.modalEl) {
        this.modalEl.innerHTML = this._buildMarkup(meta, hb, 'modal');
        this._bindContainer(this.modalEl, meta, hb);
      }
    }
  }

  global.LabHandbookUI = LabHandbookUI;
})(window);
