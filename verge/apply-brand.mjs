import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cover, decodePng, encodePng, installerArt, largestPng } from "./brand-images.mjs";

const TEXT_EXT = new Set([".json", ".ts", ".tsx", ".js", ".jsx", ".vue", ".html"]);

export async function applyVergeBrand({ root, name, version, logo = "", ico = "", helpUrl = "", telegramUrl = "", githubUrl = "", officialUrl = "" }) {
  const product = String(name || "").trim();
  const semver = String(version || "").trim();
  if (!product || !semver) throw new Error("缺少名称或版本号");
  const confPath = path.join(root, "src-tauri", "tauri.conf.json");
  const config = JSON.parse(await readFile(confPath, "utf8"));
  config.productName = product;
  config.version = semver;
  config.build = config.build || {};
  config.build.beforeBuildCommand = "vite build";
  config.bundle = config.bundle || {};
  config.bundle.shortDescription = product;
  config.bundle.longDescription = product;
  config.bundle.publisher = product;
  config.bundle.copyright = "GNU General Public License v3.0";
  config.bundle.createUpdaterArtifacts = false;
  // Upstream Assets.car still carries the Clash icon. Drop it so macOS uses icon.icns.
  if (Array.isArray(config.bundle.icon)) {
    config.bundle.icon = config.bundle.icon.filter((item) => !String(item).endsWith("Assets.car"));
  }
  for (const updater of [config.plugins?.updater, config.bundle?.updater]) {
    if (!updater) continue;
    updater.active = false;
    updater.endpoints = [];
  }
  await writeFile(confPath, `${JSON.stringify(config, null, 2)}\n`);
  await rm(path.join(root, "src-tauri", "icons", "Assets.car"), { force: true }).catch(() => {});
  await renamePlatformProducts(root, product);

  const cargoPath = path.join(root, "src-tauri", "Cargo.toml");
  let cargo = await readFile(cargoPath, "utf8");
  cargo = cargo.replace(/^version = ".*"$/m, `version = "${semver}"`);
  cargo = cargo.replace(/^description = ".*"$/m, `description = "${product.replace(/["\\\r\n]/g, "")}"`);
  await writeFile(cargoPath, cargo);

  const packagePath = path.join(root, "package.json");
  const pkg = JSON.parse(await readFile(packagePath, "utf8"));
  pkg.version = semver;
  await writeFile(packagePath, `${JSON.stringify(pkg, null, 2)}\n`);

  await replaceDisplayName(path.join(root, "src"), product);
  await replaceRustDisplay(path.join(root, "src-tauri", "src"), product);
  await writeSidebarBrand(root, product, logo);
  await writeAppLinks(root, { helpUrl, telegramUrl, githubUrl, officialUrl });
  if (logo || ico) await writeIcons(root, { logo, ico });
}

const SIDEBAR_BRAND = `export const brandName = ""

const logos = import.meta.glob("./assets/image/brand-logo.png", {
  eager: true,
  import: "default",
  query: "?url",
})

export const brandLogo = String(logos["./assets/image/brand-logo.png"] || "")
`;

const APP_LINKS = `export const helpUrl = "https://clash-verge-rev.github.io/index.html"
export const telegramUrl = "https://t.me/+vankN3uzJFtlODBl"
export const githubUrl = "https://github.com/clash-verge-rev/clash-verge-rev"
export const officialUrl = ""
`;

