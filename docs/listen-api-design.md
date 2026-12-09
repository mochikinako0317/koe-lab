# 聴取テストの回答を匿名で自動送信する

**状態（2026-12-09）**: 実装・公開済み。API は `https://koe-listen-api.battlecatsgachasim.workers.dev/v1/responses`（コードは `api/`）。決定: GitHub Pages + Workers + D1、TBC_Roll と同じアカウント、「日本語は母語か」を追加、「送信して結果を見る」で送信、Turnstile は入れない。

実装して分かったこと:
- workers.dev のサブドメインは `battlecatsgachasim`。個人名ではないが、同じアカウントの別の公開物（TBC_Roll）と結びつく。
- 送り手ごとの流量制限（Workers の Rate Limiting、60 秒に 3 件）は、公式にも「1 か所で数える近似」で、本番では 4 件目も通った。確実な歯止めは D1 で数える 1 日 500 件・合計 5,000 件の上限。

2026-12-09。テスト 1（`web/listen/`）とテスト 2（`web/listen2/`）の回答を、GitHub Pages の画面から
Cloudflare Workers の API に送り、D1 に保存する。今のコピー・ダウンロードは、送れなかったときの予備として残す。

## 1. 今の実装とデータ形式

| | テスト 1（聞き取り） | テスト 2（聞き比べ） |
|---|---|---|
| 画面 | `web/listen/index.html` | `web/listen2/index.html` |
| 途中の保存 | localStorage `koe-listen` | localStorage `koe-listen2` |
| 途中の状態 | `{v, rot, order[60], trials[{i,c,text,nat,plays,ms}], started, finished, done}` | `{v, order[30], aIsBase[30], trials[{i,v,aIsBase,choice,pick,playsA,playsB,ms}], started, finished, done}` |
| ダウンロードの JSON | `{test, answered_at, answered_at_iso, started_at_iso, rot, summary[], items[{order,voice,code,i,word,reading,heard,unintelligible,correct,naturalness,plays,ms}]}` | `{test, answered_at, answered_at_iso, started_at_iso, summary[], items[{order,i,word,variant,label,a_is_base,choice,pick,playsA,playsB,ms}]}` |
| 集計 | `py/listen_analyze.py <dir>`（`items` の JSON・コピーした文字・artifact の db を読む） | `py/listen2_analyze.py <dir>` |
| 問題の素材 | `manifest.json`（seed 2026、60 語 × 3 声） | `manifest.json`（seed 2027、30 組） |

- claude.ai の artifact 版（テスト 1）は db にも保存するが、Claude のアカウントが要る。新しい仕組みは GitHub Pages 版だけに入れ、artifact 版はそのままにする（あとで Pages 版へ案内するだけにしてもよい）。
- 集計は `items` の形を読むので、サーバーに送る中身もダウンロードの JSON と同じ形にすれば、集計はほぼ変えずに済む。

## 2. ほかの方法との比較

| 方法 | 評価 |
|---|---|
| Google フォームへ画面から送る | 送れたかどうかが画面から分からない（応答が読めない）。「成功・失敗を伝える」を満たせない。データは Google アカウント側に入る。 |
| Formspree などの外部フォーム | 無料枠が小さく（月 50 件程度）、送った人の IP などを先方が保存する。匿名性を自分で保証できない。 |
| Cloudflare Pages に引っ越して Pages Functions + D1（TBC_Roll と同じ） | 同じオリジンなので CORS が要らず一番素直。ただし公開場所が GitHub Pages から変わる。 |
| **GitHub Pages + Workers + D1（第一候補）** | 公開場所はそのまま。異なるオリジンなので CORS の設定が要る。以下はこれで設計する。 |

## 3. 構成

```
回答者のブラウザ（mochikinako0317.github.io/koe-lab/web/listen*/）
   │  POST /v1/responses   JSON（匿名の回答）
   ▼
Cloudflare Worker  koe-listen-api（workers.dev か独自ドメイン）
   │  検証 → INSERT（送信 ID で重複を防ぐ）
   ▼
D1  koe-listen（新しい DB。TBC_Roll の DB とは分ける）

管理者:  wrangler d1 execute koe-listen --remote --json  →  py/fetch_responses.py  →  data/listen_results/ ・ data/listen2_results/（git に入れない）
```

- 読み出し用の API は**作らない**。回答を取り出せるのは、Cloudflare アカウントで wrangler を使える管理者だけになる。公開の読み出し口がないので、鍵の漏れや認証の不備で回答が漏れる心配がない。
- Worker のコードと D1 のテーブル定義は公開リポジトリに入れてよい（秘密は含まない）。秘密の値（後述のソルト）は `wrangler secret` に置く。

## 4. API

`POST /v1/responses`（`Content-Type: application/json`、最大 32 KB）

