/**
 * Portero Fermax DuoX (integración `duox` de HACS, gilbertorconde/hass-duox).
 *
 * La entidad `camera.*` de esa integración NO es una cámara de verdad: solo devuelve la foto de la última
 * llamada (con 120 s de caché) y no admite stream. El directo lo da Fermax por mediasoup + Socket.IO, y la
 * integración solo ofrece los comandos WebSocket de HA que usa su tarjeta (`duox/active_call`, `duox/autoon`,
 * `duox/hangup`, `duox/attended`, `duox/call_history`, `duox/call_photo`). Aquí se hace lo mismo que su
 * tarjeta:
 *   - `freshSnapshot`: abre una sesión (`autoon`), recoge un fotograma de vídeo y cuelga → foto de ahora.
 *   - `DuoxSession`: directo de vídeo y, con `pickup()`, audio bidireccional (el audio de la puerta solo
 *     llega al descolgar, es cosa del protocolo de Fermax).
 */
import { Device } from "mediasoup-client";
import type { Consumer, Producer, Transport } from "mediasoup-client/types";
import { io, type Socket } from "socket.io-client";
import type { HomeAssistant } from "../types";

/** Entidad `camera` del portero (la que sale en la lista de cámaras) */
export const DUOX_CAMERA = "camera.jardin_norte_portero_automatico_exterior_duox_doorbell_camera";
/** Config entry de la integración (los comandos `duox/*` lo piden) */
const ENTRY_ID = "01M6RCMBFVKXBW4DKH7S0WJ1RD";
const PROTOCOL_VERSION = "0.8.2";

export function isDuoxCamera(entity: string | undefined): boolean {
  return entity === DUOX_CAMERA;
}

interface CallInfo {
  socket_url: string;
  room_id: string;
  gcm_token: string;
  oauth_token: string;
  device_id?: string;
  access_door_key?: string;
  call_as?: string;
}

interface Ack<T = Record<string, unknown>> {
  error?: { code?: string };
  result?: T;
}

interface TransportData {
  id: string;
  dtlsParameters: unknown;
  iceCandidates: unknown;
  iceParameters: unknown;
}

interface JoinResult {
  routerRtpCapabilities: unknown;
  iceServers?: unknown;
  recvTransportVideo: TransportData;
  recvTransportAudio: TransportData;
  sendTransport: TransportData;
  producerIdVideo?: string;
}

/** Fermax manda algunos campos como JSON en texto y otros ya como objeto */
function parse<T>(v: unknown): T {
  return (typeof v === "string" ? JSON.parse(v) : v) as T;
}

export class DuoxSession {
  /** Vídeo de la puerta (existe tras `start`) */
  video?: MediaStream;
  /** Audio de la puerta (solo tras `pickup`) */
  audio?: MediaStream;
  private socket?: Socket;
  private device?: Device;
  private callInfo?: CallInfo;
  private recvVideo?: Transport;
  private recvAudio?: Transport;
  private send?: Transport;
  private consumers: Consumer[] = [];
  private mic?: Producer;
  private stopped = false;
  /** Se llama una vez si la sesión se corta sola (la puerta cuelga o se pierde la señal) */
  onEnd?: () => void;

  constructor(private hass: HomeAssistant) {}

  private emit<T>(event: string, data: unknown): Promise<Ack<T>> {
    return new Promise((resolve, reject) => {
      if (!this.socket) return reject(new Error("Sin conexión"));
      const timer = window.setTimeout(() => reject(new Error("La puerta no responde")), 15000);
      this.socket.emit(event, data, (res: Ack<T>) => {
        window.clearTimeout(timer);
        resolve(res);
      });
    });
  }

