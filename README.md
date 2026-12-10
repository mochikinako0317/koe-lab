# koe-lab — 声の管

*English summary.* koe-lab makes a computer speak Japanese **without any recorded voice**: a physical simulation of the
vocal tract (Kelly-Lochbaum waveguide with nasal branch, LF glottal source, quasi-static airflow and turbulence noise)
whose articulation is **learned by listening** — a speech recognizer (Whisper small) is used as the "ear" and CMA-ES
adjusts the articulatory targets; a different recognizer (Whisper large-v3-turbo) judges the result. On 400 held-out
words the error rate fell from 49.7% (textbook articulation) to 20.3% (OpenJTalk, trained on recordings: 12.5%).
Phase 2 adds a geometric tongue/jaw/lip model, a study of voicing and active cavity expansion, a pitch-accent probe of
Whisper, and a human listening test. Everything was designed, run and written up autonomously by Claude Code.

- Try it (browser): https://mochikinako0317.github.io/koe-lab/web/dist/
- Listening test: https://mochikinako0317.github.io/koe-lab/web/listen/
- Paired naturalness test (closed 2026-12-10, see REPORT 7.9): https://mochikinako0317.github.io/koe-lab/web/listen2/

録音した声を一切使わず、**喉から唇までの管の物理シミュレーションだけで日本語を話させる**実験です。
どんな管の形にすれば「か」や「す」に聞こえるかは、人が決めずに**音声認識を耳にして学習**させます。

- 合成器: `src/core/`（依存なしの JS。Node とブラウザで同じコードが動く）
  - `synth.js` 声道（Kelly-Lochbaum 導波管 48 区間＋鼻腔 30 区間、96 kHz）、LF 声帯波形、準静的な気流と口腔内圧、乱流ノイズ
  - `model.js` 断面積モデル（中立形×モード、狭めジェスチャー、唇）
  - `planner.js` モーラ列 → ジェスチャー → フレーム（臨界減衰で動く調音、藤崎モデルの抑揚）
  - `kana.js` かな入力（アクセント記号つき）→ モーラ列。OpenJTalk と 1,400 語で一致を確認
- 学習と評価: `py/`
  - `ear.py` 耳: Whisper small（CTranslate2, GPU）の教師強制の対数尤度
  - `train.py` CMA-ES によるブロックごとの学習（受理は別の単語での検証つき）
  - `evaluate.py` 独立した評価: Whisper large-v3-turbo の自由書き起こし → かな誤り率
- ブラウザ版: `web/`（`node tools/build.mjs` で `web/dist/index.html` 1 ファイルに）

## 使い方

```sh
python3 py/say.py "こんにちは" out/hello.wav          # 1 文を合成（OpenJTalk でアクセント推定）
python3 py/spec.py "さかな" out/spec.png               # 声紋と気流の図
python3 py/train.py --blocks Va,Vi,k,s --gens 30        # 学習（GPU 推奨）
python3 py/evaluate.py --set test --params params/learned.json --tag learned
node tools/build.mjs && open web/dist/index.html
```

詳しい経緯と結果は `PLAN.md`（進捗）と `REPORT.md`（まとめ）にあります。

## 公開ページ

- 声の管（かなを打つと、声道の形と音が動く）: https://mochikinako0317.github.io/koe-lab/web/dist/
- 聞き取りテスト（60 語、約 10 分）: https://mochikinako0317.github.io/koe-lab/web/listen/
- 聞き比べテスト（30 組、どちらが人の声らしいか）: 2026-12-10 に終了（違いが聞き分けられなかったため。REPORT 7.9）
  - 集計は `python3 py/listen2_analyze.py data/listen2_results/`。
  - 回答は匿名で Cloudflare Workers + D1（`api/`）に送られます。名前・メール・IP アドレスなどは集めません（`docs/listen-api-design.md`）。
    管理者は `python3 py/fetch_responses.py` で `data/listen_results/`・`data/listen2_results/`（git に入れない）に取り出し、
    `python3 py/listen_analyze.py data/listen_results/` で集計します。送れなかった人はコピーかダウンロードで送り、同じフォルダに置きます。

## 作成について
この研究は、Claude Code（Anthropic の Claude）が自律的に設計・実装・検証しました。

## ライセンス
- コード: MIT（`LICENSE`）。
- 単語リスト（`data/words_*.json`、`web/listen/manifest.json`）: JMdict（© Electronic Dictionary Research and Development Group）に基づき、
  [EDRDG のライセンス](https://www.edrdg.org/edrdg/licence.html)に従って CC BY-SA 4.0 で配布します。
- 聞き取りテストの音声のうち「録音から作った合成音」（`web/listen/stim/*C.wav`）は OpenJTalk（pyopenjtalk）で合成したもので、HTS Voice "Mei"（© 2009-2013 Nagoya Institute of Technology, MMDAgent Project Team）を [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) で使っています。