```json
{
  "schema": 1,
  "test": "listen1",                 // "listen1" | "listen2"
  "submission_id": "6f1c…（UUID v4）",   // テストを始めたときにブラウザで作り、localStorage に保存
  "stim": "listen1-seed2026",        // どの問題の組か（manifest の seed から）
  "survey": { "device": "earphones", "noise": "quiet", "hearing": "normal" },   // 任意。答えないときは null
  "result": { "summary": [...], "items": [...] }   // 今のダウンロード JSON から日時を除いたもの
}
```

応答（画面はこれで表示を決める）

| 状況 | HTTP | 本文 |
|---|---|---|
| 保存した | 201 | `{"ok":true,"receipt":"6F1C2A9B"}`（送信 ID の先頭 8 文字。回答の取り消しを頼むときに使う） |
| 同じ送信 ID がすでにある | 200 | `{"ok":true,"duplicate":true,"receipt":"6F1C2A9B"}`（再送は成功として扱う） |
| 形式が違う | 400 | `{"ok":false,"error":"invalid"}` |
| 大きすぎる | 413 | |
| 送りすぎ | 429 | |
| サーバーの不調・無料枠の上限 | 5xx | |

`OPTIONS`（CORS の事前確認）は、許可したオリジンにだけ答える。

## 5. D1 のテーブル

```sql
CREATE TABLE responses (
  submission_id TEXT PRIMARY KEY,          -- ブラウザで作った乱数の UUID。人とは結びつかない
  test          TEXT NOT NULL CHECK (test IN ('listen1', 'listen2')),
  schema        INTEGER NOT NULL,
  stim          TEXT NOT NULL,
  received_on   TEXT NOT NULL,             -- 受け取った日（UTC の日付だけ。時刻は残さない）
  survey        TEXT,                      -- JSON（選択肢の値だけ）
  result        TEXT NOT NULL,             -- JSON（items と summary）
  flags         TEXT                       -- 検証で気づいた点（例: "fast" = 全体が短すぎる）。除外の判断用
);
CREATE INDEX responses_test ON responses (test);
```

- テスト 1 と 2 は `test` 列で分ける（同じ検証の仕組みを使え、取り出すときに `WHERE test = …` で分かれる）。表を 2 つに分けてもよい。
- 1 件はテスト 1 でおよそ 12 KB、テスト 2 で 6 KB（D1 の SQL 文の上限 100 KB に十分収まる）。

## 6. 画面の流れ

1. **最初の説明**に足す: 「回答は匿名で、研究の目的にだけ使います。名前やメールアドレスなど、あなたが誰か分かる情報は集めません。最後に回答を送信します。」
2. **最後の問題のあと、任意の質問**（下の 7）を 1 画面で出し、「送信して結果を見る」ボタン。押したときに送る（送ることを本人が選んだ形にする）。
3. 送信中は「送信しています…」。ボタンは押せなくする（二重送信を防ぐ）。
4. **成功**: 「送信しました。ご協力ありがとうございました。（受付番号 6F1C2A9B。回答を取り消したいときは、この番号を伝えてください）」。localStorage に送信済みと記録し、読み込み直しても「送信済み」と出す。
5. **失敗**: 「送信できませんでした。通信を確認して、もう一度送ってください。」と「もう一度送る」ボタン。何度押しても同じ送信 ID なので、二重に保存されない。
   送れないままの人のために、今のコピー・ダウンロードを「送信できないときは」の下に残す。
6. 結果の表（正答数・人らしさ）は今までどおり見せる。

## 7. 任意の質問（どれも「答えない」を選べる、自由記述はなし）

- 聞いた機器: イヤホン ／ ヘッドホン ／ スマートフォンやパソコンのスピーカー ／ その他
- 周りの音: 静か ／ 少し音がある ／ うるさい
- 自分の聴力: 問題ない ／ 少し聞こえにくい ／ 聞こえにくい
- （提案）日本語は母語ですか: はい ／ いいえ　— 聞き取りの成績に大きく効くので、入れるかどうか決めてほしい。

自由記述を置かないのは、名前や連絡先などを書き込まれて匿名でなくなるのを防ぐため。

## 8. 匿名性

- 集めないもの: 名前、メール、アカウント、IP アドレス、User-Agent、Cookie、正確な日時、端末の識別子。
- 送信 ID はブラウザで作った乱数で、送信の重複を防ぐためだけに使う。
- 日時: 送る中身から `answered_at` などを除き、サーバーは受け取った**日付**だけを残す（時刻とタイムゾーンは残さない）。
- IP: アプリケーションは保存しない。流量制限のためにだけ、IP と秘密のソルト（毎日変わる）を混ぜたハッシュを Cloudflare のキャッシュに数分だけ置く（D1 とログには書かない）。
- Worker のログ: Workers Logs（observability）を切り、`console.log` でリクエストの中身やヘッダーを出さない。
- **残る限界**（回答者への説明と、集計の出し方で配慮する）:
  - Cloudflare 自身は通信の仕組みとして IP を一時的に扱う。アプリケーションの外のことなので、説明では「この研究では保存しない」と書く。
  - 人数が少ないと、管理者が「いつ誰に頼んだか」と受け取った日・任意の質問の答え（例:「少し聞こえにくい」）を突き合わせて、誰の回答か推測できてしまう。日付だけにしても、1 日 1 人なら分かる。公開するのは集計だけにし、1 人ずつの回答は公開しない。
  - workers.dev のアドレスには Cloudflare アカウントのサブドメインが入り、画面のコードから誰でも見える。個人が分かる名前なら、独自ドメインか別の名前にする。

