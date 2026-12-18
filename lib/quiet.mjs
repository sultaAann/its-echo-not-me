// node:sqlite prints an ExperimentalWarning on some Node versions; it would land in Monitor output.
const listeners = process.listeners("warning");
process.removeAllListeners("warning");
process.on("warning", (w) => {
  if (w.name === "ExperimentalWarning" && /SQLite/i.test(w.message)) return;
  listeners.forEach((l) => l(w));
});
