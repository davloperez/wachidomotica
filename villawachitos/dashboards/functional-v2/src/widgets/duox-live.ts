import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { mdiMicrophone, mdiMicrophoneOff, mdiPhone, mdiRefresh } from "@mdi/js";
import type { HomeAssistant } from "../types";
import { shared } from "../styles/tokens";
import { icon } from "../lib/ha";
import { DuoxSession } from "../lib/duox";

type Phase = "connecting" | "live" | "talking" | "error";

/**
 * Directo del portero Fermax DuoX: vídeo al abrirse y, con «Hablar», audio de ida y vuelta
 * (Fermax solo envía el audio de la puerta al descolgar). Al cerrarse cuelga la llamada.
 */
@customElement("fv2-duox-live")
export class DuoxLive extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @property() name = "";
  @property() fit: "cover" | "contain" = "contain";
  @property({ type: Boolean, reflect: true }) fill = false;
  /** Ofrece el botón de hablar y escuchar (descolgar) */
  @property({ type: Boolean }) canTalk = true;
  @state() private phase: Phase = "connecting";
  @state() private msg = "";
  @state() private muted = false;
  @query("video") private video?: HTMLVideoElement;
  @query("audio") private audio?: HTMLAudioElement;
  private session?: DuoxSession;

  connectedCallback(): void {
    super.connectedCallback();
    void this.connect();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    void this.session?.stop();
    this.session = undefined;
  }

  private async connect(): Promise<void> {
    if (!this.hass) return;
    void this.session?.stop();
    this.phase = "connecting";
    this.msg = "";
    const session = new DuoxSession(this.hass);
    this.session = session;
    session.onEnd = () => {
      if (this.session !== session) return;
      this.phase = "error";
      this.msg = "La llamada ha terminado";
    };
    try {
      const stream = await session.start();
      if (this.session !== session) return void session.stop();
      await this.updateComplete;
      if (this.video) {
        this.video.srcObject = stream;
        void this.video.play().catch(() => undefined);
      }
      this.phase = "live";
    } catch (err) {
      if (this.session !== session) return;
      void session.stop();
      this.phase = "error";
      this.msg = String((err as { message?: string })?.message ?? err);
    }
  }

  private async talk(): Promise<void> {
    try {
      const audio = await this.session?.pickup();
      if (audio && this.audio) {
        this.audio.srcObject = audio;
        void this.audio.play().catch(() => undefined);
      }
      this.phase = "talking";
    } catch (err) {
      this.msg = String((err as { message?: string })?.message ?? err);
    }
  }

  private toggleMic(): void {
    this.session?.toggleMic();
    this.muted = !!this.session?.micMuted;
  }

  render() {
    const live = this.phase === "live" || this.phase === "talking";
    return html`<div class="box">
      <video class=${live ? "show" : ""} autoplay muted playsinline disablepictureinpicture></video>
      <audio autoplay></audio>
      ${this.phase === "connecting" ? html`<div class="center">Conectando con el portero…</div>` : nothing}
      ${
        this.phase === "error"
          ? html`<div class="center">
              <span>${this.msg || "No se pudo conectar"}</span>
              <button class="btn sm" @click=${this.connect}>${icon(mdiRefresh)} Reintentar</button>
            </div>`
          : nothing
      }
      ${this.name ? html`<span class="lbl">${this.name}</span>` : nothing}
      ${
        live && this.canTalk
          ? html`<div class="ctl">
              ${
                this.phase === "live"
                  ? html`<button class="btn" @click=${this.talk}>${icon(mdiPhone)} Hablar y escuchar</button>`
                  : html`<button class="btn" @click=${this.toggleMic}>
                      ${icon(this.muted ? mdiMicrophoneOff : mdiMicrophone)}
                      ${this.muted ? "Micrófono apagado" : "Micrófono activo"}
                    </button>`
              }
              ${this.msg ? html`<span class="err">${this.msg}</span>` : nothing}
            </div>`
          : nothing
      }
    </div>`;
  }

  static styles = [
    shared,
    css`
      :host {
        display: block;
        position: relative;
      }
      :host([fill]) {
        height: 100%;
      }
      .box {
        position: relative;
        aspect-ratio: 16 / 9;
        overflow: hidden;
        background: #000;
      }
      :host([fill]) .box {
        aspect-ratio: auto;
        height: 100%;
      }
      video {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: var(--fit, contain);
        opacity: 0;
      }
      video.show {
        opacity: 1;
      }
      .center {
        position: absolute;
        inset: 0;
        display: grid;
        place-content: center;
        justify-items: center;
        gap: 8px;
        color: #d0d0d0;
        font-size: var(--fs-label);
        text-align: center;
        padding: 12px;
      }
      .lbl {
        position: absolute;
        left: 0;
        top: 0;
        padding: 3px 8px;
        border-bottom-right-radius: 8px;
        background: #000;
        color: #fff;
        font-size: var(--fs-label);
        font-weight: 600;
      }
      .ctl {
        position: absolute;
        left: 8px;
        right: 8px;
        bottom: 8px;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .err {
        padding: 4px 8px;
        border-radius: 8px;
        background: #000;
        color: #ffb4b4;
        font-size: var(--fs-label);
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "fv2-duox-live": DuoxLive;
  }
}
