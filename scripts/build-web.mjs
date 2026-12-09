#!/usr/bin/env node
// ViriDrop: build the hosted web app (served at https://ui.viridrop.com/) without
// the Cordova/Grunt toolchain. Produces the same layout as `grunt stageFirmware`:
//   build/firmware/js/home.js            stable entry the controller loads
//   build/firmware/assets/<hash>/...     every asset of this build, content-hashed
//   build/firmware/... (legacy copies)   for older loaders
// Usage (from the ViriDrop-App folder):  node scripts/build-web.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();
const www = path.join(root, "www");
const out = path.join(root, "build", "firmware");

function walk(dir) {
	const result = [];
	if (!fs.existsSync(dir)) return result;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) result.push(...walk(full));
		else if (entry.isFile()) result.push(full);
	}
	return result;
}
const rel = (base, file) => path.relative(base, file).split(path.sep).join("/");

// Same file set as Gruntfile.js stageFirmware.
const wanted = [
	f => f.startsWith("css/"),
	f => f.startsWith("js/") && f.endsWith(".js"),
	f => /^vendor-js\/[^/]+\.js$/.test(f),
	f => f.startsWith("img/"),
	f => /^locale\/[^/]+\.js$/.test(f),
	f => /^[^/]+\.html$/.test(f),
	f => f === "manifest.json" || f === "sw.js",
];
const files = walk(www).map(f => rel(www, f)).filter(f => wanted.some(test => test(f))).sort();
const resources = walk(path.join(root, "res", "ios-web")).map(f => rel(root, f)).sort();
const modules = fs.readdirSync(path.join(www, "js", "modules")).filter(f => f.endsWith(".js")).sort();

fs.rmSync(out, { recursive: true, force: true });
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
files.forEach(f => copy(path.join(www, f), path.join(out, f)));
resources.forEach(f => copy(path.join(root, f), path.join(out, f)));
fs.writeFileSync(path.join(out, "modules.json"), JSON.stringify(modules, null, 2));

// Stamp the app version (OpenSprinkler's CI did this; here: date + git commit).
let commit = "";
try {
	commit = (await import("node:child_process")).execSync("git rev-parse --short HEAD", { cwd: root }).toString().trim();
} catch { /* not a git checkout */ }
const today = new Date().toISOString().slice(0, 10).replace(/-/g, ".");
const version = process.env.VIRIDROP_APP_VERSION || (commit ? `${today}-${commit}` : today);
const mainFile = path.join(out, "js", "main.js");
const mainText = fs.readFileSync(mainFile, "utf8");
if (mainText.includes("appVersion: '0.0.0'")) {
	fs.writeFileSync(mainFile, mainText.replace("appVersion: '0.0.0'", `appVersion: '${version}'`));
}

// The service worker serves the app from a cache named after the version, so each build gets a
// fresh cache and phones pick up the new app (the old cache is deleted when the new one activates).
const swFile = path.join(out, "sw.js");
let swText = fs.readFileSync(swFile, "utf8");
if (!swText.includes('"ViriDrop-v0.0.0"')) {
	console.error("www/sw.js is missing its cache-name marker (\"ViriDrop-v0.0.0\").");
	process.exit(1);
}
swText = swText.replace('"ViriDrop-v0.0.0"', JSON.stringify("ViriDrop-v" + version));
const unlisted = modules.filter(m => !swText.includes(`"/js/modules/${m}"`));
if (unlisted.length) {
	console.error("Add these modules to www/sw.js (cacheFiles): " + unlisted.join(", "));
	process.exit(1);
}
fs.writeFileSync(swFile, swText);

const assets = files.concat(resources, "modules.json").sort();
const hash = crypto.createHash("sha256");
for (const f of assets) {
	hash.update(f + "\0");
	hash.update(fs.readFileSync(path.join(out, f)));
	hash.update("\0");
}
const assetPath = "assets/" + hash.digest("hex").slice(0, 20) + "/";
assets.forEach(f => copy(path.join(out, f), path.join(out, assetPath, f)));

const loaderFile = path.join(out, "js", "home.js");
const marker = 'var assetPath = "";';
const loader = fs.readFileSync(loaderFile, "utf8");
if (!loader.includes(marker)) {
	console.error("The loader (www/js/home.js) is missing its asset path marker.");
	process.exit(1);
}
fs.writeFileSync(loaderFile, loader.replace(marker, `var assetPath = "${assetPath}";`));

const bytes = walk(out).reduce((sum, f) => sum + fs.statSync(f).size, 0);
console.log(`ViriDrop app ${version}: built ${assets.length} assets into build/firmware (${(bytes / 1048576).toFixed(1)} MB), asset path ${assetPath}`);
