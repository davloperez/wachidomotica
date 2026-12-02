/**
 * Gráficas propias en SVG, ligeras y con el estilo tranquilo del panel:
 * área suavizada, barras redondeadas, anillo, línea de actividad y flujo de energía.
 * Todas se adaptan al ancho disponible (ResizeObserver) y usan las variables de color del tema.
 */
import { LitElement, css, html, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { mdiHomeOutline, mdiSolarPower, mdiTransmissionTower } from "@mdi/js";
import type { Point, Span } from "../lib/data";
import { fmt, svgIcon } from "../lib/ha";

/** Base para gráficas que necesitan conocer su ancho real. */
class Sized extends LitElement {
  @state() protected w = 300;
  private ro?: ResizeObserver;
  connectedCallback(): void {
    super.connectedCallback();
    this.ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w > 0 && Math.abs(w - this.w) > 1) this.w = w;
    });
    this.ro.observe(this);
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ro?.disconnect();
  }
}

/** Curva suave (Catmull-Rom → Bézier) que pasa por todos los puntos. */
function smoothPath(pts: [number, number][]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const t = 0.18;
    const c1 = [p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t];
    const c2 = [p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

let uid = 0;

export interface AreaSeries {
  data: Point[];
  /** Color CSS (variable), p. ej. "var(--sage)" */
  color: string;
  label?: string;
  unit?: string;
  /** Eje propio (escala independiente, se rotula a la derecha) */
  own?: boolean;
  /** Trazo discontinuo (ayuda a distinguir series cuando hay varias) */
  dash?: string;
  /** Rellenar el área bajo la curva (por defecto solo la primera serie) */
  area?: boolean;
}

/** Marcas de hora redondas (cada 1, 2, 3, 4, 6, 12 h o cada día…) según el ancho disponible. */
const STEPS_H = [1, 2, 3, 4, 6, 12, 24, 48, 96, 168];
function timeTicks(t0: number, t1: number, maxCount: number): { ticks: number[]; step: number } {
  const span = t1 - t0;
  const step = STEPS_H.find((h) => span / (h * 3600_000) <= maxCount) ?? 168;
  return { ticks: alignedTicks(t0, t1, step), step };
}

/** Marcas alineadas a horas (o medianoches) múltiplos de `step` horas. */
function alignedTicks(t0: number, t1: number, step: number): number[] {
  const d = new Date(t0);
  if (step < 24) {
    d.setMinutes(0, 0, 0);
    while (d.getHours() % step !== 0 || d.getTime() < t0) d.setHours(d.getHours() + 1);
  } else {
    d.setHours(0, 0, 0, 0);
    if (d.getTime() < t0) d.setDate(d.getDate() + 1);
  }
  const ticks: number[] = [];
  while (d.getTime() <= t1 + 1 && ticks.length < 60) {
    ticks.push(d.getTime());
    if (step < 24) d.setHours(d.getHours() + step);
    else d.setDate(d.getDate() + step / 24);
  }
  return ticks;
}

/** Marcas "bonitas" (1, 2, 2,5, 5 × 10ⁿ) dentro de [lo, hi]. */
function niceTicks(lo: number, hi: number, n: number): { ticks: number[]; step: number } {
  const raw = Math.max(1e-9, (hi - lo) / n);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step)
    ticks.push(Math.abs(v) < 1e-9 ? 0 : v);
  return { ticks, step };
}
const decimals = (step: number) => {
  let d = 0;
  while (d < 3 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-9) d++;
  return d;
};

const hourLabel = (t: number) =>
  new Date(t).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const dayLabel = (t: number) => new Date(t).toLocaleDateString("es-ES", { weekday: "short", day: "numeric" });
const fullLabel = (t: number) =>
  new Date(t).toLocaleString("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const fsScale = (el: Element) => parseFloat(getComputedStyle(el).getPropertyValue("--fs-scale")) || 1;

interface TipRow {
  color: string;
  label: string;
  value: string;
}
/** Globo con los valores bajo el puntero/dedo; opaco, sin sombras ni transparencias. */
function tooltip(x: number, W: number, title: string, rows: TipRow[]) {
  const side =
    x < 90
      ? "left:" + (x + 12) + "px"
      : x > W - 90
        ? "left:" + (x - 12) + "px;transform:translateX(-100%)"
        : "left:" + x + "px;transform:translateX(-50%)";
  return html`<div class="tip" style=${side}>
    <b class="tip-t">${title}</b>
    ${rows.map(
      (r) =>
        html`<span class="tip-r"
          ><i style="background:${r.color}"></i>${r.label ? html`<span>${r.label}</span>` : nothing}<b
            >${r.value}</b
          ></span
        >`,
    )}
  </div>`;
}
const tipCss = css`
  .wrap {
    position: relative;
  }
  svg {
    touch-action: pan-y;
  }
  .tip {
    position: absolute;
    top: 0;
    z-index: 3;
    display: grid;
    gap: 3px;
    padding: 6px 9px;
    border-radius: 10px;
    border: 1px solid var(--grid-line);
    background: var(--glass-strong);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: calc(12px * var(--fs-scale));
    pointer-events: none;
    white-space: nowrap;
  }
  .tip-t {
    color: var(--text-muted);
    font-weight: 600;
  }
  .tip-t::first-letter {
    text-transform: uppercase;
  }
  .tip-r {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .tip-r i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .tip-r b {
    margin-left: auto;
    padding-left: 8px;
  }
`;

@customElement("fv2-area-chart")
export class AreaChart extends Sized {
  @property({ attribute: false }) series: AreaSeries[] = [];
  @property({ type: Number }) height = 120;
  @property({ type: Number }) digits = 1;
  /** Leyenda con mínimo, máximo y variación de cada serie (para saber cuánto ha cambiado de verdad) */
  @property({ type: Boolean }) legend = true;
  /** Mostrar la variación entre el primer y el último valor (no tiene sentido en consumos a ratos) */
  @property({ type: Boolean }) trend = true;
  /** Posición (px) del puntero sobre la gráfica, para el globo de valores */
  @state() private hoverPx?: number;
  private uidA = `a${uid++}`;

  private move = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    this.hoverPx = e.clientX - r.left;
  };
  private leave = (e: PointerEvent) => {
    if (e.pointerType === "mouse") this.hoverPx = undefined;
  };

  render() {
    const W = this.w;
    const H = this.height;
    const fs = fsScale(this);
    const live = this.series.filter((s) => s.data.length > 1);
    const all = live.flatMap((s) => s.data);
    if (all.length < 2) return html`<div class="empty" style="height:${H}px">Sin datos todavía</div>`;
    const single = live.length === 1;
    const t0 = Math.min(...all.map((p) => p[0]));
    const t1 = Math.max(...all.map((p) => p[0]));
    const domain = (data: Point[]): [number, number] => {
      let lo = Math.min(...data.map((p) => p[1]));
      let hi = Math.max(...data.map((p) => p[1]));
      if (hi - lo < 1e-6) {
        lo -= 1;
        hi += 1;
      }
      const m = (hi - lo) * 0.12;
      hi += m;
      // Potencias y porcentajes parten de cero; el resto (temperatura…) se ajusta a su rango
      lo = lo >= 0 && lo <= hi * 0.35 ? 0 : lo - m;
      return [lo, hi];
    };
    // La escala común solo cuenta las series sin eje propio (si no, un % aplasta a los kW)
    const sharedS = live.filter((s) => !s.own);
    const ownS = live.filter((s) => s.own);
    const sharedDom = domain((sharedS.length ? sharedS : live).flatMap((s) => s.data));
    const dom = (s: AreaSeries) =>
      s.own && (sharedS.length || live.length > 1) ? domain(s.data) : sharedDom;
    const leftS = sharedS[0] ?? ownS[0];
    const rightS = sharedS.length ? ownS[0] : ownS[1];

    const nY = H >= 170 ? 6 : H >= 110 ? 5 : H >= 80 ? 3 : 2;
    const axis = (s: AreaSeries | undefined) => {
      if (!s) return undefined;
      const [lo, hi] = dom(s);
      const { ticks, step } = niceTicks(lo, hi, nY);
      const dec = decimals(step);
      const unit = s.unit?.trim() ?? "";
      const labels = ticks.map((v) => `${fmt(v, dec)}${unit ? " " + unit : ""}`);
      const width = Math.max(...labels.map((l) => l.length)) * 6.3 * fs + 8;
      return { s, lo, hi, ticks, labels, width };
    };
    const left = axis(leftS);
    const right = axis(rightS);
    const pad = { l: Math.max(8, left?.width ?? 8), r: Math.max(16, right ? right.width : 16), t: 14, b: 22 };
    const plotW = W - pad.l - pad.r;
    const plotH = H - pad.t - pad.b;
    const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * plotW;
    const yOf = (s: AreaSeries) => {
      const [lo, hi] = dom(s);
      return (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * plotH;
    };
    const { ticks: tt, step: tStep } = timeTicks(t0, t1, Math.max(2, Math.floor(plotW / (46 * fs))));
    // Marcas pequeñas intermedias (cada hora, o cada 6 h si las grandes son diarias)
    const minor = alignedTicks(t0, t1, tStep < 24 ? 1 : 6).filter((t) => !tt.includes(t));
    const multiDay = t1 - t0 > 30 * 3600_000;
    const tLabel = (t: number) =>
      tStep >= 24 || (multiDay && new Date(t).getHours() === 0) ? dayLabel(t) : hourLabel(t);

    // Etiquetas del último valor (solo con una serie: con varias va en la leyenda y el globo)
    const usedY: number[] = [];
    const labelY = (y: number) => {
      let v = Math.max(10, y - 12);
      while (usedY.some((u) => Math.abs(u - v) < 14)) v += 14;
      usedY.push(v);
      return v;
    };

    // Globo: instante más cercano al puntero
    let hoverT: number | undefined;
    if (this.hoverPx !== undefined) {
      const ref = live.reduce((a, b) => (b.data.length > a.data.length ? b : a));
      const target = t0 + ((Math.min(W - pad.r, Math.max(pad.l, this.hoverPx)) - pad.l) / plotW) * (t1 - t0);
      hoverT = ref.data.reduce(
        (best, p) => (Math.abs(p[0] - target) < Math.abs(best - target) ? p[0] : best),
        ref.data[0][0],
      );
    }
    const tol = ((t1 - t0) / Math.max(1, Math.max(...live.map((s) => s.data.length)) - 1)) * 1.6;
    const near = (s: AreaSeries) => {
      if (hoverT === undefined) return undefined;
      const p = s.data.reduce(
        (best, q) => (Math.abs(q[0] - hoverT!) < Math.abs(best[0] - hoverT!) ? q : best),
        s.data[0],
      );
      return Math.abs(p[0] - hoverT) <= tol ? p : undefined;
    };

    return html`
      <div class="wrap">
        <svg
          width=${W}
          height=${H}
          viewBox="0 0 ${W} ${H}"
          @pointermove=${this.move}
          @pointerdown=${this.move}
          @pointerleave=${this.leave}
        >
          ${(left?.ticks ?? []).map(
            (v, i) =>
              svg`<line x1=${pad.l} x2=${W - pad.r} y1=${yOf(left!.s)(v)} y2=${yOf(left!.s)(v)} class=${v === left!.lo ? "base" : "grid"}/>
                <text x=${pad.l - 6} y=${yOf(left!.s)(v) + 3.5} text-anchor="end" class="axis" fill=${single || !left!.s.own ? "var(--text-faint)" : left!.s.color}>${left!.labels[i]}</text>`,
          )}
          ${
            left && left.lo !== left.ticks[0]
              ? svg`<line x1=${pad.l} x2=${W - pad.r} y1=${pad.t + plotH} y2=${pad.t + plotH} class="base"/>`
              : nothing
          }
          ${(right?.ticks ?? []).map(
            (v, i) =>
              svg`${v === right!.lo ? nothing : svg`<line x1=${pad.l} x2=${W - pad.r} y1=${yOf(right!.s)(v)} y2=${yOf(right!.s)(v)} class="grid"/>`}<text x=${W - pad.r + 6} y=${yOf(right!.s)(v) + 3.5} text-anchor="start" class="axis" fill=${right!.s.color}>${right!.labels[i]}</text>`,
          )}
          ${minor.length < 100 ? minor.map((t) => svg`<line x1=${x(t)} x2=${x(t)} y1=${pad.t + plotH} y2=${pad.t + plotH + 4} class="minor"/>`) : nothing}
          ${tt.map(
            (t) =>
              svg`<line x1=${x(t)} x2=${x(t)} y1=${pad.t} y2=${pad.t + plotH} class="vgrid"/>
                <text x=${x(t)} y=${H - 5} text-anchor="middle" class="tick">${tLabel(t)}</text>`,
          )}
          ${live.map((s) => {
            const i = this.series.indexOf(s);
            const y = yOf(s);
            const pts = s.data.map((p): [number, number] => [x(p[0]), y(p[1])]);
            const line = smoothPath(pts);
            const base = pad.t + plotH;
            const area = `${line} L${pts[pts.length - 1][0]},${base} L${pts[0][0]},${base} Z`;
            const last = pts[pts.length - 1];
            const lastV = s.data[s.data.length - 1][1];
            const gid = `${this.uidA}-${i}`;
            const fill = s.area ?? (single || s === live[0]);
            return svg`
              <defs>
                <linearGradient id=${gid} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color=${s.color} stop-opacity=${single ? 0.35 : 0.22}/>
                  <stop offset="1" stop-color=${s.color} stop-opacity="0"/>
                </linearGradient>
              </defs>
              ${fill ? svg`<path d=${area} fill="url(#${gid})" class="area"/>` : nothing}
              <path d=${line} fill="none" stroke=${s.color} stroke-width=${single ? 2.4 : 2.2} stroke-linecap="round" stroke-linejoin="round" stroke-dasharray=${s.dash ?? nothing} class=${s.dash ? "line dashed" : "line"}/>
              <circle cx=${last[0]} cy=${last[1]} r=${single ? 4.5 : 3.5} fill=${s.color} class="dot"/>
              ${single ? svg`<circle cx=${last[0]} cy=${last[1]} r="9" fill=${s.color} opacity="0.18" class="halo"/>` : nothing}
              ${single ? this.extremes(s, pts, last[0], pad) : nothing}
              ${single ? svg`<text x=${Math.min(last[0], W - 8)} y=${labelY(last[1])} text-anchor="end" class="val" fill=${s.color}>${fmt(lastV, this.digits)}${s.unit ?? ""}</text>` : nothing}
            `;
          })}
          ${
            hoverT !== undefined
              ? svg`<line x1=${x(hoverT)} x2=${x(hoverT)} y1=${pad.t} y2=${pad.t + plotH} class="cursor"/>
                ${live.map((s) => {
                  const p = near(s);
                  return p
                    ? svg`<circle cx=${x(p[0])} cy=${yOf(s)(p[1])} r="4.5" class="ext" stroke=${s.color}/>`
                    : nothing;
                })}`
              : nothing
          }
        </svg>
        ${
          hoverT !== undefined
            ? tooltip(
                x(hoverT),
                W,
                fullLabel(hoverT),
                live.flatMap((s) => {
                  const p = near(s);
                  return p
                    ? [
                        {
                          color: s.color,
                          label: s.label ?? "",
                          value: `${fmt(p[1], this.digits)}${s.unit ?? ""}`,
                        },
                      ]
                    : [];
                }),
              )
            : nothing
        }
      </div>
      ${this.legend ? this.renderLegend() : nothing}
    `;
  }

  /** Marca el máximo y el mínimo de la curva (si no están pegados al último punto). */
  private extremes(s: AreaSeries, pts: [number, number][], lastX: number, pad: { l: number; r: number }) {
    const vals = s.data.map((p) => p[1]);
    const iMax = vals.indexOf(Math.max(...vals));
    const iMin = vals.indexOf(Math.min(...vals));
    if (iMax === iMin) return nothing;
    const last = vals.length - 1;
    const W = this.w;
    const mark = (i: number, above: boolean) => {
      if (i === last) return nothing;
      const [px, py] = pts[i];
      const anchor = px < pad.l + 30 ? "start" : px > W - pad.r - 30 ? "end" : "middle";
      const showText = Math.abs(px - lastX) > 42;
      return svg`<circle cx=${px} cy=${py} r="3" class="ext" stroke=${s.color}/>
        ${showText ? svg`<text x=${px} y=${above ? py - 7 : py + 14} text-anchor=${anchor} class="extv" fill=${s.color}>${fmt(vals[i], this.digits)}${s.unit?.trim() ?? ""}</text>` : nothing}`;
    };
    return svg`${mark(iMax, true)}${mark(iMin, false)}`;
  }

  private renderLegend() {
    const rows = this.series.filter((s) => s.data.length > 1);
    if (!rows.length) return nothing;
    return html`<div class="legend">
      ${rows.map((s) => {
        const vals = s.data.map((p) => p[1]);
        const unit = s.unit ?? "";
        const delta = vals[vals.length - 1] - vals[0];
        const flat = Math.abs(delta) < Math.pow(10, -this.digits) / 2;
        const hours = Math.round((s.data[s.data.length - 1][0] - s.data[0][0]) / 3600_000);
        return html`<span class="lg">
          <i style="background:${s.color}"></i>
          ${s.label ? html`<b>${s.label}</b>` : nothing}
          ${rows.length > 1 ? html`<span class="now">${fmt(vals[vals.length - 1], this.digits)}${unit}</span>` : nothing}
          <span>${fmt(Math.min(...vals), this.digits)}–${fmt(Math.max(...vals), this.digits)}${unit}</span>
          ${
            this.trend
              ? html` <span class="delta ${flat ? "" : delta > 0 ? "up" : "down"}"
                  >${flat ? "=" : delta > 0 ? "▲ +" : "▼ −"}${flat ? "" : fmt(Math.abs(delta), this.digits)}${flat ? " estable" : unit}
                  ${hours ? `en ${hours} h` : ""}</span
                >`
              : nothing
          }
        </span>`;
      })}
    </div>`;
  }

  static styles = [
    tipCss,
    css`
      :host {
        display: block;
        width: 100%;
      }
      svg {
        display: block;
        overflow: visible;
      }
      .axis {
        font-size: calc(10.5px * var(--fs-scale));
        font-family: var(--font-ui);
      }
      .ext {
        fill: var(--glass-strong);
        stroke-width: 1.6;
      }
      .extv {
        font-size: calc(10.5px * var(--fs-scale));
        font-weight: 600;
        font-family: var(--font-ui);
        paint-order: stroke;
        stroke: var(--glass-strong);
        stroke-width: 3px;
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 16px;
        margin-top: 8px;
        font-size: calc(12px * var(--fs-scale));
        font-family: var(--font-ui);
        color: var(--text-muted);
      }
      .lg {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 2px 5px;
      }
      .lg i {
        width: 10px;
        height: 10px;
        border-radius: 50%;
      }
      .lg b,
      .lg .now {
        color: var(--text);
        font-weight: 600;
      }
      .delta {
        color: var(--text-faint);
      }
      .delta.up,
      .delta.down {
        color: var(--text);
        font-weight: 600;
      }
      .grid {
        stroke: var(--track);
        stroke-width: 1;
        opacity: 0.55;
        stroke-dasharray: 3 5;
      }
      .base {
        stroke: var(--track);
      }
      .minor {
        stroke: var(--text-faint);
      }
      .vgrid {
        stroke: var(--grid-line);
      }
      .cursor {
        stroke: var(--text-faint);
        stroke-dasharray: 2 3;
      }
      .tick {
        fill: var(--text-faint);
        font-size: calc(10.5px * var(--fs-scale));
        font-family: var(--font-ui);
      }
      .val {
        font-size: calc(12px * var(--fs-scale));
        font-weight: 700;
        font-family: var(--font-ui);
      }
      .line {
        stroke-dasharray: 2000;
        stroke-dashoffset: 2000;
        animation: draw 1.6s var(--ease) forwards;
      }
      .line.dashed {
        stroke-dasharray: 7 5;
        stroke-dashoffset: 0;
        animation: fade 1.2s var(--ease) both;
      }
      .area {
        opacity: 0;
        animation: fade 1.2s 0.4s var(--ease) forwards;
      }
      .halo {
        transform-box: fill-box;
        transform-origin: center;
        animation: breathe 2.8s ease-in-out infinite;
      }
      @keyframes draw {
        to {
          stroke-dashoffset: 0;
        }
      }
      @keyframes fade {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }
      @keyframes breathe {
        50% {
          transform: scale(1.5);
          opacity: 0.05;
        }
      }
      .empty {
        display: grid;
        place-items: center;
        color: var(--text-faint);
        font-size: var(--fs-small);
        border: 1px dashed var(--track);
        border-radius: 14px;
      }
    `,
  ];
}

export interface Bar {
  label: string;
  values: number[];
  /** Barra destacada (hoy) */
  current?: boolean;
  /** Título del globo al pasar el ratón / tocar (por defecto, la etiqueta) */
  title?: string;
}

/** Barras agrupadas con esquinas redondeadas; la barra actual va rayada como "en curso". */
@customElement("fv2-bar-chart")
export class BarChart extends Sized {
  @property({ attribute: false }) bars: Bar[] = [];
  @property({ attribute: false }) colors: string[] = ["var(--amber)", "var(--sage)"];
  /** Nombre de cada serie (para el globo) */
  @property({ attribute: false }) names: string[] = [];
  @property({ type: Number }) height = 110;
  @property() unit = "";
  @state() private hoverIdx?: number;
  private uidB = `b${uid++}`;

  private move = (e: PointerEvent) => {
    const el = e.currentTarget as SVGElement;
    const r = el.getBoundingClientRect();
    const px = e.clientX - r.left;
    const g = this.gutter();
    const slot = (this.w - g.l - g.r) / Math.max(1, this.bars.length);
    this.hoverIdx = Math.max(0, Math.min(this.bars.length - 1, Math.floor((px - g.l) / slot)));
  };
  private leave = (e: PointerEvent) => {
    if (e.pointerType === "mouse") this.hoverIdx = undefined;
  };

  /** Con altura suficiente hay eje vertical con valores a la izquierda. */
  private gutter() {
    if (this.height < 90) return { l: 0, r: 0 };
    const max = Math.max(0.001, ...this.bars.flatMap((b) => b.values));
    const { step } = niceTicks(0, max, 3);
    const top = Math.ceil(max / step - 1e-9) * step;
    const dec = decimals(step);
    return { l: `${fmt(top, dec)}`.length * 6.3 * fsScale(this) + 10, r: 0 };
  }

  render() {
    const W = this.w;
    const H = this.height;
    const fs = fsScale(this);
    const padB = 20;
    const padT = 16;
    const n = this.bars.length;
    if (!n) return html`<div class="empty" style="height:${H}px">Sin datos todavía</div>`;
    const k = Math.max(1, ...this.bars.map((b) => b.values.length));
    const rawMax = Math.max(0.001, ...this.bars.flatMap((b) => b.values));
    const axis = H >= 90;
    const { ticks, step } = niceTicks(0, rawMax, 3);
    const dec = decimals(step);
    const max = axis ? Math.max(step, Math.ceil(rawMax / step - 1e-9) * step) : rawMax;
    const g = this.gutter();
    const plotW = W - g.l - g.r;
    const slot = plotW / n;
    const gap = Math.min(4, slot * 0.06);
    const bw = Math.min(16, (slot * 0.62 - gap * (k - 1)) / k);
    const plotH = H - padB - padT;
    const peak = this.bars.reduce((best, b, i) => (b.values[0] > this.bars[best].values[0] ? i : best), 0);
    // Etiquetas del eje X: si todas tienen texto y no caben, se muestra una de cada k (contando desde la última)
    const labelled = this.bars.filter((b) => b.label).length;
    const maxLen = Math.max(1, ...this.bars.map((b) => b.label.length));
    const every = labelled === n ? Math.max(1, Math.ceil((maxLen * 6.5 * fs + 10) / slot)) : 1;
    const showLabel = (b: Bar, i: number) => !!b.label && (b.current || (n - 1 - i) % every === 0);
    const curIdx = this.bars.findIndex((b) => b.current);
    const hov = this.hoverIdx !== undefined && this.hoverIdx < n ? this.hoverIdx : undefined;
    const vf = (v: number) => `${fmt(v, v < 10 ? 1 : 0)}${this.unit ? " " + this.unit : ""}`;
    return html`
      <div class="wrap">
        <svg
          width=${W}
          height=${H}
          viewBox="0 0 ${W} ${H}"
          @pointermove=${this.move}
          @pointerdown=${this.move}
          @pointerleave=${this.leave}
        >
          <defs>
            ${this.colors.map(
              (c, i) => svg`
              <pattern id="${this.uidB}-s${i}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill=${c} opacity="0.35"/>
                <rect width="3" height="6" fill=${c}/>
              </pattern>`,
            )}
          </defs>
          ${
            axis
              ? ticks
                  .filter((v) => v <= max + 1e-9)
                  .map((v) => {
                    const y = H - padB - (v / max) * plotH;
                    return svg`<line x1=${g.l} x2=${W} y1=${y} y2=${y} class=${v === 0 ? "base" : "grid"}/>
                      <text x=${g.l - 6} y=${y + 3.5} text-anchor="end" class="axis">${fmt(v, dec)}</text>`;
                  })
              : nothing
          }
          ${hov !== undefined ? svg`<rect x=${g.l + slot * hov} y=${padT - 4} width=${slot} height=${plotH + 4} rx="6" class="hov"/>` : nothing}
          ${this.bars.map((b, i) => {
            const cx = g.l + slot * i + slot / 2;
            const groupW = bw * k + gap * (k - 1);
            return svg`
              ${b.values.map((v, j) => {
                const h = Math.max(3, (v / max) * plotH);
                const x = cx - groupW / 2 + j * (bw + gap);
                const fill = b.current ? `url(#${this.uidB}-s${j})` : this.colors[j];
                return svg`<rect x=${x} y=${H - padB - h} width=${bw} height=${h} rx=${Math.min(6, bw / 2)} fill=${fill}
                  class="bar" style="animation-delay:${i * 40 + j * 20}ms; transform-origin:${x + bw / 2}px ${H - padB}px"/>`;
              })}
              ${
                (i === peak || b.current) &&
                hov === undefined &&
                (i === curIdx || curIdx < 0 || Math.abs(i - curIdx) > 1)
                  ? svg`<text x=${cx} y=${H - padB - (b.values[0] / max) * plotH - 5} text-anchor="middle" class="val">${fmt(b.values[0], b.values[0] < 10 ? 1 : 0)}</text>`
                  : nothing
              }
              ${showLabel(b, i) ? svg`<text x=${cx} y=${H - 4} text-anchor="middle" class="tick ${b.current ? "cur" : ""}">${b.label}</text>` : nothing}
            `;
          })}
        </svg>
        ${
          hov !== undefined
            ? tooltip(
                g.l + slot * hov + slot / 2,
                W,
                this.bars[hov].title ?? this.bars[hov].label,
                this.bars[hov].values.map((v, j) => ({
                  color: this.colors[j],
                  label: this.names[j] ?? "",
                  value: vf(v),
                })),
              )
            : nothing
        }
      </div>
    `;
  }

  static styles = [
    tipCss,
    css`
      :host {
        display: block;
        width: 100%;
      }
      svg {
        display: block;
        overflow: visible;
      }
      .bar {
        transform: scaleY(0);
        animation: grow 900ms var(--ease) forwards;
      }
      @keyframes grow {
        to {
          transform: scaleY(1);
        }
      }
      .axis {
        fill: var(--text-faint);
        font-size: calc(10.5px * var(--fs-scale));
        font-family: var(--font-ui);
      }
      .grid {
        stroke: var(--track);
        opacity: 0.55;
        stroke-dasharray: 3 5;
      }
      .base {
        stroke: var(--track);
      }
      .hov {
        fill: var(--grid-line);
      }
      .tick {
        fill: var(--text-faint);
        font-size: calc(10.5px * var(--fs-scale));
        font-family: var(--font-ui);
      }
      .tick.cur {
        fill: var(--text);
        font-weight: 700;
      }
      .val {
        fill: var(--text-muted);
        font-size: calc(10.5px * var(--fs-scale));
        font-weight: 700;
        font-family: var(--font-ui);
      }
      .empty {
        display: grid;
        place-items: center;
        color: var(--text-faint);
        font-size: var(--fs-small);
        border: 1px dashed var(--track);
        border-radius: 14px;
      }
    `,
  ];
}

/** Anillo de progreso con contenido centrado (slot). */
@customElement("fv2-ring")
export class Ring extends LitElement {
  @property({ type: Number }) value = 0;
  @property({ type: Number }) size = 120;
  @property({ type: Number }) stroke = 10;
  @property() color = "var(--sage)";
  /** Arco abierto por abajo (como un termostato) */
  @property({ type: Boolean }) gauge = false;

  render() {
    const r = (this.size - this.stroke) / 2;
    const c = 2 * Math.PI * r;
    const span = this.gauge ? 0.75 : 1;
    const v = Math.max(0, Math.min(100, this.value)) / 100;
    const rot = this.gauge ? 135 : -90;
    return html`
      <svg width=${this.size} height=${this.size} viewBox="0 0 ${this.size} ${this.size}">
        <g transform="rotate(${rot} ${this.size / 2} ${this.size / 2})">
          <circle
            cx=${this.size / 2}
            cy=${this.size / 2}
            r=${r}
            class="track"
            stroke-width=${this.stroke}
            stroke-dasharray="${c * span} ${c}"
          />
          <circle
            cx=${this.size / 2}
            cy=${this.size / 2}
            r=${r}
            class="arc"
            stroke=${this.color}
            stroke-width=${this.stroke}
            stroke-dasharray="${c * span * v} ${c}"
          />
        </g>
      </svg>
      <div class="center"><slot></slot></div>
    `;
  }

  static styles = css`
    :host {
      position: relative;
      display: inline-grid;
      place-items: center;
    }
    svg {
      display: block;
    }
    circle {
      fill: none;
      stroke-linecap: round;
    }
    .track {
      stroke: var(--track);
    }
    .arc {
      transition: stroke-dasharray 1.2s var(--ease);
    }
    .center {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      text-align: center;
    }
  `;
}

export interface TimelineRow {
  label: string;
  spans: Span[];
  color?: string;
  /** Estados que cuentan como "activo" */
  active?: string[];
}

/** Línea de actividad de hoy: cuándo ha estado encendida cada luz/abierta cada persiana. */
@customElement("fv2-timeline")
export class Timeline extends Sized {
  @property({ attribute: false }) rows: TimelineRow[] = [];
  @property({ type: Number }) from = 0;
  @property({ type: Number }) to = 0;

  render() {
    const W = this.w;
    const labelW = Math.min(110, W * 0.32);
    const rowH = 22;
    const H = this.rows.length * rowH + 18;
    const from = this.from;
    const to = Math.max(this.to, from + 1);
    const x = (t: number) => labelW + ((Math.min(to, Math.max(from, t)) - from) / (to - from)) * (W - labelW);
    const hours: number[] = [];
    // Marcas cada 6 h (0, 6, 12, 18) dentro del intervalo, aunque no empiece a medianoche
    const first = new Date(from);
    first.setHours(Math.ceil(first.getHours() / 6) * 6, 0, 0, 0);
    if (first.getTime() < from) first.setHours(first.getHours() + 6);
    for (let t = first.getTime(); t <= to; t += 6 * 3600_000) hours.push(t);
    return html`
      <svg width=${W} height=${H} viewBox="0 0 ${W} ${H}">
        ${hours.map(
          (t) => svg`
          <line x1=${x(t)} x2=${x(t)} y1="0" y2=${H - 16} class="grid"/>
          <text x=${x(t)} y=${H - 3} text-anchor="middle" class="tick">${new Date(t).getHours()}h</text>`,
        )}
        ${this.rows.map((row, i) => {
          const y = i * rowH;
          const active = row.active ?? ["on", "open", "playing", "cleaning", "heat", "cool"];
          return svg`
            <text x="0" y=${y + 15} class="label">${row.label}</text>
            <rect x=${labelW} y=${y + 7} width=${W - labelW} height="8" rx="4" class="track"/>
            ${row.spans
              .filter((s) => active.includes(s.state) && s.to > from)
              .map(
                (s, j) =>
                  svg`<rect x=${x(s.from)} y=${y + 5} width=${Math.max(3, x(s.to) - x(s.from))} height="12" rx="6"
                    fill=${row.color ?? "var(--amber)"} class="span" style="animation-delay:${i * 80 + j * 20}ms"/>`,
              )}
          `;
        })}
        <line x1=${x(Date.now())} x2=${x(Date.now())} y1="0" y2=${H - 16} class="now" />
      </svg>
    `;
  }

  static styles = css`
    :host {
      display: block;
      width: 100%;
    }
    svg {
      display: block;
      overflow: visible;
    }
    .label {
      fill: var(--text-muted);
      font-size: calc(11.5px * var(--fs-scale));
      font-weight: 600;
      font-family: var(--font-ui);
    }
    .tick {
      fill: var(--text-faint);
      font-size: calc(10px * var(--fs-scale));
      font-family: var(--font-ui);
    }
    .grid {
      stroke: var(--grid-line);
    }
    .track {
      fill: var(--track);
      opacity: 0.6;
    }
    .now {
      stroke: var(--terracotta);
      stroke-width: 1.5;
      stroke-dasharray: 2 3;
    }
    .span {
      opacity: 0;
      animation: fade 700ms var(--ease) forwards;
    }
    @keyframes fade {
      to {
        opacity: 0.9;
      }
    }
  `;
}

/**
 * Flujo de energía: placas, batería y red hacia la casa, con puntos que se mueven
 * en el sentido real de la energía y a una velocidad que depende de la potencia.
 */
@customElement("fv2-energy-flow")
export class EnergyFlow extends Sized {
  /** kW */
  @property({ type: Number }) pv = 0;
  /** kW, positivo = cargando */
  @property({ type: Number }) battery = 0;
  /** kW, positivo = vertiendo a la red (así lo reporta el sensor de Sigenergy), negativo = importando */
  @property({ type: Number }) grid = 0;
  @property({ type: Number }) load = 0;
  @property({ type: Number }) soc = 0;

  render() {
    const W = this.w;
    const H = 190;
    const node = (x: number, y: number) => ({ x, y });
    const home = node(W / 2, H / 2);
    const sun = node(W * 0.16, 36);
    const bat = node(W * 0.16, H - 36);
    const grid = node(W * 0.84, H / 2);
    const link = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      kw: number,
      color: string,
      reverse: boolean,
    ) => {
      const active = Math.abs(kw) > 0.02;
      const d = `M${a.x},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x},${b.y}`;
      const dur = Math.max(0.8, 4 - Math.abs(kw) * 0.6);
      return svg`
        <path d=${d} class="wire"/>
        ${
          active
            ? svg`<path d=${d} class="flow ${reverse ? "rev" : ""}" stroke=${color} style="animation-duration:${dur}s"/>`
            : nothing
        }`;
    };
    const circle = (
      n: { x: number; y: number },
      path: string,
      color: string,
      label: string,
      value: string,
      r = 26,
    ) => svg`
      <g transform="translate(${n.x} ${n.y})">
        <circle r=${r + 6} fill=${color} opacity="0.14"/>
        <circle r=${r} class="node" stroke=${color}/>
        <svg x="-11" y="-11" width="22" height="22" viewBox="0 0 24 24" fill=${color}>${svgIcon(path)}</svg>
        <text y=${r + 18} text-anchor="middle" class="lbl">${label}</text>
        <text y=${r + 33} text-anchor="middle" class="v">${value}</text>
      </g>`;
    return html`
      <svg width=${W} height=${H + 40} viewBox="0 -4 ${W} ${H + 40}">
        ${link(sun, home, this.pv, "var(--amber)", false)}
        ${link(bat, home, this.battery, "var(--sage)", this.battery > 0)}
        ${link(grid, home, this.grid, "var(--lilac)", this.grid > 0)}
        ${circle(sun, mdiSolarPower, "var(--amber)", "Solar", `${fmt(this.pv, 2)} kW`)}
        ${svg`
          <g transform="translate(${bat.x} ${bat.y})">
            <circle r="32" fill="var(--sage)" opacity="0.14"/>
            <circle r="26" class="node" stroke="var(--sage)"/>
            <rect x="-9" y="-13" width="18" height="26" rx="4" class="batt"/>
            <rect x="-6" y=${10 - 20 * (this.soc / 100)} width="12" height=${20 * (this.soc / 100)} rx="2" fill="var(--sage)"/>
            <rect x="-4" y="-16" width="8" height="3" rx="1" class="batt-cap"/>
            <text y="44" text-anchor="middle" class="lbl">Batería ${Math.round(this.soc)} %</text>
            <text y="59" text-anchor="middle" class="v">${this.battery > 0.02 ? "▲ " : this.battery < -0.02 ? "▼ " : ""}${fmt(Math.abs(this.battery), 2)} kW</text>
          </g>`}
        ${circle(grid, mdiTransmissionTower, "var(--lilac)", this.grid > 0.02 ? "Vertiendo" : "Red", `${fmt(Math.abs(this.grid), 2)} kW`)}
        ${circle(home, mdiHomeOutline, "var(--sky)", "Casa", `${fmt(this.load, 2)} kW`, 34)}
      </svg>
    `;
  }

  static styles = css`
    :host {
      display: block;
      width: 100%;
    }
    svg {
      display: block;
      overflow: visible;
    }
    .wire {
      fill: none;
      stroke: var(--track);
      stroke-width: 3;
    }
    .flow {
      fill: none;
      stroke-width: 3.5;
      stroke-linecap: round;
      stroke-dasharray: 2 16;
      animation: flow linear infinite;
    }
    .flow.rev {
      animation-direction: reverse;
    }
    @keyframes flow {
      to {
        stroke-dashoffset: -72;
      }
    }
    .node {
      fill: var(--glass-strong);
      stroke-width: 2;
    }
    .batt {
      fill: none;
      stroke: var(--sage);
      stroke-width: 2;
    }
    .batt-cap {
      fill: var(--sage);
    }
    .lbl {
      fill: var(--text-muted);
      font-size: calc(11px * var(--fs-scale));
      font-weight: 600;
      font-family: var(--font-ui);
    }
    .v {
      fill: var(--text);
      font-size: calc(13px * var(--fs-scale));
      font-weight: 700;
      font-family: var(--font-ui);
    }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    "fv2-area-chart": AreaChart;
    "fv2-bar-chart": BarChart;
    "fv2-ring": Ring;
    "fv2-timeline": Timeline;
    "fv2-energy-flow": EnergyFlow;
  }
}
