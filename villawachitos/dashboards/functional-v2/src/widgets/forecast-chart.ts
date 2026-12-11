/**
 * `fv2-forecast`: previsión del tiempo en dos gráficas de barras apiladas.
 *  - Hoy, hora a hora (0–23 h): la barra llega hasta la temperatura de esa hora y se parte en dos tramos
 *    (hasta la mínima del día en azul y de la mínima hasta la temperatura en cálido). Se rotulan la máxima y la
 *    mínima del día. Las horas sin dato (pasadas o entre dos previsiones de 3 h) se estiman: interpolación entre
 *    datos conocidos y, en los extremos, una curva diurna ajustada a la mínima y la máxima del día.
 *  - Siguientes días: una columna por día, bien delimitada, con la barra mínima + (máxima − mínima).
 * Los iconos son los animados de `weather-icon.ts`.
 */
import { LitElement, css, html, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { WEATHER_ES, fmt } from "../lib/ha";
import type { Forecast } from "../lib/weather";
import { shared } from "../styles/tokens";
import { isNightHour, weatherIcon } from "./weather-icon";

const DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export interface HourPoint {
  h: number;
  t: number;
  cond?: string;
  pop?: number;
  /** Valor estimado (no viene de la previsión) */
  est: boolean;
}

/** Curva diurna típica: mínima hacia las 6 h, máxima hacia las 15 h. */
function diurnal(h: number, tmin: number, tmax: number): number {
  const mid = (tmin + tmax) / 2;
  const amp = (tmax - tmin) / 2;
  if (h >= 6 && h <= 15) return mid - amp * Math.cos((Math.PI * (h - 6)) / 9);
  const hh = h < 6 ? h + 24 : h;
  return mid + amp * Math.cos((Math.PI * (hh - 15)) / 15);
}

/**
 * Las 24 horas del día de `now`: usa la previsión por horas cuando existe (y la temperatura actual en la hora
 * en curso) y rellena el resto. `td` (previsión diaria de hoy) da la mínima y la máxima para la curva diurna.
 */
export function buildHours(
  hourly: Forecast[],
  td: Forecast | undefined,
  now: Date,
  nowTemp: number | undefined,
  nowCond: string | undefined,
): HourPoint[] {
  const day = now.toDateString();
  const known = new Map<number, Forecast>();
  for (const f of hourly) {
    const d = new Date(f.datetime);
    if (d.toDateString() === day && typeof f.temperature === "number") known.set(d.getHours(), f);
  }
  if (!known.has(now.getHours()) && nowTemp !== undefined)
    known.set(now.getHours(), { datetime: now.toISOString(), temperature: nowTemp, condition: nowCond });
  const ks = [...known.keys()].sort((a, b) => a - b);
  const kt = (h: number) => known.get(h)!.temperature!;

  const vals = ks.map(kt);
  const tmax = td?.temperature ?? (vals.length ? Math.max(...vals) : (nowTemp ?? 20) + 4);
  const tmin = td?.templow ?? (vals.length ? Math.min(...vals) : (nowTemp ?? 20) - 4);
  const hi = Math.max(tmax, tmin + 1);
  const lo = Math.min(tmin, tmax - 1);

  const out: HourPoint[] = [];
  for (let h = 0; h < 24; h++) {
    let t: number;
    let est = true;
    if (known.has(h)) {
      t = kt(h);
      est = false;
    } else if (!ks.length) {
      t = diurnal(h, lo, hi);
    } else {
      const prev = [...ks].reverse().find((k) => k < h);
      const next = ks.find((k) => k > h);
      if (prev !== undefined && next !== undefined) {
        // interpolación suave (coseno) entre las dos previsiones conocidas
        const u = (h - prev) / (next - prev);
        const s = (1 - Math.cos(Math.PI * u)) / 2;
        t = kt(prev) + (kt(next) - kt(prev)) * s;
      } else {
        // fuera del rango conocido: curva diurna anclada en el dato más cercano, con el ajuste desvaneciéndose
        const a = prev ?? next!;
        t = diurnal(h, lo, hi) + (kt(a) - diurnal(a, lo, hi)) * Math.exp(-Math.abs(h - a) / 6);
      }
    }
    // condición y lluvia: del dato conocido más cercano (como mucho a 3 h)
    const near = ks.length ? ks.reduce((b, k) => (Math.abs(k - h) < Math.abs(b - h) ? k : b)) : undefined;
    const f = near !== undefined && Math.abs(near - h) <= 3 ? known.get(near) : undefined;
    out.push({
      h,
      t,
      est,
      cond: f?.condition ?? nowCond,
      pop: f?.precipitation_probability ?? undefined,
    });
  }
  return out;
}

/** Rectángulo con las esquinas superiores redondeadas. */
function topRound(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

@customElement("fv2-forecast")
export class ForecastChart extends LitElement {
  @property({ attribute: false }) hourly: Forecast[] = [];
  @property({ attribute: false }) daily: Forecast[] = [];
  @property({ attribute: false }) now = new Date();
  @property({ type: Number }) nowTemp?: number;
  @property() nowCond?: string;
  @state() private w = 320;
  @state() private hover?: number;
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

  private move = (e: PointerEvent): void => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    this.hover = Math.max(0, Math.min(23, Math.floor(((e.clientX - r.left) / r.width) * 24)));
  };
  private leave = (e: PointerEvent): void => {
    if (e.pointerType === "mouse") this.hover = undefined;
  };

  render() {
    const today = this.now.toDateString();
    const td = this.daily.find((f) => new Date(f.datetime).toDateString() === today);
    const days = this.daily.filter((f) => new Date(f.datetime).toDateString() !== today).slice(0, 5);
    const hasHours = this.hourly.length > 0 || this.nowTemp !== undefined;
    if (!hasHours && !days.length) return nothing;
    return html`${hasHours ? this.today(td) : nothing}${days.length ? this.nextDays(days) : nothing}`;
  }

  private today(td: Forecast | undefined) {
    const hours = buildHours(this.hourly, td, this.now, this.nowTemp, this.nowCond);
    const W = this.w;
    const H = 150;
    const top = 24;
    const bottom = 20;
    const plot = H - top - bottom;
    const padL = 30; // hueco para el eje vertical
    const padR = 4;
    const slot = (W - padL - padR) / 24;
    const bw = Math.max(6, slot * 0.78);

    const ts = hours.map((p) => p.t);
    const tmax = Math.max(...ts);
    const tmin = Math.min(...ts);
    const iMax = ts.indexOf(tmax);
    const iMin = ts.indexOf(tmin);
    const reserve = 30; // píxeles mínimos del tramo azul bajo la mínima del día
    const k = Math.min(12, (plot - reserve) / Math.max(tmax - tmin, 3));
    const y = (t: number) => top + plot - (t - tmin) * k - reserve;
    const base = top + plot;
    const curH = this.now.getHours();
    const x0 = (i: number) => padL + i * slot + (slot - bw) / 2;

    const bars = hours.map((p, i) => {
      const past = i < curH;
      const yt = y(p.t);
      const ym = y(tmin);
      return svg`
        <rect x=${x0(i)} y=${ym} width=${bw} height=${base - ym} fill=${past ? "var(--track)" : "var(--fc-min)"}></rect>
        <path d=${topRound(x0(i), yt, bw, Math.max(ym - yt, 0.5) + 0.5, 3)} fill=${past ? "var(--fc-past)" : "var(--fc-max)"}></path>
        ${i === curH ? svg`<rect x=${x0(i) - 1.5} y=${yt - 1.5} width=${bw + 3} height=${base - yt + 3} rx="4" fill="none" stroke="var(--text)" stroke-width="2"></rect>` : nothing}`;
    });
    const cx = (i: number) => padL + i * slot + slot / 2;
    // Con la mínima o la máxima pegadas al borde, el rótulo se ancla para no cortarse
    const anchor = (i: number) => (i < 1 ? "start" : i > 22 ? "end" : "middle");
    const lx = (i: number) => (i < 1 ? x0(i) : i > 22 ? x0(i) + bw : cx(i));
    const labels = svg`
      <text x=${lx(iMax)} y=${y(tmax) - 7} text-anchor=${anchor(iMax)} class="lbl max">${fmt(tmax, 0)}°</text>
      ${iMin !== iMax ? svg`<text x=${lx(iMin)} y=${y(tmin) - 7} text-anchor=${anchor(iMin)} class="lbl min">${fmt(tmin, 0)}°</text>` : nothing}
      ${
        Math.abs(curH - iMax) > 2 && Math.abs(curH - iMin) > 2
          ? svg`<text x=${lx(curH)} y=${y(hours[curH].t) - 7} text-anchor=${anchor(curH)} class="lbl now">${fmt(hours[curH].t, 0)}°</text>`
          : nothing
      }`;
    const axis = [0, 3, 6, 9, 12, 15, 18, 21].map(
      (h) =>
        svg`<text x=${cx(h)} y=${H - 4} text-anchor="middle" class="ax ${h <= curH && curH < h + 3 ? "cur" : ""}">${h}h</text>`,
    );
    // Eje vertical: líneas horizontales discretas cada 1, 2, 5 o 10 °C (el paso más fino que deja ≥ 16 px
    // entre marcas) y su valor a la izquierda
    const topT = tmin + (plot - reserve) / k;
    const baseT = tmin - reserve / k;
    const step = [1, 2, 5, 10].find((s) => s * k >= 16) ?? 10;
    const ticks: number[] = [];
    for (let v = Math.ceil(baseT / step) * step; v <= topT; v += step) ticks.push(v);
    const grid = svg`
      ${ticks.map(
        (
          v,
        ) => svg`<line x1=${padL} x2=${W - padR} y1=${y(v)} y2=${y(v)} stroke="var(--grid-line)" stroke-width="1" stroke-dasharray="3 4"></line>
          <text x=${padL - 6} y=${y(v) + 4} text-anchor="end" class="ax">${v}°</text>`,
      )}
      <line x1=${padL} x2=${W - padR} y1=${base + 0.5} y2=${base + 0.5} stroke="var(--glass-border)"></line>
      <line x1=${padL} x2=${padL} y1=${top - 6} y2=${base} stroke="var(--glass-border)"></line>`;

    const hov = this.hover !== undefined ? hours[this.hover] : undefined;
    const icons = [1, 4, 7, 10, 13, 16, 19, 22].map((h) => hours[h]);
    return html`
      <div class="blk">
        <div class="head">
          <b>Hoy</b>
          <span class="muted num"
            >mín ${fmt(tmin, 0)}° · máx
            ${fmt(tmax, 0)}°${
              td?.precipitation_probability
                ? html` · ☂ ${Math.round(td.precipitation_probability)}%`
                : nothing
            }</span
          >
        </div>
        <div class="wrap">
          <svg
            width=${W}
            height=${H}
            viewBox="0 0 ${W} ${H}"
            @pointermove=${this.move}
            @pointerdown=${this.move}
            @pointerleave=${this.leave}
          >
            ${grid}${bars}${labels}${axis}
          </svg>
          ${
            hov
              ? html`<div
                  class="tip"
                  style=${
                    this.hover! < 6
                      ? `left:${cx(this.hover!)}px`
                      : this.hover! > 17
                        ? `left:${cx(this.hover!)}px;transform:translateX(-100%)`
                        : `left:${cx(this.hover!)}px;transform:translateX(-50%)`
                  }
                >
                  <b class="num">${hov.h}:00 · ${fmt(hov.t, 1)}°</b>
                  <span
                    >${WEATHER_ES[hov.cond ?? ""] ?? ""}${hov.pop ? ` · ☂ ${Math.round(hov.pop)}%` : ""}</span
                  >
                  ${hov.est ? html`<span class="faint">estimado</span>` : nothing}
                </div>`
              : nothing
          }
        </div>
        <div class="icons" style="margin:0 ${padR}px 0 ${padL}px">
          ${icons.map(
            (p) =>
              html`<div class="ic">
                ${weatherIcon(p.cond, isNightHour(p.h))}
                <span class="rain num">${p.pop ? `${Math.round(p.pop)}%` : ""}</span>
              </div>`,
          )}
        </div>
      </div>
    `;
  }

  private nextDays(days: Forecast[]) {
    const highs = days.map((f) => f.temperature ?? f.templow ?? 0);
    const lows = days.map((f) => f.templow ?? f.temperature ?? 0);
    const gmax = Math.max(...highs);
    const gmin = Math.min(...lows);
    const colW = Math.max(40, (this.w - 4) / days.length);
    const H = 150;
    const top = 24;
    const plot = H - top - 4;
    const reserve = 34;
    const k = (plot - reserve) / Math.max(gmax - gmin, 3);
    const y = (t: number) => top + plot - (t - gmin) * k - reserve;
    const base = top + plot;
    const bw = Math.min(40, colW * 0.55);
    const x = (colW - bw) / 2;
    return html`
      <div class="blk days">
        <div class="head"><b>Próximos días</b></div>
        <div class="cols" style="grid-template-columns:repeat(${days.length},1fr)">
          ${days.map((f, i) => {
            const d = new Date(f.datetime);
            const hi = f.temperature ?? f.templow ?? 0;
            const lo = f.templow ?? hi;
            const yh = y(hi);
            const yl = y(lo);
            return html`<div class="col ${i % 2 ? "alt" : ""}">
              <span class="dn"><b>${DAYS[d.getDay()]}</b> <span class="faint num">${d.getDate()}</span></span>
              ${weatherIcon(f.condition, false)}
              <span class="rain num"
                >${f.precipitation_probability ? `${Math.round(f.precipitation_probability)}%` : ""}</span
              >
              <svg width=${colW} height=${H} viewBox="0 0 ${colW} ${H}">
                <line x1="0" x2=${colW} y1=${base + 0.5} y2=${base + 0.5} stroke="var(--glass-border)"></line>
                <rect x=${x} y=${yl} width=${bw} height=${base - yl} fill="var(--fc-min)"></rect>
                <path d=${topRound(x, yh, bw, Math.max(yl - yh, 0.5) + 0.5, 5)} fill="var(--fc-max)"></path>
                <text x=${colW / 2} y=${yh - 7} text-anchor="middle" class="lbl max">${fmt(hi, 0)}°</text>
                <text x=${colW / 2} y=${yl + 18} text-anchor="middle" class="lbl in">${fmt(lo, 0)}°</text>
              </svg>
            </div>`;
          })}
        </div>
      </div>
    `;
  }

  static styles = [
    shared,
    css`
      :host {
        display: grid;
        gap: 14px;
        min-width: 0;
        font-family: var(--font-ui);
      }
      .blk {
        display: grid;
        gap: 4px;
        min-width: 0;
      }
      .head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        font-size: var(--fs-small);
      }
      .muted {
        color: var(--text-muted);
        font-size: var(--fs-label);
      }
      .faint {
        color: var(--text-faint);
      }
      .icons {
        display: grid;
        grid-template-columns: repeat(8, 1fr);
        font-size: 15px;
      }
      .ic,
      .col {
        display: grid;
        justify-items: center;
        align-content: start;
      }
      .rain {
        color: var(--sky);
        font-size: var(--fs-label);
        font-weight: 700;
        min-height: 1.3em;
        line-height: 1.3;
      }
      .wrap {
        position: relative;
      }
      svg {
        display: block;
        max-width: 100%;
        touch-action: pan-y;
      }
      .lbl {
        font: 800 15px var(--font-ui);
        font-variant-numeric: tabular-nums;
      }
      .lbl.max {
        fill: var(--terracotta);
      }
      .lbl.min {
        fill: var(--sky);
      }
      .lbl.now {
        fill: var(--text);
      }
      .lbl.in {
        fill: var(--text);
        font-size: 14px;
      }
      .ax {
        font: 600 13px var(--font-ui);
        fill: var(--text-faint);
      }
      .ax.cur {
        fill: var(--text);
        font-weight: 800;
      }
      .tip {
        position: absolute;
        top: 0;
        z-index: 3;
        display: grid;
        gap: 1px;
        padding: 6px 10px;
        border-radius: 12px;
        background: var(--glass-strong);
        border: 1px solid var(--glass-border);
        font-size: var(--fs-label);
        pointer-events: none;
        white-space: nowrap;
      }
      .cols {
        display: grid;
        border: 1px solid var(--glass-border);
        border-radius: var(--radius-sm);
        overflow: hidden;
      }
      .col {
        gap: 0;
        padding-top: 8px;
        min-width: 0;
        border-left: 1px solid var(--glass-border);
        background: var(--glass);
      }
      .col:first-child {
        border-left: 0;
      }
      .col.alt {
        background: var(--chip);
      }
      .dn {
        font-size: var(--fs-small);
        white-space: nowrap;
      }
    `,
  ];
}
