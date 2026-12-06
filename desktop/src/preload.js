"use strict";

// ウェブ版に Node.js の機能は渡さない。デスクトップ版であることだけを知らせる。
const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("qubitDesktop", { platform: process.platform });
