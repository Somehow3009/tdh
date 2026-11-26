import fs from "node:fs";
import path from "node:path";

function readPid(filePath: string): number | null {
  try {
    const pid = Number(fs.readFileSync(filePath, "utf8").trim());
    return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
  } catch { return null; }
}

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

async function stopOwnedProcess(pid: number | null) {
  if (pid === null || !isAlive(pid)) return;
  try { process.kill(pid, "SIGTERM"); } catch { return; }
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (!isAlive(pid)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  try { process.kill(pid, "SIGKILL"); } catch { /* the OS may already have stopped it */ }
}

export default async function globalTeardown() {
  const tempRoot = path.resolve(".tmp/e2e");
  const manifestPath = path.join(tempRoot, "active-run.json");
  let runDirectory: string | null = null;
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { directory?: unknown };
      if (typeof manifest.directory === "string") runDirectory = path.resolve(manifest.directory);
    } catch { /* cleanup below remains scoped to known PID files and the password */ }
  }

  await stopOwnedProcess(readPid(path.join(tempRoot, "frontend.pid")));
  await stopOwnedProcess(readPid(path.join(tempRoot, "api.pid")));

  if (runDirectory) {
    const relative = path.relative(tempRoot, runDirectory);
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error("Refusing to clean a test database outside the E2E temp root.");
    }
    let cleaned = false;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        fs.rmSync(runDirectory, { recursive: true, force: true });
        cleaned = true;
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EBUSY" && code !== "EPERM") throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    if (!cleaned) console.warn("E2E temporary database is still locked; API exit cleanup will remove the isolated copy.");
  }

  for (const file of [manifestPath, path.join(tempRoot, "frontend.pid"), path.join(tempRoot, "api.pid"), path.join(tempRoot, "active-password.txt")]) {
    try { fs.rmSync(file, { force: true }); } catch { /* ignored test metadata */ }
  }
}
