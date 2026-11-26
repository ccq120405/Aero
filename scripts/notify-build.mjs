import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function signBody(secret, body) {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export function encodeInstaller({ taskId, platform, filename, sha256, data }) {
  const meta = Buffer.from(JSON.stringify({
    task_id: taskId,
    platform,
    filename,
    sha256,
    size: data.length,
  }));
  if (meta.length > 4096) throw new Error("安装包说明过长");
  const head = Buffer.alloc(8);
  head.write("ABCI", 0, "ascii");
  head.writeUInt32BE(meta.length, 4);
  return { body: Buffer.concat([head, meta, data]), contentType: "application/vnd.abc.installer" };
}

export function decodeInstaller(raw) {
  if (!Buffer.isBuffer(raw) || raw.length < 8 || raw.subarray(0, 4).toString("ascii") !== "ABCI") return null;
  const metaLength = raw.readUInt32BE(4);
  if (metaLength < 2 || metaLength > 4096 || raw.length < 8 + metaLength) {
    throw Object.assign(new Error("安装包格式不正确"), { status: 400 });
  }
  let meta;
  try {
    meta = JSON.parse(raw.subarray(8, 8 + metaLength).toString("utf8"));
  } catch {
    throw Object.assign(new Error("安装包格式不正确"), { status: 400 });
  }
  const data = raw.subarray(8 + metaLength);
  const digest = createHash("sha256").update(data).digest("hex");
  if (data.length !== Number(meta.size) || digest !== String(meta.sha256 || "").toLowerCase()) {
    throw Object.assign(new Error("安装包校验失败"), { status: 400 });
  }
  return {
    taskId: String(meta.task_id || ""),
    platform: String(meta.platform || ""),
    filename: String(meta.filename || ""),
    data,
    digest,
  };
}

export function encodeMultipart(fields, file) {
  const boundary = `----abcpack${randomBytes(12).toString("hex")}`;
  const chunks = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  ));
  chunks.push(file.data);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

// Cloudflare rejects one body near 100MB. Mac DMGs are about 165MB, so each request stays at 24MB.
const CHUNK_BYTES = 24 * 1024 * 1024;
const SINGLE_LIMIT = 24 * 1024 * 1024;

export async function uploadInstaller({ url, secret, taskId, platform, filename, data, fetchImpl }) {
  const sha256 = createHash("sha256").update(data).digest("hex");
  if (data.length <= SINGLE_LIMIT) {
    const payload = encodeInstaller({ taskId, platform, filename, sha256, data });
    await postSigned({ url, secret, body: payload.body, contentType: payload.contentType, fetchImpl });
    return;
  }
  const chunkCount = Math.ceil(data.length / CHUNK_BYTES);
  for (let index = 0; index < chunkCount; index += 1) {
    const slice = data.subarray(index * CHUNK_BYTES, Math.min(data.length, (index + 1) * CHUNK_BYTES));
    const payload = encodeMultipart({
      task_id: taskId,
      platform,
      sha256,
      filename,
      chunk_index: String(index),
      chunk_count: String(chunkCount),
    }, { name: filename, data: slice });
    await postSigned({ url, secret, body: payload.body, contentType: payload.contentType, fetchImpl });
  }
}

function networkFailure(error) {
  const cause = error?.cause;
  const text = `${error?.message || ""} ${cause?.code || ""} ${cause?.message || ""}`;
  return /fetch failed|network|socket|timed out|timeout|econn|etimededout|eai_again|und_err/i.test(text);
}

export async function postSigned({ url, secret, body, contentType, fetchImpl = globalThis.fetch }) {
  let last = new Error("回调失败");
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": contentType,
          "X-Pack-Signature": signBody(secret, body),
          "User-Agent": "abc-pack-workflow",
        },
        body,
      });
      if (response.ok) return;
      const text = await response.text();
      last = new Error(text.slice(0, 240) || `回调失败 ${response.status}`);
      if (response.status < 500 && response.status !== 408 && response.status !== 429) throw last;
    } catch (error) {
      if (!networkFailure(error)) throw error;
      const cause = error?.cause;
      last = new Error(cause?.code || cause?.message || error.message || "回调失败");
    }
    if (attempt === 5) throw last;
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
  throw last;
}

async function main() {
  const command = process.argv[2];
  const callback = process.env.CALLBACK_URL || "";
  const secret = process.env.PACK_WEBHOOK_SECRET || "";
  const taskId = process.env.TASK_ID || "";
  if (!callback || !secret || !taskId) throw new Error("缺少回调地址、密钥或任务编号");
  if (command === "upload") {
    const filePath = process.env.FILE || "";
    const platform = process.env.PLATFORM || "";
    const data = await readFile(filePath);
    const filename = path.basename(filePath);
    await uploadInstaller({ url: callback, secret, taskId, platform, filename, data });
    console.log(`已回传 ${filename}`);
    return;
  }
  if (!["started", "success", "failure", "cancelled"].includes(command)) throw new Error("通知状态不正确");
  const body = Buffer.from(JSON.stringify({
    task_id: taskId,
    status: command,
    run_id: process.env.GITHUB_RUN_ID || "",
    run_url: process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : "",
    pipeline: process.env.PIPELINE || "",
  }));
  await postSigned({ url: callback, secret, body, contentType: "application/json" });
  console.log(`已通知 ${command}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
