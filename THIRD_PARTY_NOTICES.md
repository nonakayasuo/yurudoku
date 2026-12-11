# 同梱しているもののライセンス

ゆる読（MIT）は、次のものを拡張の中に同梱しています。

| もの | 用途 | ライセンス |
|---|---|---|
| [@mozilla/readability](https://github.com/mozilla/readability) | 対応サイト以外の本文の推定 | Apache License 2.0 |
| [@patdx/kuromoji](https://github.com/patdx/kuromoji.js)（[kuromoji.js](https://github.com/takuyaa/kuromoji.js) の派生） | ルビのための形態素解析 | Apache License 2.0 |
| kuromoji.js の辞書（mecab-ipadic-2.7.0-20070801 から作られたもの） | 同上 | IPADIC のライセンス（奈良先端科学技術大学院大学。再配布・改変可、著作権表示を残す） |
| [BIZ UDPゴシック](https://github.com/googlefonts/morisawa-biz-ud-gothic)（[Fontsource](https://fontsource.org/) の分割版） | 書体「UDゴシック」 | SIL Open Font License 1.1 |
| [Klee One](https://github.com/fontworks-fonts/Klee)（Fontsource の分割版） | 書体「教科書体」 | SIL Open Font License 1.1 |

`src/lib/kanji-grades.ts` は、文部科学省の小学校学習指導要領（2017年告示）別表「学年別漢字配当表」と、常用漢字表（2010年告示）をもとに作ったデータです。常用漢字の一覧の確認には [kanji-data](https://github.com/davidluzgouveia/kanji-data)（MIT License）を使いました。