  /** Abre la llamada de monitor y deja el vídeo listo en `this.video` */
  async start(): Promise<MediaStream> {
    const ws = <T>(type: string, extra: object = {}) =>
      this.hass.callWS<T>({ type, entry_id: ENTRY_ID, ...extra });

    let info = await ws<CallInfo | null>("duox/active_call").catch(() => null);
    // Sin llamada en curso: se enciende el monitor (el WS espera hasta 30 s a que llegue la sala)
    info ??= await ws<CallInfo>("duox/autoon");
    if (this.stopped) throw new Error("Cancelado");
    this.callInfo = info;

    const socket = io(info.socket_url, { transports: ["websocket"], reconnection: false });
    this.socket = socket;
    const end = () => {
      if (this.stopped) return;
      void this.stop();
      this.onEnd?.();
    };
    socket.on("disconnect", end);
    socket.on("end_up", end);
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("No se pudo contactar con la puerta")), 10000);
      socket.on("connect", () => {
        window.clearTimeout(timer);
        resolve();
      });
      socket.on("connect_error", () => {
        window.clearTimeout(timer);
        reject(new Error("Error de señalización"));
      });
    });

    const joined = await this.emit<JoinResult>("join_call", {
      roomId: info.room_id,
      appToken: info.gcm_token,
      fermaxOauthToken: info.oauth_token,
      protocolVersion: PROTOCOL_VERSION,
    });
    if (joined.error || !joined.result) throw new Error(joined.error?.code ?? "No se pudo unir a la llamada");
    const r = joined.result;

    const device = new Device();
    await device.load({ routerRtpCapabilities: parse(r.routerRtpCapabilities) });
    this.device = device;
    const iceServers = r.iceServers ? parse<RTCIceServer[]>(r.iceServers) : undefined;

    this.recvVideo = this.recvTransport(r.recvTransportVideo, iceServers);
    this.recvAudio = this.recvTransport(r.recvTransportAudio, iceServers);
    this.send = this.sendTransport(r.sendTransport, iceServers);

    if (!r.producerIdVideo) throw new Error("La puerta no envía vídeo");
    const track = await this.consume(this.recvVideo, r.producerIdVideo);
    this.video = new MediaStream([track]);
    return this.video;
  }

  private connectHandler(t: Transport): void {
    t.on("connect", ({ dtlsParameters }, ok, fail) => {
      this.emit("transport_connect", { transportId: t.id, dtlsParameters })
        .then(() => ok())
        .catch(fail);
    });
  }

  private recvTransport(d: TransportData, iceServers?: RTCIceServer[]): Transport {
    const t = this.device!.createRecvTransport({
      id: d.id,
      dtlsParameters: parse(d.dtlsParameters),
      iceCandidates: parse(d.iceCandidates),
      iceParameters: parse(d.iceParameters),
      iceServers,
    });
    this.connectHandler(t);
    return t;
  }

  private sendTransport(d: TransportData, iceServers?: RTCIceServer[]): Transport {
    const t = this.device!.createSendTransport({
      id: d.id,
      dtlsParameters: parse(d.dtlsParameters),
      iceCandidates: parse(d.iceCandidates),
      iceParameters: parse(d.iceParameters),
      iceServers,
    });
    this.connectHandler(t);
    t.on("produce", ({ kind, rtpParameters, appData }, ok, fail) => {
      void (async () => {
        try {
          const res = await this.emit<{ producerId: string; consumer?: { producerId?: string } }>("pickup", {
            parameters: { kind, rtpParameters, appData },
            rtpCapabilities: this.device!.rtpCapabilities,
          });
          if (res.error || !res.result) throw new Error(res.error?.code ?? "No se pudo descolgar");
          ok({ id: res.result.producerId });
          const back = res.result.consumer?.producerId;
          if (back && this.recvAudio)
            this.audio = new MediaStream([await this.consume(this.recvAudio, back)]);
        } catch (e) {
          fail(e as Error);
        }
      })();
    });
    return t;
  }

  private async consume(transport: Transport, producerId: string): Promise<MediaStreamTrack> {
    const res = await this.emit<{
      id: string;
      producerId: string;
      kind: "audio" | "video";
      rtpParameters: unknown;
    }>("transport_consume", {
      transportId: transport.id,
      producerId,
      rtpCapabilities: this.device!.rtpCapabilities,
    });
    if (res.error || !res.result) throw new Error(res.error?.code ?? "No se pudo recibir el flujo");
    const c = await transport.consume({
      id: res.result.id,
      producerId: res.result.producerId,
      kind: res.result.kind,
      rtpParameters: parse(res.result.rtpParameters),
    });
    this.consumers.push(c);
    return c.track;
  }

  /** Descuelga: abre el micrófono y empieza a llegar el audio de la puerta (`this.audio`) */
  async pickup(): Promise<MediaStream | undefined> {
    if (!this.send) throw new Error("Sin conexión");
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error("Este navegador no da acceso al micrófono (¿sin HTTPS?)");
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.mic = await this.send.produce({ track: mic.getAudioTracks()[0] });
    const i = this.callInfo;
    void this.hass
      .callWS({
        type: "duox/attended",
        entry_id: ENTRY_ID,
        device_id: i?.device_id ?? "",
        access_door_key: i?.access_door_key ?? "",
        call_as: i?.call_as ?? "",
        room_id: i?.room_id ?? "",
      })
      .catch(() => undefined);
    return this.audio;
  }

  get micMuted(): boolean {
    return !!this.mic?.paused;
  }

  toggleMic(): void {
    if (!this.mic) return;
    if (this.mic.paused) this.mic.resume();
    else this.mic.pause();
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.socket?.connected) await this.emit("hang_up", {}).catch(() => undefined);
    this.mic?.track?.stop();
    for (const c of [this.mic, ...this.consumers]) c?.close();
    for (const t of [this.recvVideo, this.recvAudio, this.send]) t?.close();
    this.socket?.disconnect();
    this.video = this.audio = undefined;
    await this.hass.callWS({ type: "duox/hangup", entry_id: ENTRY_ID }).catch(() => undefined);
  }
}

