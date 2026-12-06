"use strict";

const { app, BrowserWindow, Menu, nativeTheme, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { resolveAppUrl, isAppUrl, isSafeExternalUrl } = require("./navigation");

const APP_URL = resolveAppUrl(process.env.QUBIT_AI_URL, require("../package.json").qubitUrl);
const APP_ORIGIN = new URL(APP_URL).origin;
const OFFLINE_PAGE = path.join(__dirname, "offline.html");

const isOfflinePage = (url) => {
  try {
    return path.normalize(fileURLToPath(url)) === OFFLINE_PAGE;
  } catch {
    return false;
  }
};

/** @type {BrowserWindow | null} */
let mainWindow = null;

// ---- ウィンドウ位置・サイズの保存 ----
const stateFile = () => path.join(app.getPath("userData"), "window-state.json");

function loadWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    if ([s.width, s.height].every(Number.isFinite)) return s;
  } catch {
    // 初回起動など
  }
  return { width: 1100, height: 780 };
}

function saveWindowState(win) {
  try {
    const { x, y, width, height } = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ x, y, width, height, maximized: win.isMaximized() }));
  } catch {
    // 保存できなくても動作には影響しない
  }
}

// ---- メインウィンドウ ----
function createWindow() {
  const state = loadWindowState();
  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 380,
    minHeight: 520,
    title: "Qubit ai",
    icon: path.join(__dirname, "icon.png"),
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0e0e0e" : "#fafafa",
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (state.maximized) win.maximize();

  win.once("ready-to-show", () => win.show());
  win.on("close", () => saveWindowState(win));
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  const wc = win.webContents;

  // 別オリジンへの遷移・新規ウィンドウは既定のブラウザで開く
  wc.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (event, url) => {
    if (isAppUrl(url, APP_ORIGIN) || isOfflinePage(url)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
  });

  // 接続できないときはオフライン画面を出す
  wc.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* ABORTED */) return;
    void win.loadFile(OFFLINE_PAGE, { query: { url: APP_URL, error: description || String(code) } });
    if (!win.isVisible()) win.show();
  });

  void win.loadURL(APP_URL);
  return win;
}

// ---- メニュー ----
function buildMenu() {
  const isMac = process.platform === "darwin";
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: "about", label: "Qubit ai について" },
            { type: "separator" },
            { role: "hide", label: "Qubit ai を隠す" },
            { role: "hideOthers", label: "ほかを隠す" },
            { role: "unhide", label: "すべてを表示" },
            { type: "separator" },
            { role: "quit", label: "Qubit ai を終了" },
          ],
        }]
      : []),
    {
      label: "ファイル",
      submenu: [
        {
          label: "新しいチャット",
          accelerator: "CmdOrCtrl+N",
          click: () => {
            if (!mainWindow) mainWindow = createWindow();
            else void mainWindow.loadURL(APP_URL);
          },
        },
        { type: "separator" },
        isMac ? { role: "close", label: "ウィンドウを閉じる" } : { role: "quit", label: "終了" },
      ],
    },
    {
      label: "編集",
      submenu: [
        { role: "undo", label: "取り消す" },
        { role: "redo", label: "やり直す" },
        { type: "separator" },
        { role: "cut", label: "切り取り" },
        { role: "copy", label: "コピー" },
        { role: "paste", label: "貼り付け" },
        { role: "selectAll", label: "すべてを選択" },
      ],
    },
    {
      label: "表示",
      submenu: [
        { role: "reload", label: "再読み込み" },
        { type: "separator" },
        { role: "resetZoom", label: "実際のサイズ" },
        { role: "zoomIn", label: "拡大" },
        { role: "zoomOut", label: "縮小" },
        { type: "separator" },
        { role: "togglefullscreen", label: "フルスクリーン" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools", label: "開発者ツール" }]),
      ],
    },
    {
      label: "ウィンドウ",
      submenu: [
        { role: "minimize", label: "最小化" },
        { role: "zoom", label: "拡大/縮小" },
        ...(isMac ? [{ type: "separator" }, { role: "front", label: "すべてを手前に移動" }] : []),
      ],
    },
    {
      label: "ヘルプ",
      submenu: [{ label: "ウェブ版を開く", click: () => void shell.openExternal(APP_URL) }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(/** @type {any} */ (template)));
}

// ---- 起動 ----
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    // カメラ・マイク・通知などの権限はすべて拒否
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    buildMenu();
    mainWindow = createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
