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

const decimals = (step: number) => {
  let d = 0;
  while (d < 3 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-9) d++;
  return d;
};

/** Rango de datos que debe cubrir un eje vertical. */
export interface AxisRange {
  min: number;
  max: number;
  /** El eje empieza en 0 (potencias, energías, porcentajes bajos) */
  zero?: boolean;
  /** Tope natural que no se debe rebasar si los datos no lo rebasan (100 en los %) */
  cap?: number;
  /** Amplitud mínima del eje, para que un ruido de décimas no parezca una montaña */
  minSpan?: number;
}

/** Escala de un eje: de `lo` a `hi` en `n` tramos iguales de `step` (todas las marcas son cifras redondas). */
export interface AxisScale {
  lo: number;
  hi: number;
  step: number;
  ticks: number[];
  dec: number;
  /** Fracción del eje ocupada por los datos (1 = ajuste perfecto) */
  fill: number;
}

/** Pasos redondos: 1, 2, 5 × 10ⁿ (y 25, 250… que también se leen bien). */
function niceSteps(raw: number): number[] {
  const e = Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const out: number[] = [];
  for (let k = e - 1; k <= e + 2; k++)
    for (const m of k >= 1 ? [1, 2, 2.5, 5] : [1, 2, 5]) out.push(m * 10 ** k);
  return out.filter((s) => s >= raw * 0.999).sort((a, b) => a - b);
}

/**
 * La escala más ajustada con exactamente `n` tramos: el menor paso redondo con el que
 * [suelo, suelo + n·paso] contiene los datos: la marca de abajo es una cifra redonda igual o menor que el mínimo
 * y la de arriba, igual o mayor que el máximo (sin rebasar los topes naturales: el 0 de las potencias y el 100 de los %).
 */
function fitScale(r: AxisRange, n: number): AxisScale | undefined {
  let { min, max } = r;
  const minSpan = r.minSpan ?? 0;
  if (max - min < minSpan) {
    const mid = (min + max) / 2;
    min = mid - minSpan / 2;
    max = mid + minSpan / 2;
    if (r.min >= 0 && min < 0) [min, max] = [0, max - min];
  }
  if (r.zero) min = 0;
  const dataSpan = Math.max(max - min, 1e-9);
  for (const step of niceSteps(dataSpan / n)) {
    let lo = r.zero ? 0 : Math.floor(min / step + 1e-9) * step;
    if (r.min >= 0 && lo < 0) lo = 0;
    const hi = lo + n * step;
    if (hi < max - 1e-9) continue;
    if (r.cap !== undefined && max <= r.cap && hi > r.cap + 1e-9) continue;
    const ticks = Array.from({ length: n + 1 }, (_, i) => {
      const v = Math.round((lo + i * step) / step) * step;
      return Math.abs(v) < 1e-9 ? 0 : v;
    });
    return { lo, hi, step, ticks, dec: decimals(step), fill: dataSpan / (hi - lo) };
  }
  return undefined;
}

/**
 * Escalas para uno o varios ejes con el **mismo número de marcas**, de modo que las líneas de la rejilla
 * coinciden con las marcas de todos los ejes. Prueba de `nMin` a `nMax` tramos y se queda con el que
 * mejor aprovecha la altura (prefiriendo más marcas a igualdad).
 */
export function alignedScales(ranges: AxisRange[], nMin: number, nMax: number): AxisScale[] {
  let best: { scales: AxisScale[]; score: number } | undefined;
  for (let n = Math.max(1, nMin); n <= Math.max(nMin, nMax); n++) {
    const scales = ranges.map((r) => fitScale(r, n));
    if (scales.some((s) => !s)) continue;
    const ok = scales as AxisScale[];
    const score = Math.min(...ok.map((s) => s.fill)) + 0.025 * n;
    if (!best || score > best.score + 1e-9) best = { scales: ok, score };
  }
  return best?.scales ?? ranges.map((r) => fitScale(r, Math.max(1, nMax)) ?? fitScale(r, 1)!);
}

/** Tramos del eje vertical según la altura útil: una marca cada ~14 px como mucho. */
function tickRange(plotH: number, fs: number): [number, number] {
  const nMax = Math.max(2, Math.min(10, Math.floor(plotH / (14 * fs))));
  return [Math.max(2, Math.ceil(nMax * 0.6)), nMax];
}

