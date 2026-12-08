# koe-lab — 声の管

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