/* ---------------------------------------------------------------- */
/* Foto de ahora mismo                                               */
/* ---------------------------------------------------------------- */

/** Edad máxima de una foto reciente antes de volver a encender el monitor */
const FRESH_MS = 60_000;
let cached: { at: number; url: string } | undefined;
let inflight: Promise<string | undefined> | undefined;

/**
 * Última foto guardada en el historial de llamadas de Fermax (la de la última persona que llamó).
 * Solo lee datos ya guardados: NO abre ninguna sesión de vídeo, así que no gasta uno de los 8 dispositivos
 * simultáneos que permite Fermax. `id` cambia con cada llamada.
 */
export async function lastCallPhotoInfo(
  hass: HomeAssistant,
): Promise<{ id: string; url: string } | undefined> {
  try {
    const history = await hass.callWS<{ photoId?: string }[]>({
      type: "duox/call_history",
      entry_id: ENTRY_ID,
    });
    const photoId = history?.find((h) => h.photoId)?.photoId;
    if (!photoId) return undefined;
    const res = await hass.callWS<{ image_b64: string | null }>({
      type: "duox/call_photo",
      entry_id: ENTRY_ID,
      photo_id: photoId,
    });
    return res.image_b64 ? { id: photoId, url: `data:image/jpeg;base64,${res.image_b64}` } : undefined;
  } catch {
    return undefined;
  }
}

export async function lastCallPhoto(hass: HomeAssistant): Promise<string | undefined> {
  return (await lastCallPhotoInfo(hass))?.url;
}

async function grabFrame(hass: HomeAssistant): Promise<string> {
  const session = new DuoxSession(hass);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  try {
    video.srcObject = await session.start();
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("La puerta no envía imagen")), 15000);
      video.addEventListener(
        "loadeddata",
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      void video.play().catch(() => undefined);
    });
    // Un instante para que llegue un fotograma completo y no el primero, a medio decodificar
    await new Promise((r) => window.setTimeout(r, 400));
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    video.srcObject = null;
    await session.stop();
  }
}

/**
 * Foto actual de la puerta (JPEG en `data:`). Se comparte entre todas las miniaturas y se reutiliza
 * durante 60 s, porque cada una enciende el monitor del portero. Si falla, devuelve la de la última llamada.
 */
export function freshSnapshot(hass: HomeAssistant): Promise<string | undefined> {
  if (cached && Date.now() - cached.at < FRESH_MS) return Promise.resolve(cached.url);
  inflight ??= grabFrame(hass)
    .then((url) => {
      cached = { at: Date.now(), url };
      return url;
    })
    .catch(() => lastCallPhoto(hass))
    .finally(() => {
      inflight = undefined;
    });
  return inflight;
}
