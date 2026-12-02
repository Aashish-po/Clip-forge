// Run after npm run build. Uses an installed Chromium browser and isolated API fixtures.
// This tests page loading/navigation, not backend actions or real user data.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const uiRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(uiRoot, "dist");
const pageCases = [
  ["Dashboard", "/app", "Dashboard"],
  ["Inbox", "/app/inbox", "Inbox"],
  ["Library", "/app/library", "Library"],
  ["LiveConsole", "/app/live", "Live Console"],
  ["Discover", "/app/discover", "Live now"],
  ["Campaigns", "/app/campaigns", "Campaigns"],
  ["Studio", "/app/studio", "Editor & Styles"],
  ["Autopilot", "/app/autopilot", "Autopilot"],
  ["Settings", "/app/settings", "Settings"],
  ["admin", "/admin", "Admin Panel"],
  ["Login", "/login"],
  ["Signup", "/signup"],
  ["Reset", "/reset"],
  ["Reset", "/reset?token=test-token"],
  ["Legal", "/privacy", "Privacy Policy"],
  ["Legal", "/terms", "Terms of Service"],
  ["Legal", "/acceptable-use", "Acceptable Use Policy"],
  ["NotFound", "/app/unknown", "404"],
  ["NotFound", "/unknown", "404"],
];
const redirectCases = [
  ["Landing", "/", "/app"],
  ["Logout", "/logout", "/login"],
  [null, "/app/dashboard?ref=smoke#recent", "/app?ref=smoke#recent"],
  [null, "/app/scheduler?ref=smoke", "/app/autopilot?ref=smoke"],
  [null, "/app/settings/apps?connected=youtube", "/app/settings?connected=youtube#apps-title"],
  ["Styles", "/app/styles", "/app/studio?tab=styles"],
  [null, "/app/styles?job=smoke-job&ref=old#preview", "/app/studio?job=smoke-job&ref=old&tab=styles#preview"],
];
// The local-state Scheduler prototype is deliberately not a production page.
// Remove this exception when retiring it, or replace it with a real route case.
const unroutedPages = ["Scheduler"];
const routedPages = [...new Set([...pageCases, ...redirectCases].map(([module]) => module).filter(Boolean))];
const sourcePages = (await readdir(join(uiRoot, "src", "pages")))
  .filter((name) => name.endsWith(".tsx")).map((name) => name.slice(0, -4)).sort();
assert.deepEqual(sourcePages, [...routedPages, ...unroutedPages].sort(),
  "Every page module must have browser route coverage or an explicit reason to remain unrouted.");