## 9. 不正・二重送信への対策

- **CORS**: `https://mochikinako0317.github.io` と開発用の `localhost` だけ許可（ブラウザ以外からの送信は防げないので、これだけには頼らない）。
- **厳しい検証**（合わないものは 400）:
  - `test`・`schema`・`stim` が決まった値。
  - テスト 1 は 60 問、テスト 2 は 30 組ちょうど。問題の番号は範囲内で重複なし。manifest と同じ組み合わせ（声の割り当て、変更の種類）になっている。
  - 文字の長さ（聞き取った読みは 40 文字まで）、評価は 0〜5、選択肢は決まった値だけ。知らない項目があれば拒否。
- **二重送信**: 送信 ID を主キーにして `INSERT … ON CONFLICT DO NOTHING`。再送は同じ受付番号を返す。画面でも送信中はボタンを止め、送信済みを記録する。同じ人がブラウザの記録を消して 2 回受けることは防げない（人を特定しない以上、避けられない）。
- **送りすぎ**: ハッシュした IP ごとに 10 分で 5 件まで（TBC_Roll の `rateLimit.js` と同じ Cache API の方式）。全体でも 1 日 500 件、合計 5,000 件を超えたら受け付けない（無料枠と DB を守るため）。
- **不自然な回答**: 全体が短すぎる（テスト 1 で 2 分未満など）、音を一度も再生していない、などは拒否せず `flags` に記録し、事前に決めた除外の基準（REPORT 7.7）で扱う。
- **より強い対策（必要なら後で）**: Cloudflare Turnstile（無料の、人かどうかの確認）。外部のスクリプトが入り、Cloudflare に端末の情報を送るので、まずは入れずに始め、荒らされたら入れる。

## 10. 無料枠の見積もり

Workers Free と D1 Free の上限（2026-12 時点の公式資料）と、この使い方での量。

| 項目 | 無料枠 | 見込み（回答 100 件） |
|---|---|---|
| Workers のリクエスト | 1 日 100,000 | 1 件あたり 2（事前確認＋本体）＋再送 → 数百 |
| Worker の CPU | 1 回 10 ms | 検証と 1 回の書き込みで数 ms |
| D1 の書き込み | 1 日 100,000 行 | 100 行 |
| D1 の読み出し | 1 日 500 万行 | 取り出しのときに数百行 |
| D1 の容量 | 1 DB 500 MB（アカウント 5 GB、DB 10 個まで） | 約 1.5 MB |

- 1,000 人が答えても容量は 15 MB ほどで、無料枠の 3% にとどまる。
- 2026-09 以降、無料枠の 1 日の上限を超えると D1 の問い合わせが失敗する（保存済みのデータは消えない）。全体の受け付け上限（1 日 500 件）を置くので、超えることはない。
- 費用がかかるのは独自ドメインを使う場合だけ（workers.dev なら無料）。

## 11. 互換性

- `result` はダウンロードの JSON と同じ形（日時の項目を除く）なので、`py/fetch_responses.py` が D1 から取り出して `data/listen_results/<送信 ID>.json`・`data/listen2_results/<送信 ID>.json` に書けば、今の集計がそのまま読める。`survey` と `flags` も同じファイルに入れ、集計で除外や条件の比較に使えるようにする。
- これまでのコピー・ダウンロードで届いた分（予備調査の 2 人を含む）は今のまま読める。
- 途中まで答えている人の localStorage は形を変えずに読み、送信 ID がなければその場で作る。

## 12. 決めてほしいこと

1. 構成: GitHub Pages + Workers（第一候補）でよいか、Cloudflare Pages へ移して TBC_Roll と同じ Pages Functions にするか。
2. Cloudflare アカウント: TBC_Roll と同じアカウントでよいか。workers.dev のサブドメイン名に個人が分かる名前が入っていないか。
3. 任意の質問に「日本語は母語か」を入れるか。
4. 送信のタイミング: 最後の「送信して結果を見る」で送る案でよいか（完全に自動にもできる）。
5. Turnstile は最初は入れない、でよいか。

## 13. 実装の手順（承認後）

1. `api/`（Worker、`wrangler.toml`、`schema.sql`）を作り、手元（`wrangler dev` と手元の D1）で検証とテストを通す。
2. D1 を作ってテーブルを入れ、Worker を公開する（アカウントでのログインが要る: `npx wrangler login`）。
3. 2 つの画面に、説明文・任意の質問・送信と再送の表示を足す。Playwright で成功・失敗・再送・二重送信を確かめる。
4. `py/fetch_responses.py` を作り、取り出し → 集計まで通す。テストの回答は確認後に D1 から消す。
