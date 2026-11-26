const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const pidFile = path.resolve(".tmp/e2e/frontend.pid");
const nextBin = path.resolve("node_modules/next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", "3001"], {
  env: process.env,
  stdio: "inherit",
});

if (child.pid) fs.writeFileSync(pidFile, String(child.pid), { encoding: "utf8", mode: 0o600 });

function forward(signal) {
  if (child.exitCode === null && child.signalCode === null) child.kill(signal);
}

process.on("SIGTERM", () => forward("SIGTERM"));
process.on("SIGINT", () => forward("SIGINT"));
child.on("error", (error) => { console.error("E2E frontend failed to start.", error); process.exitCode = 1; });
child.on("exit", (code) => {
  try { fs.rmSync(pidFile, { force: true }); } catch { /* best-effort temp metadata cleanup */ }
  process.exit(code ?? 1);
});
