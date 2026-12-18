#!/usr/bin/env node

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function fail(message) {
  console.error(`generate-latest-json: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = {};
  for (let index = 2; index < argv.length; index += 1) {
    const flag = argv[index];
    if (!flag.startsWith("--")) {
      fail(`unexpected argument: ${flag}`);
    }
    const value = argv[index + 1];
    if (value == null || value.startsWith("--")) {
      fail(`missing value for ${flag}`);
    }
    args[flag.slice(2)] = value;
    index += 1;
  }
  return args;
}

const args = parseArgs(process.argv);
const version = args.version;
const baseVersion = args["base-version"];
const build = args.build ?? version?.split("+")[1] ?? "0";
const tag = args.tag;
const repo = args.repo;
const dir = args.dir ?? "release-artifacts";

if (!version || !baseVersion || !tag || !repo) {
  fail("required arguments: --version --base-version --tag --repo [--build] [--dir]");
}

const assetNames = {
  macos: `MusicApp-${baseVersion}-macos-universal.app.tar.gz`,
  windowsNsis: `MusicApp-${baseVersion}-windows-x64-setup.exe`,
  windowsMsi: `MusicApp-${baseVersion}-windows-x64.msi`,
  linuxAppImage: `MusicApp-${baseVersion}-linux-x86_64.AppImage`,
  linuxDeb: `MusicApp-${baseVersion}-linux-x86_64.deb`,
};

function readSignature(assetName) {
  const signaturePath = join(dir, `${assetName}.sig`);
  if (!existsSync(signaturePath)) {
    fail(`missing signature file: ${signaturePath}`);
  }
  const signature = readFileSync(signaturePath, "utf8").trim();
  if (!signature) {
    fail(`empty signature file: ${signaturePath}`);
  }
  return signature;
}

function releaseAssetUrl(assetName) {
  return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName)}`;
}

const macos = {
  signature: readSignature(assetNames.macos),
  url: releaseAssetUrl(assetNames.macos),
};
const windowsNsis = {
  signature: readSignature(assetNames.windowsNsis),
  url: releaseAssetUrl(assetNames.windowsNsis),
};
const windowsMsi = {
  signature: readSignature(assetNames.windowsMsi),
  url: releaseAssetUrl(assetNames.windowsMsi),
};
const linuxAppImage = {
  signature: readSignature(assetNames.linuxAppImage),
  url: releaseAssetUrl(assetNames.linuxAppImage),
};
const linuxDeb = {
  signature: readSignature(assetNames.linuxDeb),
  url: releaseAssetUrl(assetNames.linuxDeb),
};

const platforms = {
  "darwin-aarch64": macos,
  "darwin-x86_64": macos,
  "windows-x86_64-nsis": windowsNsis,
  "windows-x86_64-msi": windowsMsi,
  "windows-x86_64": windowsNsis,
  "linux-x86_64-appimage": linuxAppImage,
  "linux-x86_64-deb": linuxDeb,
  "linux-x86_64": linuxAppImage,
};

const manifest = {
  version,
  notes: `MusicApp ${baseVersion} (build ${build}).`,
  pub_date: new Date().toISOString(),
  platforms,
};

const outputPath = join(dir, "latest.json");
writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${outputPath} for MusicApp ${version}.`);
