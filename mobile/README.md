# Qubit ai モバイルアプリ（React Native / Expo）

ウェブ版と同じ5モデル（Fox / Wolf / Cheetah / Tiger / Lion）を選んでチャットできる iOS / Android アプリです。
推論はウェブ版（Next.js）の `/api/generate` を経由するので、RunPod の API キーはアプリに含まれません。

## セットアップ

```bash
cd mobile
npm install
cp .env.example .env   # EXPO_PUBLIC_API_URL にウェブ版のURLを設定
npx expo start          # Expo Go の QR コードを読み取って起動
```

- `npx expo start --ios` / `--android` でシミュレーター・エミュレーターでも起動できます。
- ストア向けビルドは EAS を使います: `npx eas-cli@latest build -p ios|android`

## 構成

- `App.tsx` — チャット画面（モデル選択・おすすめ質問・会話・停止・新規）
- `src/ModelPicker.tsx` — ヘッダーのモデルボタンと選択シート、モデルアイコン
- `src/models.ts` — モデル一覧（ID はウェブ版 `lib/models.ts` と揃えること）
- `src/api.ts` — ウェブ版 API の呼び出し
- `src/theme.ts` — ライト / ダークの配色（端末の設定に追従）

選択したモデルは端末に保存され、次回起動時も引き継がれます。Agent mode とデバッグ表示は現在ウェブ版のみです。

## チェック

```bash
npm run typecheck
npx expo-doctor
```
