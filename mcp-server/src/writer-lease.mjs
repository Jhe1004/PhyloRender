import { mkdir, open, readFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}

async function tryClearStaleLease(target) {
  let raw;
  try { raw = await readFile(target, "utf8"); }
  catch (error) {
    if (error?.code === "ENOENT") return { cleared: true, lease: null };
    return { cleared: false, lease: null };
  }
  let lease = null;
  try { lease = JSON.parse(raw); } catch { return { cleared: false, lease: null }; }
  if (!lease || lease.host !== os.hostname() || !Number.isInteger(lease.pid) || lease.pid <= 0 || lease.pid === process.pid || isPidAlive(lease.pid)) {
    return { cleared: false, lease };
  }
  // Confirm same nonce before removing a confirmed dead local lease.
  try {
    const confirm = JSON.parse(await readFile(target, "utf8"));
    if (confirm?.nonce !== lease.nonce) return { cleared: false, lease: confirm };
    await unlink(target);
    return { cleared: true, lease };
  } catch (error) {
    return { cleared: error?.code === "ENOENT", lease };
  }
}

export async function acquireWriterLease(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const target = path.join(directory, ".writer-lease.json"), nonce = randomUUID();
  let file;
  try { file = await open(target, "wx", 0o600); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    const check = await tryClearStaleLease(target);
    if (check.cleared) {
      try { file = await open(target, "wx", 0o600); }
      catch (retryError) {
        if (retryError.code !== "EEXIST") throw retryError;
      }
    }
    if (!file) {
      const ownerInfo = check.lease ? ` (pid=${check.lease.pid}, host=${check.lease.host}, started_at=${check.lease.started_at})` : "";
      throw Object.assign(new Error(`Output directory has an active or unreadable writer lease at ${target}${ownerInfo}. Use the shared service or a separate output directory.`),
        { code: "OUTPUT_DIRECTORY_LOCKED", retryable: false });
    }
  }
  try { await file.writeFile(JSON.stringify({ pid: process.pid, host: os.hostname(), nonce, started_at: new Date().toISOString() })); }
  finally { await file.close(); }
  let released = false;
  return async () => {
    if (released) return;
    const current = JSON.parse(await readFile(target, "utf8"));
    if (current.nonce !== nonce) throw new Error("Writer lease ownership changed; refusing to remove it.");
    await unlink(target); released = true;
  };
}
