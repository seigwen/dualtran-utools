/**
 * Feedback-channel gate (FEEDBACK SPEC 1.0.0, rules F1–F4).
 *
 * The builders live inside index.app.html's inline script. This gate slices the
 * delimited FEEDBACK block out of the shipped file and evaluates exactly that
 * code, so a drift in the page is a drift in the test. The click path is covered
 * by the Playwright conformance test.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(ROOT, "index.app.html"), "utf8");
const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8"));
const KEYS = ["btnFeedback", "feedbackIntro", "feedbackOpenIssue", "feedbackSendEmail"];
const LOCALE_CODES = fs
  .readdirSync(path.join(ROOT, "locales"))
  .filter((name) => fs.existsSync(path.join(ROOT, "locales", name, "messages.json")));

const block = (() => {
  const start = html.indexOf("// FEEDBACK-BEGIN");
  const end = html.indexOf("// FEEDBACK-END");
  assert.ok(start > 0 && end > start, "index.app.html has no FEEDBACK block");
  return html.slice(start, end);
})();

const sandbox = { encodeURIComponent, String };
vm.createContext(sandbox);
new vm.Script(block).runInContext(sandbox);
const INFO = { version: plugin.version, platform: "Linux" };

function localeMessages(code) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "locales", code, "messages.json"), "utf8"));
}

test("feedback destinations point at this repository and carry diagnostics (F2)", () => {
  const url = new URL(sandbox.feedbackIssueUrl(INFO));
  assert.equal(`${url.origin}${url.pathname}`, `https://github.com/${sandbox.FEEDBACK_REPO}/issues/new`);
  const body = url.searchParams.get("body") || "";
  assert.match(url.searchParams.get("title") || "", /uTools/);
  assert.ok(body.includes("uTools"));
  assert.ok(body.includes(plugin.version));
  assert.match(body, /platform/i);

  const mailto = new URL(sandbox.feedbackMailtoUrl(INFO));
  assert.equal(mailto.protocol, "mailto:");
  assert.equal(mailto.pathname, sandbox.FEEDBACK_EMAIL);
  assert.ok((mailto.searchParams.get("subject") || "").includes(plugin.version));
});

test("the prefill never carries a key or an endpoint (F4 red line)", () => {
  const clean = { version: plugin.version, platform: "Linux" };
  for (const needle of ["apiKey", "api_key", "Bearer ", "sk-live-abcdef123456"]) {
    assert.ok(!sandbox.feedbackIssueUrl(clean).includes(needle));
    assert.ok(!sandbox.feedbackMailtoUrl(clean).includes(needle));
  }
  assert.doesNotMatch(sandbox.feedbackDiagnostics({ ...clean, platform: "Linux sk-live-abcdef123456" }), /https?:\/\//);
});

test("the stamped version equals plugin.json", () => {
  assert.equal(sandbox.FEEDBACK_VERSION, plugin.version);
});

test("the settings pane renders the entry and wires the click (F1)", () => {
  assert.match(html, /id="feedback"[^>]*>/);
  assert.match(html, /id="feedbackIssue"[^>]*data-i18n="btnFeedback"/);
  assert.match(html, /id="feedbackEmail"[^>]*>seigwen@gmail\.com</);
  assert.match(html, /feedbackIssue\.addEventListener\("click"/);
  assert.match(html, /feedbackEmail\.addEventListener\("click"/);
  assert.match(html, /utools\.shellOpenExternal/);
});

test("every locale ships the four keys (F3)", () => {
  assert.equal(LOCALE_CODES.length, 38);
  for (const code of LOCALE_CODES) {
    const messages = localeMessages(code);
    for (const key of KEYS) assert.ok(messages[key]?.message, `${code}:${key}`);
    if (!/^zh|^ja/.test(code)) {
      assert.doesNotMatch(KEYS.map((key) => messages[key].message).join(" "), /[\u4e00-\u9fff]/, code);
    }
  }
  assert.equal(localeMessages("zh_CN").btnFeedback.message, "反馈问题");
});

test("the payload built from the shipped block validates, after the negative controls", async () => {
  const kit = await import("../scripts/feedback/validate.mjs");
  assert.equal(kit.feedbackSelfTest(), 6);
  const en = localeMessages("en");
  const payload = {
    spec: kit.FEEDBACK_SPEC_VERSION,
    host: "dualtran-utools",
    displayName: "uTools",
    repo: sandbox.FEEDBACK_REPO,
    email: sandbox.FEEDBACK_EMAIL,
    version: plugin.version,
    entries: [{ kind: "settings", label: en.btnFeedback.message, labelKey: "btnFeedback", actions: 2 }],
    destinations: { issue: sandbox.feedbackIssueUrl(INFO), mailto: sandbox.feedbackMailtoUrl(INFO) },
    i18n: {
      localeCount: LOCALE_CODES.length,
      keys: KEYS,
      missing: LOCALE_CODES.filter((code) => KEYS.some((key) => !localeMessages(code)[key]?.message)),
    },
    platformLimits: [],
    silent: false,
  };
  assert.equal(kit.validateFeedback(payload).host, "dualtran-utools");
});
