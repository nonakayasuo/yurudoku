/** 字幕・歌詞パネルに出すものの取り方。YouTube の字幕と Spotify の歌詞で差し替える */

export interface SourceTrack {
  id: string;
  name: string;
}

export interface SourceContent {
  /** 1行ずつの文 */
  lines: string[];
  /** 段落（lines の番号のまとまり） */
  paras: number[][];
  /** 選べる字幕（なければ空） */
  tracks: SourceTrack[];
  track: string | null;
  /** lines が空のときに出す文 */
  empty?: string;
  /** いまの行を追いかけられない・位置を移動できないとき（同期されていない歌詞など）、その理由 */
  unsynced?: string;
  /** ライブ配信など、行があとから増えていくとき。lines は空で始まり、append で届く */
  live?: boolean;
  /** live で、まだ行がないときに出す文 */
  waiting?: string;
  /** lines が空のときに、empty の下に出すボタン。押したら run のあと読み込み直す */
  action?: { text: string; run(): Promise<void> };
}

export interface SourceEvents {
  /** いまの行が変わったかもしれない */
  tick(): void;
  /** 中身が変わった（別の動画・曲になった） */
  reload(): void;
  /** パネルを出す場面ではなくなった */
  close(): void;
  /** live：行が1つ確定した（newPara なら新しい段落にする） */
  append(text: string, newPara: boolean): void;
  /** live：いま画面に出ている、まだ確定していない字幕 */
  interim(text: string): void;
}

export interface CaptionSource {
  /** 「字幕」「歌詞」 */
  noun: string;
  /** パネルの置き場所を変えるための名前 */
  site: string;
  /** 読み込む。読み込めなかったら理由つきの Error を投げる */
  load(track: string | null): Promise<SourceContent>;
  /** いまの行（なければ -1） */
  current(): number;
  /** 変化を知らせ始める。戻り値で止める */
  watch(events: SourceEvents): () => void;
  /** その行から再生する */
  seek(index: number): void;
  /** 段落の頭に置く「ここから再生」ボタンの文と説明 */
  paraButton(index: number): { text: string; label: string };
  /** パネルを閉じるときの後片付け */
  dispose?(): void;
}
