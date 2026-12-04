/**
 * High-DPI Canvas Time-Series Plotting Engine (Zero External Dependencies)
 * Designed for biomechanics signals:
 *  - Multi-panel synchronised crosshair scrubbing (desktop mouse + mobile touch)
 *  - Shaded phase bands with crisp top labels
 *  - Positive/negative impulse fill relative to a baseline (e.g., BW or 0)
 *  - Horizontal reference lines & vertical event callout markers
 *  - Automatic Projector Mode typography & stroke-width scaling
 */

function niceStep(range, targetTicks = 5) {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / targetTicks;
  const exp = Math.floor(Math.log10(rough));
  const frac = rough / Math.pow(10, exp);
  let niceFrac;
  if (frac <= 1) niceFrac = 1;
  else if (frac <= 2) niceFrac = 2;
  else if (frac <= 2.5) niceFrac = 2.5;
  else if (frac <= 5) niceFrac = 5;
  else niceFrac = 10;
  return niceFrac * Math.pow(10, exp);
}

function formatTick(val, step) {
  if (Math.abs(val) < 1e-9) return '0';
  const decimals = step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0;
  return val.toFixed(decimals);
}

function findNearestIndex(arr, target) {
  if (!arr || arr.length === 0) return -1;
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(arr[lo - 1] - target) < Math.abs(arr[lo] - target)) {
    return lo - 1;
  }
  return lo;
}

export class TimeSeriesChart {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.options = options;
    this.data = null;
    this.hoverX = null;
    this.group = null;
    this.plotRect = { left: 60, right: 16, top: 28, bottom: 34, width: 300, height: 180 };

    this._resizeObserver = new ResizeObserver(() => this.render());
    this._resizeObserver.observe(canvas.parentElement || canvas);