/** Caja de un rótulo en el SVG, para evitar solapes. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Ancho real de un texto con la fuente del panel (para colocar rótulos sin solapes). */
let measureCtx: CanvasRenderingContext2D | null | undefined;
function textWidth(el: Element, text: string, px: number, weight: number): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * px * 0.62;
  const family = getComputedStyle(el).getPropertyValue("--font-ui").trim() || "sans-serif";
  measureCtx.font = `${weight} ${px}px ${family}`;
  return measureCtx.measureText(text).width;
}
/** Se solapan (dejando `m` px de aire entre ambos). */
const hits = (a: Box, b: Box, m = 3) =>
  a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;

/**
 * Coloca rótulos sin que se pisen: cada uno prueba sus posiciones preferidas (arriba, abajo, a un lado…)
 * y se queda con la primera que cabe en `area` y no choca con nada ya colocado. Si no cabe en ninguna, se omite.
 */
class LabelPlacer {
  readonly placed: Box[] = [];
  constructor(private area: Box) {}
  /** Reserva un hueco (un punto marcado, un rótulo fijo) para que nada se le ponga encima. */
  block(b: Box) {
    this.placed.push(b);
  }
  place(candidates: Box[]): Box | undefined {
    const a = this.area;
    for (const c0 of candidates) {
      // dentro del área en horizontal se desliza; en vertical tiene que caber tal cual
      const c = { ...c0, x: Math.min(Math.max(c0.x, a.x), a.x + a.w - c0.w) };
      if (c.y < a.y || c.y + c.h > a.y + a.h) continue;
      if (this.placed.some((p) => hits(p, c))) continue;
      this.placed.push(c);
      return c;
    }
    return undefined;
  }
}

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
    // Ejes: la escala común solo cuenta las series sin eje propio (si no, un % aplasta a los kW)
    const sharedS = live.filter((s) => !s.own);
    const ownS = live.filter((s) => s.own);
    const hasOwn = (s: AreaSeries) => !!s.own && (sharedS.length > 0 || live.length > 1);
    const groups: AreaSeries[][] = [];
    const common = live.filter((s) => !hasOwn(s));
    if (common.length) groups.push(common);
    for (const s of live) if (hasOwn(s)) groups.push([s]);
    const rangeOf = (ss: AreaSeries[]): AxisRange => {
      const vals = ss.flatMap((s) => s.data.map((p) => p[1]));
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const pct = ss.every((s) => s.unit?.trim() === "%");
      return {
        min,
        max,
        // Potencias y porcentajes parten de cero; el resto (temperatura…) se ajusta a su rango
        zero: min >= 0 && min <= max * 0.35,
        cap: pct && max <= 100 ? 100 : undefined,
        minSpan: 2 * 10 ** -this.digits,
      };
    };
    const pad = { l: 8, r: 16, t: Math.round(16 * fs), b: Math.round(20 * fs) };
    const plotH = H - pad.t - pad.b;
    const [nMin, nMax] = tickRange(plotH, fs);
    const scales = alignedScales(groups.map(rangeOf), nMin, nMax);
    const scaleOf = (s: AreaSeries) => scales[groups.findIndex((g) => g.includes(s))];
    const leftS = sharedS[0] ?? ownS[0];
    const rightS = sharedS.length ? ownS[0] : ownS[1];

    const axis = (s: AreaSeries | undefined) => {
      if (!s) return undefined;
      const sc = scaleOf(s);
      const unit = s.unit?.trim() ?? "";
      const labels = sc.ticks.map((v) => `${fmt(v, sc.dec)}${unit ? " " + unit : ""}`);
      const width = Math.max(...labels.map((l) => l.length)) * 6.3 * fs + 8;
      return { s, sc, labels, width };
    };
    const left = axis(leftS);
    const right = axis(rightS);
    pad.l = Math.max(8, left?.width ?? 8);
    pad.r = Math.max(16, right ? right.width : 16);
    const plotW = W - pad.l - pad.r;
    const base = pad.t + plotH;
    const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * plotW;
    const yOf = (s: AreaSeries) => {
      const { lo, hi } = scaleOf(s);
      return (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * plotH;
    };
    // Las marcas de todos los ejes caen a la misma altura: una sola rejilla
    const gridN = scales[0].ticks.length - 1;
    const gridY = Array.from({ length: gridN + 1 }, (_, i) => base - (i / gridN) * plotH);
    const { ticks: tt, step: tStep } = timeTicks(t0, t1, Math.max(2, Math.floor(plotW / (46 * fs))));
    // Marcas pequeñas intermedias (cada hora, o cada 6 h si las grandes son diarias)
    const minor = alignedTicks(t0, t1, tStep < 24 ? 1 : 6).filter((t) => !tt.includes(t));
    const multiDay = t1 - t0 > 30 * 3600_000;
    const tLabel = (t: number) =>
      tStep >= 24 || (multiDay && new Date(t).getHours() === 0) ? dayLabel(t) : hourLabel(t);

    const marks = this.marks(live, single, x, yOf, {
      x: pad.l,
      y: 0,
      w: W - pad.l - (right ? pad.r : 2),
      h: H - 13 * fs,
    });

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
          ${gridY.map(
            (y, i) =>
              svg`<line x1=${pad.l} x2=${W - pad.r} y1=${y} y2=${y} class=${i === 0 ? "base" : "grid"}/>`,
          )}
          ${(left?.labels ?? []).map(
            (l, i) =>
              svg`<text x=${pad.l - 6} y=${gridY[i] + 3.5 * fs} text-anchor="end" class="axis" fill=${single || !left!.s.own ? "var(--text-faint)" : left!.s.color}>${l}</text>`,
          )}
          ${(right?.labels ?? []).map(
            (l, i) =>
              svg`<text x=${W - pad.r + 6} y=${gridY[i] + 3.5 * fs} text-anchor="start" class="axis" fill=${right!.s.color}>${l}</text>`,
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
            const area = `${line} L${pts[pts.length - 1][0]},${base} L${pts[0][0]},${base} Z`;
            const last = pts[pts.length - 1];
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
            `;
          })}
          ${marks}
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

  /**
   * Marca el máximo y el mínimo de **cada** serie (punto + valor) y, con una sola serie, el último valor.
   * Los rótulos se colocan con `LabelPlacer`: si el de una serie cae encima de otro (p. ej. dos mínimos en el
   * mismo instante), prueba debajo, a un lado o más lejos; si no cabe en ningún sitio, queda solo el punto.
   */
  private marks(
    live: AreaSeries[],
    single: boolean,
    x: (t: number) => number,
    yOf: (s: AreaSeries) => (v: number) => number,
    area: Box,
  ) {
    const fs = fsScale(this);
    const placer = new LabelPlacer(area);
    const h = 13 * fs;
    const textW = (t: string, px = 10.5, weight = 600) => textWidth(this, t, px * fs, weight) + 3;
    type Mark = { s: AreaSeries; px: number; py: number; v: number; kind: "max" | "min" };
    const out: Mark[] = [];
    const lastOf = (s: AreaSeries) => s.data[s.data.length - 1];
    for (const s of live) {
      const vals = s.data.map((p) => p[1]);
      const hi = Math.max(...vals);
      const lo = Math.min(...vals);
      if (hi - lo < Math.pow(10, -this.digits) / 2) continue; // línea plana: nada que destacar
      const y = yOf(s);
      for (const [kind, v] of [
        ["max", hi],
        ["min", lo],
      ] as const) {
        const i = vals.indexOf(v);
        // con una sola serie, si el extremo es el último punto ya lo rotula el valor actual
        if (single && i === vals.length - 1) continue;
        out.push({ s, px: x(s.data[i][0]), py: y(v), v, kind });
      }
    }
    // Los puntos no se tapan con rótulos
    for (const m of out) placer.block({ x: m.px - 4, y: m.py - 4, w: 8, h: 8 });
    for (const s of live) {
      const [t, v] = lastOf(s);
      placer.block({ x: x(t) - 5, y: yOf(s)(v) - 5, w: 10, h: 10 });
    }

    // Último valor (solo con una serie: con varias va en la leyenda y el globo)
    let now: unknown = nothing;
    if (single) {
      const s = live[0];
      const [t, v] = lastOf(s);
      const px = x(t);
      const py = yOf(s)(v);
      const txt = `${fmt(v, this.digits)}${s.unit ?? ""}`;
      const w = textW(txt, 12, 700);
      const hh = 15 * fs;
      const b = placer.place([
        { x: px - w, y: py - 9 - hh, w, h: hh },
        { x: px - w, y: py + 9, w, h: hh },
        { x: px - 12 - w, y: py - hh / 2, w, h: hh },
        { x: px - w, y: py - 9 - 2 * hh, w, h: hh },
      ]);
      if (b)
        now = svg`<text x=${b.x + b.w} y=${b.y + hh * 0.8} text-anchor="end" class="val" fill=${s.color}>${txt}</text>`;
    }

    const labels = out.map((m) => {
      const txt = `${m.kind === "max" ? "▲" : "▼"}${fmt(m.v, this.digits)}${m.s.unit ?? ""}`;
      const w = textW(txt);
      const { px, py } = m;
      const above = { x: px - w / 2, y: py - 7 - h, w, h };
      const below = { x: px - w / 2, y: py + 7, w, h };
      const right = { x: px + 8, y: py - h / 2, w, h };
      const leftB = { x: px - 8 - w, y: py - h / 2, w, h };
      const shift = (b: Box, dx: number, dy: number) => ({ ...b, x: b.x + dx, y: b.y + dy });
      // Preferencia: por fuera de la curva (encima del máximo, debajo del mínimo), luego a los lados,
      // en diagonal, más lejos y, como último recurso, por el otro lado
      const out1 = m.kind === "max" ? above : below;
      const in1 = m.kind === "max" ? below : above;
      const dir = m.kind === "max" ? -1 : 1;
      const b = placer.place([
        out1,
        right,
        leftB,
        shift(out1, w / 2 + 4, 0),
        shift(out1, -w / 2 - 4, 0),
        shift(right, 0, dir * h),
        shift(leftB, 0, dir * h),
        shift(out1, 0, dir * h),
        shift(right, 0, -dir * h),
        shift(leftB, 0, -dir * h),
        in1,
        shift(in1, w / 2 + 4, 0),
        shift(in1, -w / 2 - 4, 0),
        shift(out1, w + 8, dir * h),
        shift(out1, -w - 8, dir * h),
        shift(out1, 0, 2 * dir * h),
        shift(in1, 0, -dir * h),
      ]);
      // Último recurso: el hueco libre más cercano alrededor del punto, unido a él con una línea fina
      let far = false;
      let bb = b;
      if (!bb) {
        const around: Box[] = [];
        for (let i = -7; i <= 7; i++)
          for (let j = -9; j <= 9; j++)
            around.push({ x: px - w / 2 + (j * w) / 3, y: py - h / 2 + (i * h) / 1.5, w, h });
        const d = (c: Box) => Math.hypot(c.x + w / 2 - px, c.y + h / 2 - py);
        bb = placer.place(around.sort((a, c) => d(a) - d(c)));
        far = !!bb;
      }
      if (!bb) return nothing;
      const cx = Math.min(Math.max(px, bb.x), bb.x + bb.w);
      const cy = Math.min(Math.max(py, bb.y), bb.y + bb.h);
      return svg`${far ? svg`<line x1=${px} y1=${py} x2=${cx} y2=${cy} class="lead" stroke=${m.s.color}/>` : nothing}<text x=${bb.x} y=${bb.y + h * 0.8} class="extv" fill=${m.s.color}>${txt}</text>`;
    });
    return svg`${out.map((m) => svg`<circle cx=${m.px} cy=${m.py} r="3" class="ext" stroke=${m.s.color}/>`)}${labels}${now}`;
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
      .lead {
        stroke-width: 1;
        stroke-dasharray: 2 2;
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

  private static readonly PAD_T = 16;
  private static readonly PAD_B = 20;

  /** Escala del eje vertical: desde 0 hasta una cifra redonda por encima de la barra más alta. */
  private scale(): AxisScale {
    const fs = fsScale(this);
    const max = Math.max(0.001, ...this.bars.flatMap((b) => b.values));
    const [nMin, nMax] = tickRange(this.height - BarChart.PAD_T - BarChart.PAD_B, fs);
    return alignedScales([{ min: 0, max, zero: true }], nMin, nMax)[0];
  }

  /** Con altura suficiente hay eje vertical con valores a la izquierda. */
  private gutter() {
    if (this.height < 90) return { l: 0, r: 0 };
    const sc = this.scale();
    const len = Math.max(...sc.ticks.map((v) => fmt(v, sc.dec).length));
    return { l: len * 6.3 * fsScale(this) + 10, r: 0 };
  }

  render() {
    const W = this.w;
    const H = this.height;
    const fs = fsScale(this);
    const padB = BarChart.PAD_B;
    const padT = BarChart.PAD_T;
    const n = this.bars.length;
    if (!n) return html`<div class="empty" style="height:${H}px">Sin datos todavía</div>`;
    const k = Math.max(1, ...this.bars.map((b) => b.values.length));
    const rawMax = Math.max(0.001, ...this.bars.flatMap((b) => b.values));
    const axis = H >= 90;
    const sc = this.scale();
    const max = axis ? sc.hi : rawMax;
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
              ? sc.ticks.map((v) => {
                  const y = H - padB - (v / max) * plotH;
                  return svg`<line x1=${g.l} x2=${W} y1=${y} y2=${y} class=${v === 0 ? "base" : "grid"}/>
                      <text x=${g.l - 6} y=${y + 3.5 * fs} text-anchor="end" class="axis">${fmt(v, sc.dec)}</text>`;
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
