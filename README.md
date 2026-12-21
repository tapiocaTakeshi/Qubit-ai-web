# Qubit ai Web

RunPod Serverless 上で動く Qubit ai モデル、および [qubit.cpp](https://github.com/tapiocaTakeshi/qubit.cpp)
で動く Qubit Fox とやり取りできる Web アプリです。
Next.js (App Router) + Tailwind CSS で構築しています。

## 構成

- `app/page.tsx` … チャット画面
- `components/Chat.tsx` … チャット UI（送信・停止・クリア・デバッグ表示）
- `app/api/generate/route.ts` … ブラウザからのリクエストを受け、サーバー側で RunPod を呼び出す API
- `lib/runpod.ts` … RunPod `runsync` クライアント
- `lib/qubitcpp.ts` … qubit.cpp `llama-server` の `/completion` ストリーミングクライアント
- `lib/foxBrowser.ts`、`public/qubit/` … ブラウザ内で Qubit Fox を動かす WebAssembly と Web Worker

## Qubit Fox（qubit.cpp）

モデル選択の「Qubit Fox (qubit.cpp)」は、[qubit.cpp](https://github.com/tapiocaTakeshi/qubit.cpp) で動く
Qubit Fox（NeuroQuantum、約 73M パラメータ）を使います。動かし方は 2 通りで、設定に応じて自動で切り替わります。

| `QUBIT_CPP_URL` | 動く場所 | 説明 |
| --- | --- | --- |
| 未設定（既定） | **ブラウザの中** | qubit.cpp を WebAssembly にしたもの（`public/qubit/`）を Web Worker で動かします。サーバー代はかかりません |
| 設定あり | qubit.cpp の `llama-server` | サーバーで生成し、結果をストリーミングで受け取ります。tok/s と上位 5 候補のデバッグ表示もあります |

ブラウザで動かす場合、初回だけモデル（約 80 MB）を
[Hugging Face](https://huggingface.co/tapiocaTakeshi/qubit_ai_100m) からダウンロードし、ブラウザにキャッシュします。
2 回目以降は通信なしで読み込みます。速度は 1 スレッドで約 20 tok/s です。
RunPod も `QUBIT_CPP_URL` も未設定のときは、Qubit Fox が既定のモデルになります。

Qubit Fox は事前学習のみのベースモデルなので、質問に答えるのではなく入力した文章の続きを書きます。
プロンプトの先頭には `<bof><s>` を付け、ユーザー入力に含まれる制御トークンは取り除きます。
エージェントモードと会話履歴には対応していません。

`public/qubit/qubit-wasm.{mjs,wasm}` は qubit.cpp の `examples/qubit-wasm/build.sh` でビルドしたものです。
更新するときは qubit.cpp 側でビルドし、`build-wasm/bin/` の 2 ファイルをコピーしてください。

### llama-server を使う場合

```bash
# qubit.cpp 側（neuroquantum は qubit.cpp にのみ実装されています）
git clone https://github.com/tapiocaTakeshi/qubit.cpp && cd qubit.cpp
cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j --target llama-server
./build/bin/llama-server -hf tapiocaTakeshi/qubit_ai_100m:Q8_0 --host 127.0.0.1 --port 8080 -c 1024

# Web 側
echo "QUBIT_CPP_URL=http://127.0.0.1:8080" >> .env.local
npm run dev
```

`llama-server` を公開ネットワークに置く場合は `--api-key` を付け、同じ値を `QUBIT_CPP_API_KEY` に設定してください。

## エージェントモード

Qubit側の `action: "agent"` 対応イメージを先にRunPodへデプロイし、Web側の
`QUBIT_AGENT_ENABLED=true` を設定してください。画面の「エージェント」をONにすると、
最大3回の処理選択・実行と最終回答生成を行います。直近6件の会話履歴も渡します。
通常チャットはこれまでどおり単発推論です。

計算と任意設定のWeb検索をモデルが選び、結果を見て次の処理を決めます。
文書検索はQubit APIの `parameters.documents` で利用できます（Webの添付UIは未実装）。
Web検索にはRunPod側の `BRAVE_SEARCH_API_KEY` が必要です。検索語はBraveに送信されます。
未設定の場合、Web検索は利用可能なツールに含まれません。

実行中は待機表示、完了後は実際の処理履歴・結果・取得資料・警告を表示します。
ステップごとのライブ配信ではありません。モデルのJSON選択に失敗した場合は
通常回答に切り替わり、その旨を表示します。回答の正しさを保証する機能ではありません。
旧バックエンドの応答は対応不足のエラーとして扱います。

エージェントはRunPod `/run` でジョブを作成し `/status` をポーリングします。
停止・タイムアウト・ポーリング失敗時は `/cancel` も要求します。取消通信に失敗した場合、
サーバーログのジョブIDを使ってRunPodで状態を確認してください。送信中の接続断でジョブIDを
取得できなかった場合は、自動取消できません。ホスティング側にも300秒の実行枠が必要です。
上限はリクエスト全体240秒、取消要求5秒です。公開運用時はホスト側の認証・レート制限も
設定してください。追加の推論と検索には利用料金が発生します。

検証: Node 22.18以降で `npm test` と `npm run typecheck`、`npm run build`。
テストはモックAPIを使用し、有料の推論を送信しません。

API キーはサーバー側の環境変数からのみ読み込み、ブラウザには一切送りません。

## セットアップ

```bash
npm install
cp .env.example .env.local
# .env.local を編集して RUNPOD_API_KEY / RUNPOD_ENDPOINT_ID を設定
npm run dev
```

http://localhost:3000 を開くとチャット画面が表示されます。

## 環境変数

| 変数名 | 説明 |
| --- | --- |
| `RUNPOD_API_KEY` | RunPod の API キー（`rpa_...`） |
| `RUNPOD_ENDPOINT_ID` | Serverless エンドポイント ID（例: `aic6yigpthbck5`） |
| `QUBIT_CPP_URL` | qubit.cpp `llama-server` の URL（例: `http://127.0.0.1:8080`）。Qubit Fox 用 |
| `QUBIT_CPP_API_KEY` | 任意。`llama-server --api-key` と同じ値 |

## デプロイ (Vercel)

1. このリポジトリを Vercel にインポート
2. Environment Variables に `RUNPOD_API_KEY` と `RUNPOD_ENDPOINT_ID` を設定
3. Deploy

## RunPod エンドポイント仕様

リクエスト:

```json
{ "input": { "prompt": "ChatGPTについて教えて" } }
```

レスポンス (`runsync`):

```json
{
  "status": "COMPLETED",
  "executionTime": 685,
  "output": {
    "generated_text": "...",
    "debug": { "generated_token_count": 77, "input_len": 16, "debug_tokens": [ ... ] }
  }
}
```