console.log(`PASS page inventory: ${routedPages.length} routed modules; ${unroutedPages.join(", ")} prototype explicitly excluded`);
const browserPath = process.env.CHROMIUM_PATH || [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find(existsSync);
assert(browserPath, "Set CHROMIUM_PATH to an installed Chromium browser executable.");
assert(existsSync(join(dist, "index.html")), "Run npm run build first.");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const requests = [];
let failChunk = "";
let delayChunk = "";
let scheduleUnavailable = false;
let templatesUnavailable = false;
let templateSequence = 0;
const mutations = [];
const sampleLook = {
  cap: { show: true, anim: "pop", font: "Poppins ExtraBold", color: "FFFFFF", hi: "00F0FF", key: "FFFFFF", outline: 7, shadow: 0, size: 132, per: 3, upper: true, pop: 112, y: 72, bg: false, bgc: "000000" },
  hook: { show: true, y: 16, font: "Poppins ExtraBold", color: "14100E", bg: true, bgc: "FFFFFF", outline: 0, size: 96, upper: false },
  cam: null, cam_style: { r: 12, bw: 0, bc: "FFFFFF" }, cam_src: null, game_src: null, layout: "blur",
};
const ai = { ready: false, has_key: false, provider: "custom", model: "", models: [], base_url: "", key_hint: "", providers: [{ id: "custom", label: "Custom", models: "" }] };
const fixtures = {
  "/api/status": { features: { discover: true, campaigns: true }, ai, speech: { en: { state: "ready" } }, styles: {}, layouts: {} },
  "/api/jobs": [], "/api/inbox": { clips: [] }, "/api/sync": { v: "1" },
  "/api/schedule": [], "/api/creators": [], "/api/ai": ai,
  "/api/apps": Object.fromEntries(["youtube", "instagram", "tiktok"].map((platform) => [platform, { ready: false, id_label: "Client ID", secret_label: "Client secret", id_hint: "", redirect: "/oauth/callback", https: false, from_dashboard: false }])),
  "/api/campaigns": { campaigns: [], source: "own", own: 0, public: false },
  "/api/discover/live": { streams: [], langs: { en: "English" }, notes: [] },
  "/api/discover/famous": { streamers: [], groups: {}, max_live: 0 },
  "/api/templates": { templates: [], default: "", fonts: {}, em: {}, hk: {}, anims: [], layouts: {}, hq: false },
  "/api/admin/overview": { users: [], stats: {} },
  "/api/storage": { path: "Smoke test fixture", free_gb: 100, used_gb: 0, can_open: false },
  "/api/speech": { models: [] },
  "/api/public": { accounts: true },
};
const legalTitles = { privacy: "Privacy Policy", terms: "Terms of Service", "acceptable-use": "Acceptable Use Policy" };
const mime = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".html": "text/html" };
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    requests.push(path);
    res.setHeader("Cache-Control", "no-store");
    if (path.startsWith("/api/")) {
      res.setHeader("Content-Type", "application/json");
      let data = fixtures[path];
      let body = {};
      if (req.method !== "GET") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        mutations.push({ path, method: req.method, body });
      }
      if (path === "/api/templates" && req.method === "POST") {
        fixtures[path] = { ...fixtures[path], templates: [...fixtures[path].templates, { id: "smoke-style-" + ++templateSequence, name: body.name, look: body.look }] };
        data = fixtures[path];
      }
      const templateMatch = path.match(/^\/api\/templates\/([^/]+)(\/default)?$/);
      if (templateMatch) {
        const [, id, defaultAction] = templateMatch;
        const pack = fixtures["/api/templates"];
        if (defaultAction && req.method === "POST") {
          fixtures["/api/templates"] = { ...pack, default: id };
        } else if (req.method === "PUT") {
          fixtures["/api/templates"] = { ...pack, templates: pack.templates.map((row) => row.id === id ? { ...row, name: body.name, look: body.look } : row) };
        } else if (req.method === "DELETE") {
          fixtures["/api/templates"] = { ...pack, default: pack.default === id ? "bounce" : pack.default, templates: pack.templates.filter((row) => row.id !== id) };
        }
        data = fixtures["/api/templates"];
      }
      if (path === "/api/jobs/smoke-job/clips/clip-one" && req.method === "PATCH") {
        const job = fixtures["/api/jobs/smoke-job"];
        job.clips[0] = { ...job.clips[0], ...body };
        data = job;
      }
      if (path === "/api/templates" && templatesUnavailable) {
        res.writeHead(503).end(JSON.stringify({ detail: "Styles are temporarily unavailable." }));
        return;
      }
      if (path === "/api/auth/logout" && req.method === "POST") data = { ok: true };
      if (path.startsWith("/api/legal/")) {
        const page = path.split("/").at(-1);
        data = { page, title: legalTitles[page], desc: "Test policy", contact: "Test contact", name: "ClipGrid", site: "http://localhost", law: "Test jurisdiction" };
      }
      if (path === "/api/live/smoke-live/status") data = { elapsed: 120, buffer_sec: 120, level: [], chat: [], checks: 1, skipped: 0, tokens: 0, words: 0, verdicts: [{ t: 1, result: "clip", score: 90, clip_id: "smoke-clip" }], every_min: 3, pending_clips: 0, is_recording: true };
      if (data === undefined || (path === "/api/schedule" && scheduleUnavailable)) {
        res.statusCode = 404;
        data = { detail: "Not Found" };
      }
      res.end(JSON.stringify(data));
      return;
    }
    if (failChunk && path.startsWith(`/assets/${failChunk}`) && path.endsWith(".js")) {
      res.writeHead(503).end("Test chunk failure");
      return;
    }
    if (delayChunk && path.startsWith(`/assets/${delayChunk}`) && path.endsWith(".js")) await pause(900);
    let file = resolve(dist, `.${decodeURIComponent(path)}`);
    if (file !== dist && !file.startsWith(`${dist}${sep}`)) { res.writeHead(403).end(); return; }
    if (!extname(path)) file = join(dist, "index.html");
    res.setHeader("Content-Type", mime[extname(file)] || "application/octet-stream");
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(join(tmpdir(), "clipgrid-ui-smoke-"));
let browser;
let socket;
const pending = new Map();
let nextId = 0;
const exceptions = [];
function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((accept, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
    pending.set(id, { accept, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}
async function until(expression, label) {
  for (let attempt = 0; attempt < 70; attempt++) {
    if (await evaluate(expression)) return;
    await pause(100);
  }
  throw new Error(`Timed out: ${label}; page=${await evaluate("document.body.innerText.slice(0, 800)")}`);
}
async function waitForPage(path, heading) {
  await until(`location.pathname === ${JSON.stringify(path.split(/[?#]/)[0])} && Array.from(document.querySelectorAll('h1,h2')).some(el => ${heading ? `el.textContent.includes(${JSON.stringify(heading)})` : "el.textContent.trim()"}) && !document.body.innerText.includes('This page could not load')`, path);
  assert.equal(exceptions.length, 0, `Uncaught exception at ${path}: ${exceptions.join("; ")}`);
  console.log(`PASS ${path}`);
}
async function navigate(path, heading) {
  exceptions.length = 0;
  await send("Page.navigate", { url: origin + path });
  await waitForPage(path, heading);
}
async function fill(selector, value) {
  await evaluate("(() => { const el = document.querySelector(" + JSON.stringify(selector) + "); const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, " + JSON.stringify(value) + "); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); })()");
}
async function clickButton(label, scope = "body") {
  await evaluate("(() => { const root = document.querySelector(" + JSON.stringify(scope) + "); const button = Array.from(root.querySelectorAll('button')).find(el => el.textContent.trim() === " + JSON.stringify(label) + "); if (!button || button.disabled) throw new Error('Button unavailable: ' + " + JSON.stringify(label) + "); button.click(); })()");
}
async function pressKey(key, code, keyCode) {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode, ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}) });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
}
async function screenshot(name) {
  if (!process.env.UI_SMOKE_SCREENSHOTS) return;
  await mkdir(process.env.UI_SMOKE_SCREENSHOTS, { recursive: true });
  const image = await send("Page.captureScreenshot", { format: "png" });
  await writeFile(join(process.env.UI_SMOKE_SCREENSHOTS, `${name}.png`), Buffer.from(image.data, "base64"));
}
try {
  browser = spawn(browserPath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update", "--disable-sync", "about:blank"], { stdio: "ignore" });
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/)[0]; break; } catch { await pause(100); }
  }
  assert(port, "Browser did not expose a debugging port.");
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((res) => res.json());
  const target = targets.find((item) => item.type === "page");
  assert(target, "Browser did not open a page target.");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, reject) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    const call = pending.get(message.id);
    if (!call) return;
    clearTimeout(call.timer); pending.delete(message.id);
    if (message.error) call.reject(new Error(message.error.message)); else call.accept(message.result);
  });
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  requests.length = 0;
  await navigate("/login");
  assert(!requests.some((path) => /^\/assets\/(Studio|Settings|Library|admin|Discover|Campaigns)-.*\.js$/.test(path)), "Login eagerly downloaded unrelated page chunks.");
  console.log("PASS public page loads without unrelated feature chunks");
  for (const [, path, heading] of pageCases) await navigate(path, heading);
  for (const [, path, expected] of redirectCases) {
    await send("Page.navigate", { url: origin + path });
    await until(`location.pathname + location.search + location.hash === ${JSON.stringify(expected)} && document.querySelector('h1,h2') !== null`, path);
    console.log(`PASS ${path} -> ${expected}`);
  }
  const emptyTemplates = fixtures["/api/templates"];
  fixtures["/api/templates"] = {
    templates: [{ id: "bounce", name: "Base style", look: structuredClone(sampleLook) }], default: "bounce",
    fonts: {}, em: {}, hk: {}, anims: ["pop", "box", "fill", "none"], layouts: { blur: "Blur", crop: "Crop" }, hq: false,
  };
  fixtures["/api/jobs/smoke-job"] = {
    id: "smoke-job", title: "Editor workflow fixture", duration: 90,
    clips: [{ id: "clip-one", title: "A real test clip", hook: "Original hook", start: 10, end: 40, status: "done", file: "clip.mp4", template: "bounce", style: "bounce", layout: "blur", captions: true, look: structuredClone(sampleLook) }], transcript: [],
  };
  fixtures["/api/jobs"] = [fixtures["/api/jobs/smoke-job"]];
  templatesUnavailable = true;
  await navigate("/app/studio?job=smoke-job&tab=styles", "Editor & Styles");
  await until("document.querySelector('#editor-panel-styles').innerText.includes('Styles are temporarily unavailable')", "style loading error");
  templatesUnavailable = false;
  await clickButton("Retry styles", "#editor-panel-styles");
  await until("document.querySelector('#editor-panel-styles').innerText.includes('Base style')", "styles retry");
  await until("document.querySelector('#clip-hook')?.value === 'Original hook'", "loaded clip");
  mutations.length = 0;
  const templateLoads = requests.filter((path) => path === "/api/templates").length;
  assert(!(await evaluate("Array.from(document.querySelectorAll('#editor-panel-styles button')).some(el => el.textContent.trim() === 'Delete style')")), "Built-in styles must not offer deletion.");
  await clickButton("From current clip", "#editor-panel-styles");
  await evaluate("document.querySelector('#template-captions').click(); document.querySelector('#template-uppercase').click()");
  await fill("#template-name", "Draft style");
  await fill("#template-caption-size", "160");
  await evaluate("document.querySelector('#editor-tab-clip').click()");
  await fill("#clip-hook", "Draft clip hook");
  await evaluate("document.querySelector('#editor-tab-styles').click()");
  assert.equal(await evaluate("document.querySelector('#template-name').value"), "Draft style", "Switching views lost the style draft.");
  assert.equal(await evaluate("document.querySelector('#template-caption-size').value"), "160", "Switching views lost style controls.");
  assert.equal(requests.filter((path) => path === "/api/templates").length, templateLoads, "Switching tabs reloaded the template library.");
  assert.equal(await evaluate("new URLSearchParams(location.search).get('job')"), "smoke-job", "Switching views lost job context.");
  await clickButton("Save style", "#editor-panel-styles");
  await until("document.querySelector('#editor-panel-styles').innerText.includes('Style saved.')", "create style");
  const created = fixtures["/api/templates"].templates.find((row) => row.name === "Draft style");
  assert(created, "Style was not created.");
  await fill("#template-name", "Neon story");
  await fill("#template-caption-size", "148");
  await fill("#template-layout", "crop");
  await clickButton("Save style", "#editor-panel-styles");
  await until("document.querySelector('#editor-panel-styles').innerText.includes('Style saved.') && document.querySelector('[aria-label=\"Saved style library\"]').innerText.includes('Neon story')", "edit style");
  await clickButton("Set default", "#editor-panel-styles");
  await until("document.querySelector('#editor-panel-styles').innerText.includes('Default style updated.')", "default style");
  assert.equal(fixtures["/api/templates"].default, created.id);
  assert(!mutations.some((item) => item.method === "PATCH"), "Saving/defaulting a style unexpectedly updated the clip.");
  await clickButton("Apply style to clip", "#editor-panel-styles");
  await until("!document.querySelector('#editor-panel-clip').hidden", "apply returns to the clip editor");
  assert.equal(await evaluate("document.querySelector('#clip-hook').value"), "Draft clip hook", "Applying a style discarded clip text edits.");
  assert.equal(await evaluate("document.querySelector('#clip-layout').value"), "crop", "Applying a style did not update the preview draft layout.");
  await clickButton("Update video", "#editor-panel-clip");
  await until("document.querySelector('#editor-panel-clip').innerText.includes('Making this clip again')", "update video");
  const patch = mutations.find((item) => item.method === "PATCH");
  assert.equal(patch?.body.template, created.id);
  assert.equal(patch?.body.look.cap.size, 148, "Video update lost the saved caption look.");
  assert.equal(patch?.body.look.layout, "crop");
  assert.equal(patch?.body.captions, false, "Applying a style lost the caption visibility control.");
  assert.equal(patch?.body.look.cap.upper, false, "Applying a style lost the caption casing control.");
  assert.equal(patch?.body.hook, "Draft clip hook");
  assert.equal(patch?.body.start, undefined, "Opening a clip unexpectedly changed its trim range.");
  await evaluate("document.querySelector('#editor-tab-styles').focus()");
  await pressKey("Enter", "Enter", 13);
  await until("!document.querySelector('#editor-panel-styles').hidden", "keyboard opens saved styles");
  await screenshot("editor-saved-styles");
  await clickButton("Delete style", "#editor-panel-styles");
  assert(!mutations.some((item) => item.method === "DELETE"), "Deletion did not require confirmation.");
  await clickButton("Keep style", "#editor-panel-styles");
  await clickButton("Delete style", "#editor-panel-styles");
  await clickButton("Confirm delete", "#editor-panel-styles");
  await until("document.querySelector('#editor-panel-styles').innerText.includes('Style deleted.')", "delete style");
  assert(!fixtures["/api/templates"].templates.some((row) => row.id === created.id));
  await evaluate("document.querySelector('#editor-tab-styles').focus()");
  await pressKey("ArrowLeft", "ArrowLeft", 37);
  await until("document.activeElement?.id === 'editor-tab-clip' && !document.querySelector('#editor-panel-clip').hidden", "keyboard switches workspace tabs");
  console.log("PASS merged Editor/Styles: retry, preserved drafts, create/edit/default/delete, keyboard tabs, and explicit clip rendering");
  fixtures["/api/templates"] = emptyTemplates;
  fixtures["/api/jobs"] = [];
  delete fixtures["/api/jobs/smoke-job"];

  await navigate("/app/live?job=smoke-live", "Live Console");
  await until("document.querySelector('a[href=\"/app/studio?job=smoke-live\"]') !== null", "live editor link");
  assert(requests.includes("/api/live/smoke-live/status"), "Live route did not use the job query parameter.");
  console.log("PASS live recording query and editor destination");

  scheduleUnavailable = true;
  await navigate("/app/autopilot", "Autopilot");
  await until("document.body.innerText.includes('Could not load scheduled posts')", "schedule error notice");
  assert(!(await evaluate("document.body.innerText.includes('No scheduled posts')")), "API failure was presented as an empty calendar.");
  console.log("PASS unavailable schedule API shows an error");
  scheduleUnavailable = false;

  delayChunk = "Studio-";
  await send("Page.navigate", { url: origin + "/app/studio" });
  await until("document.body.innerText.includes('Loading page…')", "lazy loading fallback");
  assert(await evaluate("Boolean(document.querySelector('.sidebar'))"), "Loading removed the app shell.");
  await until("document.body.innerText.includes('Editor & Styles')", "delayed editor chunk");
  delayChunk = "";
  await navigate("/app", "Dashboard");
  await pressKey("Tab", "Tab", 9);
  assert(await evaluate("document.activeElement?.classList.contains('skip-link')"), "Keyboard navigation should start at the skip link.");
  assert(await evaluate("document.activeElement.getBoundingClientRect().top >= 0"), "The focused skip link is offscreen.");
  await pressKey("Enter", "Enter", 13);
  await until("document.activeElement?.id === 'main-content'", "skip link moves focus to page content");
  console.log("PASS keyboard skip link focuses main content");
  await evaluate("document.querySelector('.sidebar').dataset.smoke = 'preserved'");
  const appCases = pageCases.filter(([, path]) => (path === "/app" || path.startsWith("/app/")) && path !== "/app/unknown");
  const sidebarLinks = await evaluate("Array.from(document.querySelectorAll('.sidebar nav a'), el => el.getAttribute('href')).sort()");
  assert.deepEqual(sidebarLinks, appCases.map(([, path]) => path).sort(), "Every main app page should be discoverable in the sidebar when enabled.");
  for (const [, path, heading] of appCases) {
    exceptions.length = 0;
    const selector = 'a.nav-link[href="' + path + '"]';
    await evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
    await waitForPage(path, heading);
    assert(await evaluate("document.querySelector('.sidebar')?.dataset.smoke === 'preserved'"), "Navigation remounted the app shell.");
  }
  console.log("PASS every sidebar page opens and preserves the app shell");

  failChunk = "Settings-";
  await send("Page.navigate", { url: origin + "/app/settings" });
  await until("document.body.innerText.includes('This page could not load')", "chunk error recovery");
  assert(await evaluate("Boolean(document.querySelector('.sidebar'))"), "Chunk failure removed navigation.");
  await screenshot("page-load-error");
  failChunk = "";
  await evaluate("document.querySelector('a[href=\"/app/inbox\"]').click()");
  await until("document.querySelector('h1')?.textContent === 'Inbox'", "navigation after chunk failure");
  console.log("PASS failed chunk keeps navigation and another page can open");
  await navigate("/app", "Dashboard");
  await screenshot("dashboard-desktop");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await screenshot("dashboard-mobile");
  await evaluate("document.querySelector('.menu-btn').click()");
  await until("document.querySelector('.sidebar')?.classList.contains('open')", "mobile navigation opens");
  await evaluate("document.querySelector('a.nav-link[href=\"/app/studio\"]').click()");
  await waitForPage("/app/studio", "Editor & Styles");
  await evaluate("document.querySelector('#editor-tab-styles').click()");
  await until("!document.querySelector('#editor-panel-styles').hidden", "mobile saved styles tab");
  await until("!document.querySelector('.sidebar')?.classList.contains('open')", "mobile drawer closes after navigation");
  console.log("PASS retained page opens from the mobile drawer");
  console.log("All route smoke checks passed. API data was mocked; backend actions were not exercised.");
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    try { await send("Browser.close"); } catch { /* Browser may close the socket before replying. */ }
    socket.close();
  }
  for (const call of pending.values()) { clearTimeout(call.timer); call.reject(new Error("Browser closed")); }
  if (browser && browser.exitCode === null) {
    await Promise.race([new Promise((done) => browser.once("exit", done)), pause(2000)]);
    if (browser.exitCode === null) browser.kill();
  }
  await new Promise((done) => server.close(done));
  // Only remove the disposable profile created by this test.
  assert(profile.startsWith(join(tmpdir(), "clipgrid-ui-smoke-")));
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {});
}
