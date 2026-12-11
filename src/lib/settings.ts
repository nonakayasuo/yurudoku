import { getItem, setItem } from "./storage";

export type FontId = "ud" | "kyokasho" | "gothic" | "mincho";
export type ThemeId = "auto" | "light" | "sepia" | "dark" | "contrast";
export type ViewId = "page" | "sentence";

export interface Settings {
  /** 文字の大きさ（px） */
  fontSize: number;
  /** 行間（倍） */
  lineHeight: number;
  /** 字間（em） */
  letterSpacing: number;
  /** 1行の長さ（em ≒ 全角の字数） */
  width: number;
  font: FontId;
  theme: ThemeId;
  /** ふつうの表示か、1文ずつの表示か */
  view: ViewId;
  /** ルビの段階（src/lib/ruby.ts の RUBY_LEVELS。-1 はなし） */
  ruby: number;
  /** 読み上げの速さ（倍） */
  rate: number;
  /** 読み上げの声（voiceURI。空ならブラウザの日本語の既定） */
  voice: string;
}

export const DEFAULT_SETTINGS: Settings = {
  fontSize: 20,
  lineHeight: 2,
  letterSpacing: 0.05,
  width: 34,
  font: "ud",
  theme: "auto",
  view: "page",
  ruby: -1,
  rate: 1,
  voice: "",
};

export const FONTS: Record<FontId, { label: string; stack: string }> = {
  ud: {
    label: "UDゴシック",
    // 同梱の BIZ UDPゴシック（src/lib/fonts.ts で読み込む）を先に使う
    stack: '"Yurudoku BIZ UDPGothic","BIZ UDPGothic","BIZ UDPゴシック","Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",Meiryo,sans-serif',
  },
  kyokasho: {
    label: "教科書体",
    // Windows の UD デジタル教科書体があればそれを、なければ同梱の Klee One を使う
    stack: '"UD Digi Kyokasho NK-R","UDデジタル教科書体 NK-R","UD Digi Kyokasho N-R","Yurudoku Klee One","Hiragino Mincho ProN","Yu Mincho",serif',
  },
  gothic: {
    label: "ゴシック",
    stack: '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",Meiryo,sans-serif',
  },
  mincho: {
    label: "明朝",
    stack: '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif',
  },
};

export const THEMES: Record<ThemeId, string> = {
  auto: "端末に合わせる",
  light: "白",
  sepia: "生成り",
  dark: "黒",
  contrast: "はっきり",
};

export const VIEWS: Record<ViewId, string> = {
  page: "ふつう",
  sentence: "1文ずつ",
};

const KEY = "settings";

export async function loadSettings(): Promise<Settings> {
  const saved = await getItem<Partial<Settings>>("sync", KEY);
  return { ...DEFAULT_SETTINGS, ...saved };
}

export function saveSettings(settings: Settings): Promise<void> {
  return setItem("sync", KEY, settings);
}
