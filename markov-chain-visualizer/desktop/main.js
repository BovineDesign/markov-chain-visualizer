// Desktop shell: opens the game (for now, the Markov chain viewer in viz/)
// in its own native window. Kept separate from the viewer code on purpose:
// nothing in viz/ knows it is running inside a desktop app.

const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// Folders inside the app that the window may load. Everything else is refused.
const ROOT = path.join(__dirname, "..");
const SERVED_DIRS = ["viz"].map((d) => path.join(ROOT, d) + path.sep);
const START_URL = "app://game/viz/index.html";

// The page is served from app://game/ rather than file://, so it has a stable,
// secure origin of its own (localStorage keeps working and stays private to
// the game) and cannot read arbitrary files on the player's disk.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const CSP = [
  "default-src 'self'",
  // The viewer currently has one inline <script> and <style> block.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
].join("; ");

function serveAppProtocol() {
  protocol.handle("app", async (request) => {
    const { pathname } = new URL(request.url);
    const filePath = path.normalize(path.join(ROOT, decodeURIComponent(pathname)));
    if (!SERVED_DIRS.some((dir) => filePath.startsWith(dir))) {
      return new Response("Not found", { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(filePath).toString());
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", CSP);
    return new Response(response.body, { status: response.status, headers });
  });
}

// ---- the window menu ----
// Edit menu items don't use Electron's built-in roles: those only work inside text
// boxes. Instead each one asks the page to do it ("edit-command"), and the page applies
// it to what's selected on the canvas, or, when a text box has focus, sends it back here
// ("native-edit") to do the normal text action. The shortcuts are shown in the menu but
// not grabbed by it (registerAccelerator: false): the page handles the keys itself, so
// text boxes keep their usual Ctrl+C, Ctrl+Z and so on.
const EDIT_COMMANDS = ["undo", "redo", "cut", "copy", "paste", "delete", "selectAll"];
const isMac = process.platform === "darwin";

function editItem(id, label, accelerator) {
  return {
    id,
    label,
    accelerator,
    registerAccelerator: false,
    click: (_item, win) => {
      const target = win || BrowserWindow.getFocusedWindow();
      if (target) target.webContents.send("edit-command", id);
    },
  };
}

function buildMenu() {
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "&File",
      submenu: [
        // The page asks landscape or portrait, then calls back for the save dialog (below).
        editItem("savePdf", "Save &As…", "CmdOrCtrl+P"), // PDF or SVG, any page size
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit", label: "E&xit" },
      ],
    },
    {
      label: "&Edit",
      submenu: [
        editItem("undo", "&Undo", "CmdOrCtrl+Z"),
        editItem("redo", "&Redo", isMac ? "Shift+Cmd+Z" : "Ctrl+Y"),
        { type: "separator" },
        editItem("cut", "Cu&t", "CmdOrCtrl+X"),
        editItem("copy", "&Copy", "CmdOrCtrl+C"),
        editItem("paste", "&Paste", "CmdOrCtrl+V"),
        editItem("delete", "&Delete", "Delete"),
        { type: "separator" },
        editItem("selectAll", "Select &All", "CmdOrCtrl+A"),
      ],
    },
    {
      label: "&View",
      submenu: [
        ...(app.isPackaged ? [] : [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }]),
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ];
  return Menu.buildFromTemplate(template);
}

// ---- Save as PDF ----
// 1. The page asks where to save ("pdf-path"): a normal save dialog. Only a path the player
//    picked here can be written, so the page can't write anywhere else on the disk.
// 2. The page lays itself out for printing, then asks for the PDF ("pdf-write"): Chromium's
//    own PDF output (vector, same fonts as on screen), at the page size the player chose, with
//    no extra margins (the page puts its own margin around the drawing).
const pdfPaths = new Map(); // webContents id -> the path the player just picked

ipcMain.handle("pdf-path", async (event, suggested, format) => {
  const ext = format === "svg" ? "svg" : "pdf";
  const win = BrowserWindow.fromWebContents(event.sender);
  const name = String(suggested || `Markov chains.${ext}`).replace(/[\\/:*?"<>|]+/g, "-");
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: ext === "svg" ? "Save as SVG" : "Save as PDF",
    defaultPath: path.join(app.getPath("documents"), name),
    filters: [ext === "svg" ? { name: "SVG drawing", extensions: ["svg"] } : { name: "PDF", extensions: ["pdf"] }],
  });
  if (canceled || !filePath) return null;
  const chosen = new RegExp(`\\.${ext}$`, "i").test(filePath) ? filePath : `${filePath}.${ext}`;
  pdfPaths.set(event.sender.id, chosen);
  return chosen;
});

ipcMain.handle("pdf-write", async (event, opts) => {
  const chosen = pdfPaths.get(event.sender.id);
  if (!opts || opts.path !== chosen || !/\.pdf$/i.test(chosen)) throw new Error("Pick where to save first.");
  pdfPaths.delete(event.sender.id);
  // Page size in inches, already turned for landscape by the page (Letter, A3-A5, 16:9).
  const width = Number(opts.width);
  const height = Number(opts.height);
  if (!(width >= 1 && width <= 50 && height >= 1 && height <= 50)) throw new Error("Unexpected page size.");
  const data = await event.sender.printToPDF({
    pageSize: { width, height },
    printBackground: false,
    margins: { marginType: "none" },
    preferCSSPageSize: true, // the page's @page rule says the same size
  });
  await fs.writeFile(chosen, data);
  return chosen;
});

// Save as SVG: the page builds the file's text itself; this only writes it to the path the
// player picked (same rule as the PDF).
ipcMain.handle("svg-write", async (event, opts) => {
  const chosen = pdfPaths.get(event.sender.id);
  if (!opts || opts.path !== chosen || !/\.svg$/i.test(chosen)) throw new Error("Pick where to save first.");
  const text = String(opts.text || "");
  if (!text.includes("<svg") || text.length > 50 * 1024 * 1024) throw new Error("That isn't an SVG drawing.");
  pdfPaths.delete(event.sender.id);
  await fs.writeFile(chosen, text, "utf8");
  return chosen;
});

// The page asks for the normal text action while a text box has focus.
ipcMain.on("native-edit", (event, cmd) => {
  if (EDIT_COMMANDS.includes(cmd)) event.sender[cmd]();
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    title: "Ecology Chain",
    backgroundColor: "#f4f2ec", // matches the viewer, so there is no white flash
    show: false,
    autoHideMenuBar: app.isPackaged,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  // Open filling the screen (a maximized window, not fullscreen: the title bar
  // and taskbar stay visible). 1280x800 is the size it restores to.
  win.once("ready-to-show", () => {
    win.maximize();
    win.show();
  });

  // Links that leave the app open in the player's browser instead.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("app://game/")) event.preventDefault();
  });

  win.loadURL(START_URL);
  return win;
}

// One copy of the game at a time: a second launch focuses the open window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(buildMenu()); // hidden until Alt is pressed in packaged builds (autoHideMenuBar)
    serveAppProtocol();
    createWindow();
    // macOS: reopen a window when the dock icon is clicked.
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
