/**
 * 拡張の裏側の見えないページ（offscreen document）。
 * タブの音声を取り込み、そのまま聞こえるように流し直しつつ、話の切れ目ごとに Whisper で文字にして返す。
 * 音声はこのパソコンの外へ出さない（外とやりとりするのは、最初のモデルの取り込みだけ）。
 */
import { createTranscriber, type ModelSize, type Transcriber } from "./asr/engine";
import { cleanTranscript, Segmenter, type Segment } from "./asr/segmenter";
import type { AsrEvent, AsrLanguage } from "./lib/audio-captions";

interface StartMessage {
  target: "offscreen";
  type: "start";
  streamId: string;
  tabId: number;
  language: AsrLanguage;
  model: ModelSize;
}

interface Session {
  tabId: number;
  stop(): void;
}

let session: Session | null = null;
const transcribers = new Map<ModelSize, Promise<Transcriber>>();
/** 認識が追いつかないとき、これより多くたまった古い区切りは捨てる（遅れすぎた字幕は役に立たない） */
const MAX_QUEUE = 3;

const emit = (tabId: number, event: AsrEvent) =>
  chrome.runtime.sendMessage({ type: "yurudoku:asr-event", tabId, event }).catch(() => {});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen") return;
  if (msg.type === "start") {
    start(msg as StartMessage).then(
      () => sendResponse({ ok: true }),
      (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
    );
    return true;
  }
  if (msg.type === "stop") {
    session?.stop();
    session = null;
    sendResponse({ ok: true });
  }
});

async function start(msg: StartMessage): Promise<void> {
  session?.stop();
  session = null;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: msg.streamId } },
    video: false,
  } as unknown as MediaStreamConstraints);

  // 取り込むとタブの音が消えるので、ふつうの音質のまま流し直す
  const play = new AudioContext();
  play.createMediaStreamSource(stream).connect(play.destination);
  // 認識用：16kHz にして集める
  const rec = new AudioContext({ sampleRate: 16000 });
  await rec.audioWorklet.addModule(chrome.runtime.getURL("asr-worklet.js"));
  const node = new AudioWorkletNode(rec, "yurudoku-capture", { numberOfOutputs: 0 });
  rec.createMediaStreamSource(stream).connect(node);

  const startedAt = performance.now();
  const segmenter = new Segmenter();
  const queue: Segment[] = [];
  let stopped = false;
  let busy = false;
  let previous = "";
  let transcriber: Transcriber | null = null;

  const pump = async () => {
    if (busy || !transcriber) return;
    busy = true;
    try {
      while (!stopped && queue.length) {
        while (queue.length > MAX_QUEUE) queue.shift();
        const seg = queue.shift()!;
        const raw = await transcriber.transcribe(seg.audio, msg.language);
        if (stopped) break;
        const text = cleanTranscript(raw, previous);
        if (!text) continue;
        previous = text;
        emit(msg.tabId, { kind: "text", text, ago: (performance.now() - startedAt) / 1000 - seg.start });
      }
    } catch (e) {
      emit(msg.tabId, { kind: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  };

  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (stopped) return;
    const segs = segmenter.push(e.data);
    if (!segs.length) return;
    queue.push(...segs);
    void pump();
  };

  const me: Session = {
    tabId: msg.tabId,
    stop() {
      if (stopped) return;
      stopped = true;
      node.port.onmessage = null;
      for (const t of stream.getTracks()) t.stop();
      void play.close();
      void rec.close();
    },
  };
  session = me;

  // モデルは取り込みと並行して読み込む（読み込み中に話した分は、たまった区切りの新しいものから認識する）
  let loading = transcribers.get(msg.model);
  if (!loading) {
    loading = createTranscriber(msg.model, chrome.runtime.getURL("ort/"), (p) => {
      if (!stopped) emit(msg.tabId, { kind: "progress", ...p });
    });
    transcribers.set(msg.model, loading);
    loading.catch(() => transcribers.delete(msg.model));
  }
  loading.then(
    (t) => {
      if (stopped) return;
      transcriber = t;
      emit(msg.tabId, { kind: "ready", device: t.device });
      void pump();
    },
    (e) => {
      if (stopped) return;
      emit(msg.tabId, { kind: "error", message: `音声認識のモデルを読み込めませんでした（${e instanceof Error ? e.message : String(e)}）` });
      me.stop();
    },
  );
}
