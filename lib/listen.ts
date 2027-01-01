/**
 * VOICE TEST: the microphone. Two ways to hear:
 *  - record():  cuts the talking into phrases at each pause and hands over the recordings (for Grok)
 *  - dictate(): the browser's own speech-to-text (Chrome, Edge and Safari), used until Grok is connected
 * Both keep going until stop() is called.
 */
export type Listener = { stop: () => void };
type On = { level?: (n: number) => void; error: (message: string) => void };

const PAUSE = 1100; // ms of quiet that ends a phrase
const LONGEST = 45_000;

const micError = (e: unknown) => {
  const name = (e as { name?: string })?.name ?? "";
  return name === "NotAllowedError" || name === "not-allowed" || name === "service-not-allowed"
    ? "The microphone is blocked. Allow it for this site, then tap the mic again."
    : name === "NotFoundError" || name === "audio-capture"
      ? "No microphone was found."
      : "The microphone stopped working. Tap it to try again.";
};

export async function record(on: On & { phrase: (audio: Blob) => void }): Promise<Listener> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    throw new Error(micError(e));
  }
  const ctx = new AudioContext();
  const ear = ctx.createAnalyser();
  ear.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(ear);
  const buf = new Float32Array(ear.fftSize);
  const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t));

  let stopped = false;
  let rec: MediaRecorder;
  let began = 0;
  let spoke = 0; // ms of talking in this phrase
  let quietAt = 0;
  let room = 0.008; // background noise (fans, saws), tracked as it changes

  const begin = () => {
    const parts: Blob[] = [];
    const mine = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    rec = mine;
    began = Date.now();
    spoke = 0;
    let keep = false;
    mine.ondataavailable = (e) => e.data.size && parts.push(e.data);
    mine.onstop = () => {
      if (keep && parts.length) on.phrase(new Blob(parts, { type: mine.mimeType }));
      if (stopped) stream.getTracks().forEach((t) => t.stop());
    };
    finish = () => {
      keep = spoke >= 250;
      if (mine.state !== "inactive") mine.stop();
    };
    mine.start();
  };
  let finish = () => {};
  begin();

  const timer = setInterval(() => {
    ear.getFloatTimeDomainData(buf);
    const loud = Math.sqrt(buf.reduce((n, x) => n + x * x, 0) / buf.length);
    on.level?.(Math.min(1, loud * 9));
    const now = Date.now();
    const talking = loud > Math.max(0.012, room * 2.2);
    room += (loud - room) * (loud < room ? 0.2 : talking ? 0.002 : 0.03);
    if (talking) {
      spoke += 80;
      quietAt = now;
    }
    const ended = spoke >= 250 && now - quietAt > PAUSE;
    // Quiet for a while: start fresh so the next phrase isn't mostly silence.
    if (ended || now - began > (spoke >= 250 ? LONGEST : 12_000)) {
      if (!ended && spoke < 250 && now - quietAt < 400) return;
      finish();
      begin();
    }
  }, 80);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      void ctx.close();
      if (rec.state === "inactive") stream.getTracks().forEach((t) => t.stop());
      else finish();
      on.level?.(0);
    },
  };
}

type Speech = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: (e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
};
const speechClass = () => {
  const w = window as unknown as Record<string, (new () => Speech) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canDictate = () => typeof window !== "undefined" && !!speechClass();

export function dictate(on: On & { text: (t: string) => void; partial: (t: string) => void }): Listener {
  const Cls = speechClass();
  if (!Cls) throw new Error("This browser can't turn speech into text. Type it instead, or use Chrome.");
  const sr = new Cls();
  let stopped = false;
  let quick = 0;
  let started = 0;
  sr.continuous = true;
  sr.interimResults = true;
  sr.lang = "en-US";
  sr.onresult = (e) => {
    let partial = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) on.text(t.trim());
      else partial += t;
    }
    on.partial(partial);
  };
  sr.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    stopped = true;
    on.error(e.error === "network" ? "Speech needs a signal. Type it instead." : micError({ name: e.error }));
  };
  // Browsers stop listening after a quiet spell; keep going until the mic is tapped off.
  sr.onend = () => {
    if (stopped) return;
    quick = Date.now() - started < 1000 ? quick + 1 : 0;
    if (quick > 4) {
      stopped = true;
      on.error("The microphone stopped working. Tap it to try again.");
      return;
    }
    started = Date.now();
    sr.start();
  };
  started = Date.now();
  sr.start();
  return {
    stop: () => {
      stopped = true;
      sr.stop();
    },
  };
}
