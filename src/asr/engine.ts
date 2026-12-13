/**
 * 音声認識（Whisper）を、このパソコンの中で動かす。
 * モデルは最初の1回だけ Hugging Face から取り込み、ブラウザに保存して使い回す。音声はどこにも送らない。
 */
import { env, pipeline } from "@huggingface/transformers";

export type ModelSize = "base" | "small";

/**
 * 日本語の読み上げ 19.5 秒で試した結果（2026-12、M 系の Mac）：
 * small を WebGPU・4bit で動かすと 5 秒で、固有名詞もおおむね正しい。base を CPU・8bit で動かすと 10 秒だが、聞き間違いが目立つ。
 * base は 4bit のほうがファイルが大きいので、いつも CPU・8bit で動かす。
 */
export const MODELS: Record<ModelSize, { id: string }> = {
  base: { id: "onnx-community/whisper-base" },
  small: { id: "onnx-community/whisper-small" },
};

export type AsrLanguage = "japanese" | "english";

export interface Progress {
  /** 0〜1。取り込み中のファイル全体の割合 */
  ratio: number;
  loadedMB: number;
  totalMB: number;
}

export interface Transcriber {
  device: "webgpu" | "wasm";
  transcribe(audio: Float32Array, language: AsrLanguage): Promise<string>;
}

/**
 * @param wasmBase onnxruntime の wasm を置いた場所（拡張の中。外から読み込まない）
 */
export async function createTranscriber(
  size: ModelSize,
  wasmBase: string,
  onProgress?: (p: Progress) => void,
): Promise<Transcriber> {
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  const onnx = env.backends.onnx as { wasm?: { wasmPaths?: string; numThreads?: number } };
  if (onnx.wasm) {
    onnx.wasm.wasmPaths = wasmBase;
    onnx.wasm.numThreads = 1;
  }
  const device = size === "small" && (await hasWebGPU()) ? "webgpu" : "wasm";

  const files = new Map<string, { loaded: number; total: number }>();
  const load = () => pipeline("automatic-speech-recognition", MODELS[size].id, {
    device,
    // WebGPU では 4bit（q4）、CPU（wasm）では 8bit（q8）が速い
    dtype: device === "webgpu" ? "q4" : "q8",
    progress_callback: (e: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (e.status !== "progress" || !e.file || !e.total) return;
      files.set(e.file, { loaded: e.loaded ?? 0, total: e.total });
      let loaded = 0;
      let total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      onProgress?.({ ratio: total ? loaded / total : 0, loadedMB: loaded / 1e6, totalMB: total / 1e6 });
    },
  } as never);
  // 大きいファイルの取り込みは、たまに途中で切れる（取り込み済みの分はキャッシュに残る）ので、1回だけやり直す
  const asr = await load().catch(() => load());

  return {
    device,
    async transcribe(audio, language) {
      const out = (await asr(audio, { language, task: "transcribe" } as never)) as { text?: string } | { text?: string }[];
      return (Array.isArray(out) ? out.map((o) => o.text ?? "").join("") : (out.text ?? "")).trim();
    },
  };
}

async function hasWebGPU(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}