    this._bindPointerEvents();
  }

  _bindPointerEvents() {
    const getXFromEvent = (clientX) => {
      if (!this.data || !this.data.xDomain) return null;
      const rect = this.canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const { left, width } = this.plotRect;
      if (px < left || px > left + width) return null;
      const [xMin, xMax] = this.data.xDomain;
      return xMin + ((px - left) / width) * (xMax - xMin);
    };

    const handleMove = (clientX) => {
      const xVal = getXFromEvent(clientX);
      if (this.group) {
        this.group.setHoverX(xVal);
      } else {
        this.setHoverX(xVal);
      }
    };

    const handleLeave = () => {
      if (this.group) {
        this.group.setHoverX(null);
      } else {
        this.setHoverX(null);
      }
    };

    this.canvas.addEventListener('pointermove', (e) => handleMove(e.clientX));
    this.canvas.addEventListener('pointerdown', (e) => handleMove(e.clientX));
    this.canvas.addEventListener('pointerleave', handleLeave);
  }

  setData(config) {
    this.data = config;
    this.render();
  }

  setHoverX(xVal) {
    if (this.hoverX === xVal) return;
    this.hoverX = xVal;
    this.render();
  }

  render() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const cssW = parent.clientWidth;
    const cssH = parent.clientHeight;
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    if (!this.data) {
      ctx.restore();
      return;
    }

    const projector = document.body.classList.contains('projector-mode');
    const fontSize = projector ? 13 : 11;
    const labelFont = projector ? 14 : 12;
    const lineScale = projector ? 1.4 : 1;

    const pad = {
      left: projector ? 74 : 62,
      right: 18,
      top: this.data.bands && this.data.bands.length ? (projector ? 30 : 24) : 14,
      bottom: projector ? 42 : 34,
    };

    const plotW = Math.max(40, cssW - pad.left - pad.right);
    const plotH = Math.max(40, cssH - pad.top - pad.bottom);
    this.plotRect = { ...pad, width: plotW, height: plotH };

    const [xMin, xMax] = this.data.xDomain;
    const [yMin, yMax] = this.data.yDomain;
    const xRange = xMax - xMin || 1;
    const yRange = yMax - yMin || 1;

    const mapX = (x) => pad.left + ((x - xMin) / xRange) * plotW;
    const mapY = (y) => pad.top + plotH - ((y - yMin) / yRange) * plotH;

    // 1. Plot area background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(pad.left, pad.top, plotW, plotH);

    // 2. Phase shading bands
    if (this.data.bands) {
      ctx.save();
      for (const band of this.data.bands) {
        const bx0 = Math.max(pad.left, mapX(band.x0));
        const bx1 = Math.min(pad.left + plotW, mapX(band.x1));
        if (bx1 <= bx0) continue;
        ctx.fillStyle = band.color || 'rgba(0, 114, 178, 0.08)';
        ctx.fillRect(bx0, pad.top, bx1 - bx0, plotH);

        // Top band label if wide enough
        const bw = bx1 - bx0;
        if (band.label && bw > 26) {
          ctx.font = `700 ${projector ? 12 : 10}px system-ui, sans-serif`;
          ctx.fillStyle = band.textColor || '#334155';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          const text = bw < 58 && band.shortLabel ? band.shortLabel : band.label;
          ctx.fillText(text, (bx0 + bx1) / 2, pad.top - 5, bw - 4);
        }
      }
      ctx.restore();
    }

    // 3. Gridlines & axes ticks
    const yStep = niceStep(yRange, 5);
    const xStep = niceStep(xRange, Math.max(4, Math.floor(plotW / 105)));

    ctx.save();
    ctx.font = `${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;

    // Horizontal grid
    const yStart = Math.ceil(yMin / yStep) * yStep;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let y = yStart; y <= yMax + yStep * 0.001; y += yStep) {
      const py = mapY(y);
      if (py < pad.top - 1 || py > pad.top + plotH + 1) continue;
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + plotW, py);
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.fillText(formatTick(y, yStep), pad.left - 8, py);
    }

    // Vertical grid
    const xStart = Math.ceil(xMin / xStep) * xStep;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let x = xStart; x <= xMax + xStep * 0.001; x += xStep) {
      const px = mapX(x);
      if (px < pad.left - 1 || px > pad.left + plotW + 1) continue;
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.fillText(formatTick(x, xStep), px, pad.top + plotH + 6);
    }
    ctx.restore();

    // 4. Clipped data region
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();

    // 4a. Filled impulse / area regions
    for (const s of this.data.series || []) {
      if (s.fillBaseline === undefined || !s.x || !s.y || s.x.length < 2) continue;
      const baseVal = s.fillBaseline;
      const basePy = mapY(baseVal);
      const xLo = s.fillRange ? s.fillRange[0] : xMin;
      const xHi = s.fillRange ? s.fillRange[1] : xMax;

      // Positive fill (y > baseVal)
      if (s.positiveFill) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(pad.left, pad.top, plotW, Math.max(0, basePy - pad.top));
        ctx.clip();
        this._fillSeriesPolygon(ctx, s.x, s.y, xLo, xHi, basePy, mapX, mapY, s.positiveFill);
        ctx.restore();
      }

      // Negative fill (y < baseVal)
      if (s.negativeFill) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(pad.left, basePy, plotW, Math.max(0, pad.top + plotH - basePy));
        ctx.clip();
        this._fillSeriesPolygon(ctx, s.x, s.y, xLo, xHi, basePy, mapX, mapY, s.negativeFill);
        ctx.restore();
      }
    }

    // 4b. Horizontal reference lines
    for (const hl of this.data.hLines || []) {
      const py = mapY(hl.y);
      ctx.save();
      ctx.strokeStyle = hl.color || '#334155';
      ctx.lineWidth = (hl.width || 1.4) * lineScale;
      ctx.setLineDash(hl.dash || [6, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + plotW, py);
      ctx.stroke();
      ctx.setLineDash([]);

      if (hl.label) {
        ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
        ctx.fillStyle = hl.color || '#334155';
        ctx.textAlign = hl.align || 'right';
        ctx.textBaseline = 'bottom';
        const lx = hl.align === 'left' ? pad.left + 8 : pad.left + plotW - 8;
        ctx.fillText(hl.label, lx, py - 4);
      }
      ctx.restore();
    }

    // 4c. Vertical event markers
    for (const vl of this.data.vLines || []) {
      const px = mapX(vl.x);
      if (px < pad.left || px > pad.left + plotW) continue;
      ctx.save();
      ctx.strokeStyle = vl.color || '#475569';
      ctx.lineWidth = (vl.width || 1.4) * lineScale;
      ctx.setLineDash(vl.dash || [4, 4]);
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      if (vl.label) {
        ctx.font = `700 ${projector ? 12 : 10.5}px system-ui, sans-serif`;
        const metrics = ctx.measureText(vl.label);
        const pillW = metrics.width + 10;
        const pillH = projector ? 20 : 17;
        const offsetRow = vl.row || 0;
        const py = pad.top + 6 + offsetRow * (pillH + 4);
        let pillX = px - pillW / 2;
        pillX = Math.max(pad.left + 3, Math.min(pad.left + plotW - pillW - 3, pillX));

        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = vl.color || '#475569';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(pillX, py, pillW, pillH, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = vl.color || '#0F172A';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(vl.label, pillX + pillW / 2, py + pillH / 2 + 0.5);
      }
      ctx.restore();
    }

    // 4d. Series traces
    for (const s of this.data.series || []) {
      if (!s.x || !s.y || s.x.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = s.color || '#0072B2';
      ctx.lineWidth = (s.width || 2.2) * lineScale;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash(s.dash || []);

      // Decimate safely if > 2x pixel count to stay 60fps on huge CSVs
      const n = s.x.length;
      const stride = Math.max(1, Math.floor(n / (plotW * 2)));

      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i += stride) {
        const px = mapX(s.x[i]);
        const py = mapY(s.y[i]);
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      if ((n - 1) % stride !== 0) {
        ctx.lineTo(mapX(s.x[n - 1]), mapY(s.y[n - 1]));
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4e. Highlight point markers
    for (const pt of this.data.points || []) {
      const px = mapX(pt.x);
      const py = mapY(pt.y);
      ctx.save();
      ctx.fillStyle = pt.color || '#D55E00';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, projector ? 5.5 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 4f. Synchronised hover crosshair & readout
    if (this.hoverX !== null && this.hoverX >= xMin && this.hoverX <= xMax) {
      const hx = mapX(this.hoverX);
      ctx.save();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      const readoutLines = [`t = ${this.hoverX.toFixed(3)} s`];
      for (const s of this.data.series || []) {
        if (!s.x || !s.y || s.hideInTooltip) continue;
        const idx = findNearestIndex(s.x, this.hoverX);
        if (idx >= 0) {
          const val = s.y[idx];
          const py = mapY(val);
          ctx.fillStyle = s.color || '#0072B2';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(mapX(s.x[idx]), py, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          const unit = s.unit ? ` ${s.unit}` : '';
          const dec = s.decimals ?? 1;
          readoutLines.push(`${s.name}: ${val.toFixed(dec)}${unit}`);
        }
      }

      // Draw crisp tooltip box inside plot
      ctx.font = `600 ${projector ? 12.5 : 11}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const lineH = projector ? 17 : 15;
      let boxW = 0;
      for (const line of readoutLines) {
        boxW = Math.max(boxW, ctx.measureText(line).width);
      }
      boxW += 16;
      const boxH = readoutLines.length * lineH + 10;
      const onRight = hx + 12 + boxW < pad.left + plotW;
      const bx = onRight ? hx + 10 : hx - 10 - boxW;
      const by = pad.top + 8;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 6);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      readoutLines.forEach((line, i) => {
        ctx.fillText(line, bx + 8, by + 6 + i * lineH);
      });
      ctx.restore();
    }

    ctx.restore(); // end clip

    // 5. Plot frame border
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(pad.left, pad.top, plotW, plotH);

    // 6. Axis titles
    ctx.save();
    ctx.font = `700 ${labelFont}px system-ui, sans-serif`;
    ctx.fillStyle = '#1E293B';

    if (this.data.xLabel) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(this.data.xLabel, pad.left + plotW / 2, cssH - 4);
    }

    if (this.data.yLabel) {
      ctx.save();
      ctx.translate(15, pad.top + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(this.data.yLabel, 0, 0);
      ctx.restore();
    }
    ctx.restore();

    ctx.restore();
  }

  _fillSeriesPolygon(ctx, xs, ys, xLo, xHi, basePy, mapX, mapY, fillStyle) {
    ctx.beginPath();
    let firstX = null;
    let lastX = null;
    for (let i = 0; i < xs.length; i++) {
      if (xs[i] < xLo || xs[i] > xHi) continue;
      const px = mapX(xs[i]);
      const py = mapY(ys[i]);
      if (firstX === null) {
        firstX = px;
        ctx.moveTo(px, basePy);
      }
      ctx.lineTo(px, py);
      lastX = px;
    }
    if (firstX !== null && lastX !== null) {
      ctx.lineTo(lastX, basePy);
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
  }
}

export class SyncedChartGroup {
  constructor(charts = []) {
    this.charts = [];
    for (const c of charts) this.add(c);
  }

  add(chart) {
    chart.group = this;
    this.charts.push(chart);
  }

  setHoverX(xVal) {
    for (const chart of this.charts) {
      chart.setHoverX(xVal);
    }
  }

  renderAll() {
    for (const chart of this.charts) {
      chart.render();
    }
  }
}
