// The kit: résumé checks, the agent's write into the résumé box, and the downloaded site.
// Run after node tools/build.mjs local.
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { ROOT, setUpPage } from "./harness.mjs";
import { loadAgentSite } from "./agent.mjs";

const { dir, url } = await setUpPage("kit");
const kit = await import(new URL("kit.js", `file://${dir}/`).href);
const page = kit.App.ready();
const site = await loadAgentSite(dir, url, "candid_kit");
const box = document.querySelector("#resume-json");

test("the network is valid and offers the three kit actions", async () => {
  assert.deepEqual(site.validateNetwork(site.network).errors, []);
  const tools = (await site.toolNames()).filter((t) => t.startsWith("website_")).sort();
  assert.deepEqual(tools, ["website_get_draft", "website_preview_fit", "website_put_resume_json"]);
});

test("the agent's write refuses broken JSON and leaves the box as it was", async () => {
  box.value = "";
  const run = await site.run([
    { tool: "website_put_resume_json", arguments: { resume_json: "{ this is not json at all" } },
    { text: "That was not valid." },
  ], "Make my résumé");
  assert.match(JSON.stringify(run.results[0]), /not valid JSON/);
  assert.equal(box.value, "");
});

test("the agent's write fills the box and returns the check, with privacy warnings", async () => {
  const resume = { basics: { name: "Priya Nair", phone: "+91 00000 00000", location: { city: "Pune", countryCode: "IN" } }, work: [{ name: "Fernbank Labs", position: "Backend developer", startDate: "2023", highlights: ["Built REST APIs in Java and Spring Boot"] }] };
  const run = await site.run([
    { tool: "website_put_resume_json", arguments: { resume_json: JSON.stringify(resume) } },
    { text: "Done." },
  ], "Make my résumé");
  assert.equal(JSON.parse(box.value).basics.name, "Priya Nair");
  const text = JSON.stringify(run.results[0]);
  assert.match(text, /phone/);
  assert.match(text, /self-reported|No entry has a url/);
});

test("the downloaded site is a complete, checked Candid site with the visitor's résumé", async () => {
  box.value = await readFile(path.join(ROOT, "profiles", "devesh", "resume.json"), "utf8");
  const zip = await page.buildZip();
  assert.equal(zip.ok, true, zip.reason);
  const folder = await mkdtemp(path.join(tmpdir(), "candid-kit-"));
  await writeFile(path.join(folder, "site.zip"), zip.bytes);
  assert.equal(spawnSync("unzip", ["-q", "site.zip"], { cwd: folder }).status, 0);
  const out = path.join(folder, "candid-site");
  assert.equal(JSON.parse(await readFile(path.join(out, "resume.json"), "utf8")).basics.name, "Devesh Samant");
  for (const file of ["index.html", "agent-manifest.json", "candid_profile.network.json", "runtime/index.js", "bridge/action-bridge.html", "README.md", "_headers", ".nojekyll"]) {
    await readFile(path.join(out, file));
  }
  const check = spawnSync(process.execPath, [path.join(ROOT, "vendor/agentify-website/scripts/build_network.mjs"), "candid_profile.hocon", "--manifest", "agent-manifest.json", "--check"], { cwd: out, encoding: "utf8" });
  assert.equal(check.status, 0, check.stdout + check.stderr);
});