async function writeAppLinks(root, links) {
  const entries = [
    ["helpUrl", links.helpUrl],
    ["telegramUrl", links.telegramUrl],
    ["githubUrl", links.githubUrl],
  ].filter(([, value]) => String(value || "").trim());
  // Empty officialUrl means "follow the subscription". Always write it when packing.
  if (Object.prototype.hasOwnProperty.call(links, "officialUrl")) {
    entries.push(["officialUrl", String(links.officialUrl || "").trim()]);
  }
  if (!entries.length) return;
  const file = path.join(root, "src", "links.ts");
  let text = APP_LINKS;
  try {
    text = await readFile(file, "utf8");
  } catch {
    text = APP_LINKS;
  }
  for (const [key, value] of entries) {
    const line = `export const ${key} = ${JSON.stringify(String(value).trim())}`;
    const pattern = new RegExp(`export const ${key} = .*`);
    text = pattern.test(text) ? text.replace(pattern, line) : `${text.trim()}\n${line}\n`;
  }
  if (!text.endsWith("\n")) text += "\n";
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

async function writeSidebarBrand(root, product, logo) {
  const brandPath = path.join(root, "src", "brand.ts");
  await mkdir(path.dirname(brandPath), { recursive: true });
  const text = SIDEBAR_BRAND.replace(
    'export const brandName = ""',
    `export const brandName = ${JSON.stringify(String(product || ""))}`,
  );
  await writeFile(brandPath, text);
  if (!logo) return;
  const destDir = path.join(root, "src", "assets", "image");
  await mkdir(destDir, { recursive: true });
  await copyFile(logo, path.join(destDir, "brand-logo.png"));
}

async function replaceDisplayName(directory, product) {
  let entries = [];
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "target") continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await replaceDisplayName(full, product);
      continue;
    }
    if (!TEXT_EXT.has(path.extname(entry.name))) continue;
    const text = await readFile(full, "utf8");
    let next = replaceBrandLabels(text, product);
    if (entry.name.endsWith(".json")) next = replaceClashInJsonValues(next, product);
    if (next !== text) await writeFile(full, next);
  }
}

async function replaceRustDisplay(directory, product) {
  let entries = [];
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await replaceRustDisplay(full, product);
      continue;
    }
    if (!entry.name.endsWith(".rs")) continue;
    const text = await readFile(full, "utf8");
    const next = text.replaceAll("Clash Verge", product);
    if (next !== text) await writeFile(full, next);
  }
}

const BRAND_LABELS = [
  ["Clash Verge Rev", ""],
  ["Clash Verge", ""],
  ["Verge 基础设置", " 基础设置"],
  ["Verge 高级设置", " 高级设置"],
  ["Verge 基礎設定", " 基礎設定"],
  ["Verge 進階設定", " 進階設定"],
  ["Verge Basic Setting", " Basic Setting"],
  ["Verge Advanced Setting", " Advanced Setting"],
  ["Verge 版本", " 版本"],
  ["Verge Version", " Version"],
  ["Verge Sürümü", " Sürümü"],
  ["Clash 信息卡", " 信息卡"],
  ["Clash 資訊卡", " 資訊卡"],
  ["Clash 信息", " 信息"],
  ["Clash 資訊", " 資訊"],
  ["Clash Info Cards", " Info Cards"],
  ["Clash Info", " Info"],
  ["Clash Bilgisi", " Bilgisi"],
  ["Clash 设置", " 设置"],
  ["Clash 設定", " 設定"],
  ["Clash Setting", " Setting"],
  ["Clash Ayarı", " Ayarı"],
  ["Clash 内核", " 内核"],
  ["Clash 內核", " 內核"],
  ["Clash Core", " Core"],
  ["Clash Çekirdeği", " Çekirdeği"],
];

export function replaceBrandLabels(text, product) {
  const name = String(product || "");
  let next = String(text || "");
  for (const [from, suffix] of BRAND_LABELS) next = next.replaceAll(from, `${name}${suffix}`);
  return next;
}

export function replaceClashInJsonValues(text, product) {
  const name = String(product || "");
  return String(text || "").replace(/(:\s*")((?:\\.|[^"\\])*)(")/g, (full, open, content, close) => {
    if (!content.includes("Clash") || /https?:\/\//i.test(content)) return full;
    return `${open}${content.replaceAll("Clash", name)}${close}`;
  });
}

