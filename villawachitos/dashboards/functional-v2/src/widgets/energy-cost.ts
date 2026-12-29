import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { mdiAlertCircle, mdiCheckCircle, mdiReceiptTextOutline } from "@mdi/js";

import type { HomeAssistant } from "../types";
import { shared } from "../styles/tokens";
import { fmt, icon, num } from "../lib/ha";
import { dailyTotals, type Point } from "../lib/data";
import { costeLuz, costeMes, referenciaActual, tarifaActual } from "../lib/tariff";
import type { AreaSeries } from "../charts/charts";
import "../charts/charts";

/** Energía comprada a la red hoy (se pone a cero cada día, Sigenergy). */
const IMPORT_TODAY = "sensor.david_lopez_perez_grid_import_today";
/** Por debajo de este margen sobre la factura estimada se considera «en línea» */
const TOLERANCIA = 0.03;

const eur = (n: number) => `${fmt(n, 2)} €`;

/**
 * Tarjeta de coste de la luz del mes natural (capa Energía): gasto real hasta hoy, previsión a fin de mes y
 * factura estimada (el ritmo de la última factura), con un aviso verde si vamos por debajo y rojo si por encima.
 * Los precios y el consumo de referencia salen de `lib/tariff.ts`.
 */
@customElement("fv2-energy-cost")
export class EnergyCost extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  /** Lo comprado a la red cada día del mes en curso (sin contar el valor en directo de hoy) */
  @state() private days: Point[] = [];
  private loadedDay = "";

  protected willUpdate(changed: PropertyValues<this>): void {
    const key = new Date().toDateString();
    if (changed.has("hass") && this.hass && key !== this.loadedDay) {
      this.loadedDay = key;
      void this.load();
    }
  }

  private async load(): Promise<void> {
    const h = this.hass;
    if (!h) return;
    try {
      const res = await dailyTotals(h, [IMPORT_TODAY], new Date().getDate());
      this.days = res[IMPORT_TODAY] ?? [];
    } catch (err) {
      this.loadedDay = "";
      console.warn("[functional-v2] coste de la luz", err);
    }
  }

  render() {
    const h = this.hass;
    if (!h) return nothing;
    const now = new Date();
    const today = now.getDate();
    const live = num(h, IMPORT_TODAY) ?? 0;

    // kWh comprados cada día del mes (hoy, en directo)
    const perDay = new Array<number>(today).fill(0);
    for (const [t, v] of this.days) {
      const d = new Date(t);
      if (d.getMonth() === now.getMonth() && d.getDate() < today) perDay[d.getDate() - 1] = v;
    }
    perDay[today - 1] = live;
    const kwh = perDay.reduce((a, b) => a + b, 0);
    const tarifa = tarifaActual(h);
    const ref = referenciaActual(h, tarifa, now);
    const c = costeMes(kwh, ref, tarifa, now);

    // Estado: previsión de fin de mes frente a la factura estimada
    const margin = c.referenciaMes - c.estimadoMes;
    const over = margin < -c.referenciaMes * TOLERANCIA;
    const level = over ? "over" : margin > c.referenciaMes * TOLERANCIA ? "under" : "even";
    const head = over
      ? "Vas por encima de la factura estimada"
      : level === "under"
        ? "Vas por debajo de la factura estimada"
        : "Vas en línea con la factura estimada";
    const detail = over
      ? `Se prevé pagar ${eur(-margin)} más`
      : level === "under"
        ? `Se prevé ahorrar ${eur(margin)}`
        : `Diferencia de solo ${eur(Math.abs(margin))}`;

    // Gráfica: gasto acumulado del mes (real), previsión hasta fin de mes y factura estimada
    const m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const m1 = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    const real: Point[] = [[m0, 0]];
    let cum = 0;
    for (let d = 1; d < today; d++) {
      cum += perDay[d - 1];
      real.push([new Date(now.getFullYear(), now.getMonth(), d + 1).getTime(), costeLuz(cum, d, tarifa)]);
    }
    real.push([now.getTime(), c.gastado]);
    const color = over ? "var(--danger)" : "var(--sage)";
    const series: AreaSeries[] = [
      { data: real, color, unit: " €", label: "Gastado" },
      {
        data: [
          [now.getTime(), c.gastado],
          [m1, c.estimadoMes],
        ],
        color: "var(--amber)",
        unit: " €",
        label: "Previsión",
        dash: "7 5",
      },
      {
        data: [
          [m0, 0],
          [m1, c.referenciaMes],
        ],
        color: "var(--sky)",
        unit: " €",
        label: "Factura estimada",
        dash: "2 5",
      },
    ];
    const scale = Math.max(c.estimadoMes, c.referenciaMes, c.gastado);
    const month = now.toLocaleDateString("es-ES", { month: "long" });

    return html`
      <section class="glass card ${level}">
        <header class="card-head">
          <span class="ico">${icon(mdiReceiptTextOutline)}</span>
          <div class="grow ttl">
            <span class="eyebrow">Mes de ${month} · día ${today} de ${c.diasMes}</span>
            <b>Coste de la luz</b>
          </div>
        </header>

        <div class="verdict">
          <span class="badge">${icon(over ? mdiAlertCircle : mdiCheckCircle)}</span>
          <div class="v-text">
            <b>${head}</b>
            <span>${detail} · previsión ${eur(c.estimadoMes)} frente a ${eur(c.referenciaMes)}</span>
          </div>
        </div>

        <div class="stats">
          <div class="stat">
            <span class="lbl"><i style="background:${color}"></i>Gastado hasta hoy</span>
            <b class="num">${eur(c.gastado)}</b>
            <span class="faint">${fmt(c.kwh, 1)} kWh de la red</span>
          </div>
          <div class="stat">
            <span class="lbl"><i style="background:var(--amber)"></i>Previsión a fin de mes</span>
            <b class="num">${eur(c.estimadoMes)}</b>
            <span class="faint">${fmt(c.kwhMesEstimado, 0)} kWh en ${c.diasMes} días</span>
          </div>
          <div class="stat">
            <span class="lbl"><i style="background:var(--sky)"></i>Factura estimada</span>
            <b class="num">${eur(c.referenciaMes)}</b>
            <span class="faint">${fmt(ref.kwhDia, 1)} kWh/día, como la última factura</span>
          </div>
        </div>

        <div class="meter" title="Gastado frente a lo que tocaría llevar hoy">
          <div class="fill" style="width:${Math.min(100, (c.gastado / scale) * 100)}%"></div>
          <div class="mark" style="left:${Math.min(100, (c.esperadoHoy / scale) * 100)}%"></div>
          <div class="end" style="left:${Math.min(100, (c.referenciaMes / scale) * 100)}%"></div>
        </div>
        <div class="meter-l">
          <span>Hoy tocaría llevar ${eur(c.esperadoHoy)}</span>
          <span>${c.gastado > c.esperadoHoy ? "+" : "−"}${eur(Math.abs(c.gastado - c.esperadoHoy))}</span>
        </div>

        <fv2-area-chart
          .height=${170}
          .digits=${2}
          .legend=${false}
          .trend=${false}
          .series=${series}
        ></fv2-area-chart>
        <div class="legend">
          <span><i style="background:${color}"></i>Gasto real</span>
          <span><i class="dash" style="border-color:var(--amber)"></i>Previsión</span>
          <span><i class="dash dot" style="border-color:var(--sky)"></i>Factura estimada</span>
        </div>
        <p class="note">
          Mes natural con la tarifa de Repsol e impuestos incluidos. Solo cuenta la energía comprada a la red.
          La factura estimada sigue el ritmo de la última (${ref.periodo}:
          ${eur(ref.importe)}${ref.pagada ? ", pagada" : ""}),
          ${ref.origen === "repsol" ? "leída de Repsol" : "valor guardado: Repsol no responde"}.
        </p>
      </section>
    `;
  }

  static styles = [
    shared,
    css`
      :host {
        display: block;
      }
      .card {
        display: grid;
        gap: var(--space-3);
        padding: 12px var(--space-3);
        min-width: 0;
      }
      .ttl {
        display: grid;
      }
      .ttl b {
        color: var(--text);
        font-family: var(--font-display);
        font-weight: 400;
        font-size: 1.6rem;
        line-height: 1.1;
      }
      .eyebrow {
        font-size: var(--fs-label);
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: var(--text-muted);
      }
      .verdict {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px;
        border-radius: var(--radius-sm);
        background: var(--sage-soft);
        --tone: var(--sage);
      }
      .over .verdict {
        background: var(--danger-soft);
        --tone: var(--danger);
      }
      .badge {
        display: grid;
        place-items: center;
        flex: none;
        width: 44px;
        height: 44px;
        color: var(--tone);
      }
      .badge .icon {
        width: 44px;
        height: 44px;
      }
      .v-text {
        display: grid;
        gap: 2px;
        min-width: 0;
      }
      .v-text b {
        color: var(--tone);
        font-size: 1.05rem;
      }
      .v-text span {
        color: var(--text-muted);
        font-size: var(--fs-small);
      }
      .stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
        gap: 10px;
      }
      .stat {
        display: grid;
        gap: 2px;
        min-width: 0;
      }
      .stat .lbl {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: var(--fs-label);
        color: var(--text-muted);
      }
      .stat .lbl i,
      .legend i {
        display: inline-block;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex: none;
      }
      .stat b {
        font-size: 22px;
        color: var(--text);
      }
      .stat .faint {
        font-size: var(--fs-label);
      }
      .meter {
        position: relative;
        height: 10px;
        border-radius: 5px;
        background: var(--track);
        margin-top: 2px;
      }
      .fill {
        height: 100%;
        border-radius: 5px;
        background: var(--tone-fill, var(--sage));
      }
      .over .fill {
        --tone-fill: var(--danger);
      }
      .mark,
      .end {
        position: absolute;
        top: -4px;
        bottom: -4px;
        width: 3px;
        margin-left: -1px;
        border-radius: 2px;
        background: var(--text);
      }
      .end {
        background: var(--sky);
      }
      .meter-l {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin-top: -6px;
        font-size: var(--fs-label);
        color: var(--text-muted);
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
        font-size: var(--fs-label);
        color: var(--text-muted);
        margin-top: -6px;
      }
      .legend i {
        margin-right: 6px;
      }
      .legend i.dash {
        width: 16px;
        height: 0;
        border-radius: 0;
        border-top: 2px dashed;
        vertical-align: middle;
      }
      .legend i.dot {
        border-top-style: dotted;
      }
      .note {
        margin: 0;
        font-size: var(--fs-label);
        color: var(--text-faint);
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "fv2-energy-cost": EnergyCost;
  }
}
