# Qubit ai デスクトップアプリ（Electron）

ウェブ版（https://qubitai-pearl.vercel.app）を専用ウィンドウで開く macOS / Windows / Linux アプリです。
画面とAPIはウェブ版と共通なので、ウェブ版を更新すればアプリにもそのまま反映されます。RunPod の API キーはアプリに含まれません。

## 開発

```bash
cd desktop
npm install
npm start
```

接続先を変えるときは環境変数 `QUBIT_AI_URL` を指定します（例: `QUBIT_AI_URL=http://localhost:3000 npm start`）。
既定の接続先は `package.json` の `qubitUrl` です。https、またはローカルの http だけを受け付けます。

## 配布用ビルド

```bash
npm run dist:mac     # .dmg / .zip（macOS 上で実行）
npm run dist:win     # インストーラー .exe
npm run dist:linux   # .AppImage / .deb
```

出力先は `dist/` です。macOS の公証や Windows のコード署名は未設定なので、配布前に証明書を設定してください。

## 機能

- ウィンドウの位置・サイズを保存し、次回も同じ状態で開く
- 二重起動を防ぎ、既存のウィンドウを前面に出す
- 外部リンクは既定のブラウザで開く。アプリ内ではウェブ版のページだけを表示
- 接続できないときは再接続ボタン付きの画面を表示
- 日本語メニュー（新しいチャット ⌘/Ctrl+N、拡大・縮小、フルスクリーンなど）
- ページに Node.js の機能は渡さず、カメラ・マイクなどの権限要求はすべて拒否

## チェック

```bash
npm run check
```
