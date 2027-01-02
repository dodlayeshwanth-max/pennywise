/* PennyWise v2 — Offline Interactive SVG Chart Library (Zero External Dependencies) */
(function (global) {
  'use strict';

  const core = global.PW && global.PW.core;
  const esc = (s) => (core ? core.escapeHtml(s) : String(s ?? ''));
  const fmtCompact = (v) => (core ? core.formatINRCompact(v) : `₹${v}`);
  const fmtINR = (v) => (core ? core.formatINR(v) : `₹${v}`);

  /**
   * Renders a grouped SVG bar chart (e.g., Interest Collected vs Expected / Principal Repaid).
   * seriesConfig: [{ key, label, color }]
   */
  function renderBarChart(container, data, seriesConfig, emptyMessage) {
    if (!container) return;
    const hasValues = Array.isArray(data) && data.some((d) => seriesConfig.some((s) => (Number(d[s.key]) || 0) > 0));

    if (!hasValues) {
      container.innerHTML = `<div class="chart-empty">${esc(emptyMessage || 'No data recorded for this period yet.')}</div>`;
      return;
    }

    const W = 640;
    const H = 230;
    const pad = { top: 18, right: 16, bottom: 34, left: 54 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const rawMax = Math.max(
      1,
      ...data.flatMap((d) => seriesConfig.map((s) => Number(d[s.key]) || 0))
    );
    // Clean nice ceiling for grid ticks
    const pow = Math.pow(10, Math.floor(Math.log10(rawMax)));
    const niceMax = Math.ceil(rawMax / (pow / 2)) * (pow / 2);

    const gridLines = [0, 0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const val = niceMax * ratio;
        const y = pad.top + plotH - ratio * plotH;
        return `
          <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${ratio === 0 ? '' : '3 3'}" stroke-width="1" />
          <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--text-muted)" class="tabular">${esc(ratio === 0 ? '₹0' : fmtCompact(val))}</text>
        `;
      })
      .join('');

    const groupW = plotW / data.length;
    const barGap = 4;
    const innerPad = Math.max(6, groupW * 0.2);
    const barCount = seriesConfig.length;
    const barW = Math.max(6, Math.min(28, (groupW - innerPad * 2 - barGap * (barCount - 1)) / barCount));
    const totalBarsW = barW * barCount + barGap * (barCount - 1);

    const bars = data
      .map((d, idx) => {
        const gx = pad.left + idx * groupW;
        const startX = gx + (groupW - totalBarsW) / 2;

        const rects = seriesConfig
          .map((s, sIdx) => {
            const val = Number(d[s.key]) || 0;
            const h = val > 0 ? Math.max(3, (val / niceMax) * plotH) : 0;
            const x = startX + sIdx * (barW + barGap);
            const y = pad.top + plotH - h;
            const tip = `${d.label} · ${s.label}: ${fmtINR(val)}`;
            return h > 0
              ? `<rect class="chart-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${s.color}" data-tip="${esc(tip)}"><title>${esc(tip)}</title></rect>`
              : '';
          })
          .join('');

        const labelX = gx + groupW / 2;
        return `
          <g class="chart-group">
            ${rects}
            <text x="${labelX.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="var(--text-secondary)">${esc(d.label)}</text>
          </g>
        `;
      })
      .join('');

    const legend = seriesConfig
      .map(
        (s) =>
          `<span class="chart-legend-item"><i style="background:${s.color}"></i>${esc(s.label)}</span>`
      )
      .join('');

    container.innerHTML = `
      <div class="chart-svg-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Bar chart">
          ${gridLines}
          ${bars}
        </svg>
        <div class="chart-tooltip hidden" role="tooltip"></div>
      </div>
      <div class="chart-legend">${legend}</div>
    `;

    attachChartTooltips(container);
  }

  /**
   * Renders a crisp donut chart with centered total and semantic legend.
   * segments: [{ label, value, color }]
   */
  function renderDonutChart(container, segments, centerLabel, centerValue, emptyMessage) {
    if (!container) return;
    const valid = (segments || []).filter((s) => (Number(s.value) || 0) > 0);
    const total = valid.reduce((sum, s) => sum + Number(s.value), 0);

    if (total <= 0) {
      container.innerHTML = `<div class="chart-empty">${esc(emptyMessage || 'No data to display yet.')}</div>`;
      return;
    }

    const size = 180;
    const cx = size / 2;
    const cy = size / 2;
    const r = 64;
    const circ = 2 * Math.PI * r;

    let offset = 0;
    const arcs = valid
      .map((s) => {
        const val = Number(s.value);
        const pct = val / total;
        const dash = pct * circ;
        const gap = valid.length > 1 ? 2.5 : 0;
        const strokeLen = Math.max(1, dash - gap);
        const tip = `${s.label}: ${fmtINR(val)} (${Math.round(pct * 100)}%)`;
        const arc = `<circle class="donut-seg" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="20" stroke-dasharray="${strokeLen.toFixed(2)} ${(circ - strokeLen).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" data-tip="${esc(tip)}"><title>${esc(tip)}</title></circle>`;
        offset += dash;
        return arc;
      })
      .join('');

    const legend = valid
      .map((s) => {
        const pct = Math.round((Number(s.value) / total) * 100);
        return `
          <div class="donut-legend-row">
            <span class="donut-legend-label"><i style="background:${s.color}"></i>${esc(s.label)}</span>
            <span class="donut-legend-val tabular"><strong>${esc(fmtINR(s.value))}</strong> <span class="text-muted">${pct}%</span></span>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="donut-layout">
        <div class="chart-svg-wrap donut-wrap">
          <svg viewBox="0 0 ${size} ${size}" class="donut-svg" role="img" aria-label="${esc(centerLabel)}">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--surface-muted)" stroke-width="20" />
            ${arcs}
          </svg>
          <div class="donut-center">
            <span class="donut-center-label">${esc(centerLabel)}</span>
            <strong class="donut-center-value tabular">${esc(centerValue)}</strong>
          </div>
          <div class="chart-tooltip hidden" role="tooltip"></div>
        </div>
        <div class="donut-legend">${legend}</div>
      </div>
    `;

    attachChartTooltips(container);
  }

  /**
   * Renders clean horizontal allocation bars.
   * items: [{ label, value, sub, color }]
   */
  function renderHorizontalBars(container, items, emptyMessage) {
    if (!container) return;
    if (!Array.isArray(items) || items.length === 0) {
      container.innerHTML = `<div class="chart-empty">${esc(emptyMessage || 'No active allocations yet.')}</div>`;
      return;
    }

    const total = items.reduce((s, i) => s + (Number(i.value) || 0), 0) || 1;
    const maxVal = Math.max(...items.map((i) => Number(i.value) || 0), 1);

    container.innerHTML = `<div class="hbar-list">${items
      .map((item) => {
        const val = Number(item.value) || 0;
        const widthPct = Math.max(3, (val / maxVal) * 100);
        const sharePct = Math.round((val / total) * 100);
        return `
          <div class="hbar-item">
            <div class="hbar-top">
              <span class="hbar-label"><i style="background:${item.color || '#0f6b4d'}"></i>${esc(item.label)}</span>
              <span class="hbar-val tabular"><strong>${esc(fmtINR(val))}</strong> <span class="text-muted">${item.sub ? esc(item.sub) : `${sharePct}%`}</span></span>
            </div>
            <div class="hbar-track">
              <div class="hbar-fill" style="width:${widthPct.toFixed(1)}%;background:${item.color || '#0f6b4d'}"></div>
            </div>
          </div>
        `;
      })
      .join('')}</div>`;
  }

  function attachChartTooltips(container) {
    const wrap = container.querySelector('.chart-svg-wrap');
    const tip = container.querySelector('.chart-tooltip');
    if (!wrap || !tip) return;

    const showTip = (el, clientX, clientY) => {
      const text = el.getAttribute('data-tip');
      if (!text) return;
      tip.textContent = text;
      tip.classList.remove('hidden');
      const rect = wrap.getBoundingClientRect();
      const left = Math.min(Math.max(12, clientX - rect.left), rect.width - 12);
      const top = Math.max(10, clientY - rect.top - 12);
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    };

    wrap.addEventListener('mousemove', (e) => {
      const target = e.target.closest('[data-tip]');
      if (target) showTip(target, e.clientX, e.clientY);
      else tip.classList.add('hidden');
    });

    wrap.addEventListener('mouseleave', () => tip.classList.add('hidden'));

    wrap.addEventListener('click', (e) => {
      const target = e.target.closest('[data-tip]');
      if (target) showTip(target, e.clientX, e.clientY);
      else tip.classList.add('hidden');
    });
  }

  global.PW = global.PW || {};
  global.PW.charts = {
    renderBarChart,
    renderDonutChart,
    renderHorizontalBars,
  };
})(window);
