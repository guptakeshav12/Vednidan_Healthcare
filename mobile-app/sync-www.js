// Copies ../frontend into ./www for Capacitor Android / iOS builds.
// Optionally pass BACKEND_URL env var to override DEFAULT_CLOUD_ORIGIN inside the built APK.

const fs = require('fs');
const path = require('path');

const SRC_DIR = path.resolve(__dirname, '../frontend');
const DEST_DIR = path.resolve(__dirname, 'www');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) {
    throw new Error(`Source directory not found: ${src}`);
  }
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

if (fs.existsSync(DEST_DIR)) {
  fs.rmSync(DEST_DIR, { recursive: true, force: true });
}

copyRecursive(SRC_DIR, DEST_DIR);

// Remove browser-only Service Worker inside native APK bundle so Capacitor loads assets directly
const swCopy = path.join(DEST_DIR, 'sw.js');
if (fs.existsSync(swCopy)) {
  fs.unlinkSync(swCopy);
}

// Inject custom backend URL if specified via CLI/CI env var
const customBackendUrl = (process.env.BACKEND_URL || '').trim().replace(/\/+$/, '');
if (customBackendUrl) {
  const cfgPath = path.join(DEST_DIR, 'js', 'app-config.js');
  if (fs.existsSync(cfgPath)) {
    let content = fs.readFileSync(cfgPath, 'utf-8');
    content = content.replace(
      /const DEFAULT_CLOUD_ORIGIN = '[^']+';/,
      `const DEFAULT_CLOUD_ORIGIN = '${customBackendUrl.replace(/'/g, '')}';`
    );
    fs.writeFileSync(cfgPath, content, 'utf-8');
    console.log(`[sync-www] Injected BACKEND_URL: ${customBackendUrl}`);
  }
}

console.log('[sync-www] Synced ../frontend -> ./www successfully.');
