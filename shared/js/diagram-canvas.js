/**
 * Reusable High-DPI 2D Biomechanical Free-Body Diagram Canvas Engine
 * Renders true-scale (1:1 aspect ratio) anatomical stick figures, force vectors,
 * horizontal moment-arm measurement bars, and proportional joint torque arcs.
 * Zero external dependencies; scales automatically for Projector Mode.
 */

function drawArrow(ctx, x1, y1, x2, y2, { color = '#D55E00', width = 2.6, headLen = 10, dash = [] } = {}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.setLineDash(dash);

  const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.7);
  const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.7);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPillLabel(ctx, x, y, text, { bg = 'rgba(255,255,255,0.94)', border = '#003366', color = '#0F172A', fontSize = 11 } = {}) {
  ctx.save();
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const m = ctx.measureText(text);
  const padX = 7;
  const h = fontSize + 8;
  const w = m.width + padX * 2;
  const bx = x - w / 2;
  const by = y - h / 2;

  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function drawMomentArmBar(ctx, x1, x2, y, label, { color = '#0072B2', fontSize = 11 } = {}) {
  if (Math.abs(x2 - x1) < 6) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  // End ticks
  ctx.moveTo(x1, y - 5);
  ctx.lineTo(x1, y + 5);
  ctx.moveTo(x2, y - 5);
  ctx.lineTo(x2, y + 5);
  ctx.stroke();

  drawPillLabel(ctx, (x1 + x2) / 2, y - (fontSize + 4), label, {
    border: color,
    color,
    fontSize,
  });
  ctx.restore();
}

function drawTorqueArc(ctx, cx, cy, radius, momentNm, { color = '#D55E00', label = '', fontSize = 11 } = {}) {
  if (Math.abs(momentNm) < 1) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.6;
  const start = -Math.PI * 0.72;
  const end = Math.PI * 0.28;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, start, end);
  ctx.stroke();

  // Arrowhead at end of arc
  const ax = cx + radius * Math.cos(end);
  const ay = cy + radius * Math.sin(end);
  const tangent = end + Math.PI / 2;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax - 8 * Math.cos(tangent - 0.5), ay - 8 * Math.sin(tangent - 0.5));
  ctx.lineTo(ax - 8 * Math.cos(tangent + 0.5), ay - 8 * Math.sin(tangent + 0.5));
  ctx.closePath();
  ctx.fill();

  if (label) {
    drawPillLabel(ctx, cx - radius - 14, cy - radius * 0.6, label, { border: color, color, fontSize });
  }
  ctx.restore();
}

