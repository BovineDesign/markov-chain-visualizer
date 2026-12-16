// Runs in the page before the viewer loads, with a sandboxed bridge to the app.
// Exposes a tiny description of the environment and the Edit menu bridge. Later
// this is where save files, settings and Steam calls get a safe, narrow API
// (see "Desktop app plan" in DESKTOP_PLAN.md).
const { contextBridge, ipcRenderer } = require("electron");

const EDIT_COMMANDS = ["undo", "redo", "cut", "copy", "paste", "delete", "selectAll"];
const MENU_COMMANDS = [...EDIT_COMMANDS, "savePdf"];

contextBridge.exposeInMainWorld("desktop", {
  isDesktop: true,
  platform: process.platform,
  // Edit menu: the app tells the page which item was chosen...
  onEditCommand: (callback) => {
    ipcRenderer.on("edit-command", (_event, cmd) => {
      if (MENU_COMMANDS.includes(cmd)) callback(cmd);
    });
  },
  // ...and the page asks for the normal text action when a text box has focus.
  nativeEdit: (cmd) => {
    if (EDIT_COMMANDS.includes(cmd)) ipcRenderer.send("native-edit", cmd);
  },
  // File > Save as PDF: a save dialog (returns the chosen path, or null), then the PDF itself.
  choosePdfPath: (suggestedName, format) => ipcRenderer.invoke("pdf-path", String(suggestedName), format === "svg" ? "svg" : "pdf"),
  // File > Save as SVG: the page makes the drawing; the app writes it to the chosen path.
  writeSvg: ({ path, text }) => ipcRenderer.invoke("svg-write", { path: String(path), text: String(text) }),
  writePdf: ({ path, width, height }) => ipcRenderer.invoke("pdf-write", { path: String(path), width: Number(width), height: Number(height) }),
});