async function writeIcons(root, { logo, ico }) {
  const directory = path.join(root, "src-tauri", "icons");
  await mkdir(directory, { recursive: true });
  let art = null;
  if (logo) {
    try {
      art = installerArt(decodePng(await readFile(logo)));
    } catch {
      art = null;
    }
  }
  if (!art && ico) {
    try {
      art = installerArt(largestPng(await readFile(ico)));
    } catch {
      art = null;
    }
  }
  if (art) {
    await writeFile(path.join(directory, "icon.ico"), art.ico);
    await writeFile(path.join(directory, "installer.ico"), art.ico);
    await writeFile(path.join(directory, "icon.icns"), art.icns);
    for (const name of TRAY_ICONS) await writeFile(path.join(directory, name), art.ico);
    await writeFile(path.join(directory, "32x32.png"), art.png[32]);
    await writeFile(path.join(directory, "128x128.png"), art.png[128]);
    await writeFile(path.join(directory, "128x128@2x.png"), art.png[256]);
    await writeFile(path.join(directory, "icon.png"), art.png[512]);
    await writeFile(path.join(directory, "nsis-header.bmp"), art.header);
    await writeFile(path.join(directory, "nsis-sidebar.bmp"), art.sidebar);
    if (logo) await writeSquareLogos(directory, decodePng(await readFile(logo)));
    await pointInstallerArt(root);
    return;
  }
  if (logo) {
    for (const name of ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png"]) {
      await copyFile(logo, path.join(directory, name));
    }
  }
  if (ico) {
    await copyFile(ico, path.join(directory, "icon.ico"));
    for (const name of TRAY_ICONS) await copyFile(ico, path.join(directory, name));
  }
}

const TRAY_ICONS = [
  "tray-icon.ico",
  "tray-icon-sys.ico",
  "tray-icon-tun.ico",
  "tray-icon-mono.ico",
  "tray-icon-sys-mono.ico",
  "tray-icon-sys-mono-new.ico",
  "tray-icon-tun-mono.ico",
  "tray-icon-tun-mono-new.ico",
];

async function writeSquareLogos(directory, image) {
  const sizes = {
    "Square30x30Logo.png": 30,
    "Square44x44Logo.png": 44,
    "Square71x71Logo.png": 71,
    "Square89x89Logo.png": 89,
    "Square107x107Logo.png": 107,
    "Square142x142Logo.png": 142,
    "Square150x150Logo.png": 150,
    "Square284x284Logo.png": 284,
    "Square310x310Logo.png": 310,
    "StoreLogo.png": 50,
  };
  for (const [name, size] of Object.entries(sizes)) {
    try {
      await readFile(path.join(directory, name));
    } catch {
      continue;
    }
    await writeFile(path.join(directory, name), encodePng(cover(image, size), size, size));
  }
}

async function renamePlatformProducts(root, product) {
  const directory = path.join(root, "src-tauri");
  const names = await readdir(directory).catch(() => []);
  for (const name of names) {
    if (!/^tauri\..+\.conf\.json$/.test(name)) continue;
    const file = path.join(directory, name);
    let config;
    try {
      config = JSON.parse(await readFile(file, "utf8"));
    } catch {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(config, "productName")) continue;
    config.productName = product;
    await writeFile(file, `${JSON.stringify(config, null, 2)}\n`);
  }
}

async function pointInstallerArt(root) {
  const directory = path.join(root, "src-tauri");
  for (const name of ["tauri.windows.conf.json", "webview2.x64.json", "webview2.arm64.json", "webview2.x86.json"]) {
    const file = path.join(directory, name);
    let config;
    try {
      config = JSON.parse(await readFile(file, "utf8"));
    } catch {
      continue;
    }
    const nsis = config.bundle?.windows?.nsis;
    if (!nsis) continue;
    nsis.installerIcon = "icons/installer.ico";
    nsis.uninstallerIcon = "icons/installer.ico";
    nsis.headerImage = "icons/nsis-header.bmp";
    nsis.sidebarImage = "icons/nsis-sidebar.bmp";
    await writeFile(file, `${JSON.stringify(config, null, 2)}\n`);
  }
}

async function main() {
  const args = new Map();
  const list = process.argv.slice(2);
  for (let index = 0; index < list.length; index += 2) args.set(list[index], list[index + 1] || "");
  await applyVergeBrand({
    root: args.get("--root") || "",
    name: args.get("--name") || "",
    version: args.get("--version") || "",
    logo: args.get("--logo") || "",
    ico: args.get("--ico") || "",
    helpUrl: args.get("--help-url") || "",
    telegramUrl: args.get("--telegram-url") || "",
    githubUrl: args.get("--github-url") || "",
    officialUrl: args.get("--official-url") || "",
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