export class FreeBodyCanvas {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scene = null;
    this._ro = new ResizeObserver(() => this.render());
    this._ro.observe(canvas.parentElement || canvas);
  }

  setScene(scene) {
    this.scene = scene;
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

    // Clean light scientific canvas background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cssW, cssH);

    if (!this.scene) {
      ctx.restore();
      return;
    }

    const projector = document.body.classList.contains('projector-mode');
    const fontSize = projector ? 13 : 11;
    const strokeScale = projector ? 1.3 : 1;

    const { bounds, showGround, segments, joints, loads, vectors, momentArms, torqueArcs, badges } = this.scene;

    // 1:1 aspect-ratio world-to-pixel transform
    const pad = projector ? 48 : 38;
    const worldW = bounds.xMax - bounds.xMin || 1;
    const worldH = bounds.yMax - bounds.yMin || 1;
    const scale = Math.min((cssW - pad * 2) / worldW, (cssH - pad * 2) / worldH);

    const contentW = worldW * scale;
    const contentH = worldH * scale;
    const offsetX = (cssW - contentW) / 2 - bounds.xMin * scale;
    const offsetY = (cssH + contentH) / 2 + bounds.yMin * scale;

    const toPx = (x) => offsetX + x * scale;
    const toPy = (y) => offsetY - y * scale;

    // Subtle 0.2 m metric background grid
    ctx.save();
    ctx.strokeStyle = '#EEF2F7';
    ctx.lineWidth = 1;
    const step = worldW > 1.2 ? 0.2 : 0.1;
    for (let gx = Math.ceil(bounds.xMin / step) * step; gx <= bounds.xMax; gx += step) {
      const px = toPx(gx);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, cssH);
      ctx.stroke();
    }
    for (let gy = Math.ceil(bounds.yMin / step) * step; gy <= bounds.yMax; gy += step) {
      const py = toPy(gy);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(cssW, py);
      ctx.stroke();
    }
    ctx.restore();

    // Ground plane
    if (showGround) {
      const gy = toPy(0);
      ctx.save();
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(0, gy, cssW, cssH - gy);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(cssW, gy);
      ctx.stroke();
      ctx.restore();
    }

    // Dashed vertical gravity reference lines for moment arms
    for (const ma of momentArms || []) {
      const px1 = toPx(ma.x1);
      const px2 = toPx(ma.x2);
      const pyRef = toPy(ma.yRef);
      const pyBar = toPy(ma.yBar);

      ctx.save();
      ctx.strokeStyle = ma.color || '#94A3B8';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(px1, pyRef);
      ctx.lineTo(px1, pyBar);
      ctx.moveTo(px2, toPy(ma.y2 ?? ma.yRef));
      ctx.lineTo(px2, pyBar);
      ctx.stroke();
      ctx.restore();

      drawMomentArmBar(ctx, px1, px2, pyBar, ma.label, {
        color: ma.color || '#0072B2',
        fontSize,
      });
    }

    // Anatomical segments
    for (const seg of segments || []) {
      ctx.save();
      ctx.strokeStyle = seg.color || '#003366';
      ctx.lineWidth = (seg.width || 9) * strokeScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(toPx(seg.x1), toPy(seg.y1));
      ctx.lineTo(toPx(seg.x2), toPy(seg.y2));
      ctx.stroke();
      ctx.restore();
    }

    // Head circle or barbell/dumbbell weights
    for (const item of loads || []) {
      const px = toPx(item.x);
      const py = toPy(item.y);
      const r = (item.radiusPx || 16) * strokeScale;
      ctx.save();
      ctx.fillStyle = item.fill || '#334155';
      ctx.strokeStyle = item.stroke || '#0F172A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (item.label) {
        ctx.fillStyle = item.textColor || '#FFFFFF';
        ctx.font = `700 ${Math.max(10, fontSize - 1)}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.label, px, py + 0.5);
      }
      ctx.restore();
    }

    // Joint circles
    for (const j of joints || []) {
      const px = toPx(j.x);
      const py = toPy(j.y);
      ctx.save();
      ctx.fillStyle = j.fill || '#FFFFFF';
      ctx.strokeStyle = j.stroke || '#003366';
      ctx.lineWidth = 2.5 * strokeScale;
      ctx.beginPath();
      ctx.arc(px, py, (j.radiusPx || 6.5) * strokeScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (j.label) {
        ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = j.align || 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(j.label, px + (j.dx || 11), py + (j.dy || 0));
      }
      ctx.restore();
    }

    // Joint torque arcs
    for (const arc of torqueArcs || []) {
      drawTorqueArc(ctx, toPx(arc.x), toPy(arc.y), (arc.radiusPx || 24) * strokeScale, arc.momentNm, {
        color: arc.color || '#D55E00',
        label: arc.label,
        fontSize,
      });
    }

    // Force vectors
    for (const v of vectors || []) {
      const px1 = toPx(v.x);
      const py1 = toPy(v.y);
      const px2 = px1 + v.vxPx * strokeScale;
      const py2 = py1 - v.vyPx * strokeScale;
      drawArrow(ctx, px1, py1, px2, py2, {
        color: v.color || '#D55E00',
        width: (v.width || 3) * strokeScale,
        headLen: (v.headLen || 11) * strokeScale,
        dash: v.dash || [],
      });
      if (v.label) {
        drawPillLabel(ctx, px2 + (v.lx || 0), py2 + (v.ly || 0), v.label, {
          border: v.color || '#D55E00',
          color: v.color || '#D55E00',
          fontSize,
        });
      }
    }

    // Optional top corner badges
    for (const b of badges || []) {
      drawPillLabel(ctx, b.x ?? cssW - 96, b.y ?? 22, b.text, {
        bg: b.bg || '#FDF6E3',
        border: b.border || '#C59B27',
        color: b.color || '#7D5E00',
        fontSize,
      });
    }

    ctx.restore();
  }
}
