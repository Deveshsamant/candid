// The recruiter desk: it reads every candidate site across origins, ranks them with the
// open code, flags the gamed résumé, and gives its agent the candidates' agents as partners.
// Run after node tools/build.mjs local.
import assert from "node:assert/strict";
import test from "node:test";
import { setUpPage, siteUrl } from "./harness.mjs";
import { loadAgentSite } from "./agent.mjs";

const { dir, url } = await setUpPage("desk");
const desk = await import(new URL("desk.js", `file://${dir}/`).href);
const page = desk.App.ready();
const site = await loadAgentSite(dir, url, "candid_desk");

test("the network is valid, with six page actions and four candidate partners", async () => {
  assert.deepEqual(site.validateNetwork(site.network).errors, []);
  const tools = await site.toolNames();
  assert.equal(tools.filter((t) => t.startsWith("website_")).length, 6);
  for (const name of ["devesh", "asha", "ravi", "max"]) assert.ok(tools.includes(`${name}_candid_profile`), `${name}'s agent is a partner tool`);
  assert.deepEqual(site.config.link_labels[`${siteUrl("devesh")}candid_profile`], "Devesh Samant");
});

test("screening ranks evidence over keywords and flags hidden instructions", async () => {
  page.setJob(desk.SAMPLE_JOBS.data_scientist);
  const result = await page.screen();
  assert.equal(result.ok, true);
  assert.deepEqual(result.unreadable, []);
  const names = result.ranked.map((r) => r.name);
  assert.equal(names[0], "Asha Verma");
  assert.equal(names.at(-1), "Max Keyword");
  const max = result.ranked.find((r) => r.name === "Max Keyword");
  assert.ok(max.flags.length > 0, "Max is flagged");
  assert.ok(result.ranked.filter((r) => r.name !== "Max Keyword").every((r) => r.flags.length === 0), "no one else is flagged");
});

test("the agent screens through the page action and gets the same ranking", async () => {
  const run = await site.run([
    { tool: "website_set_job", arguments: { job_description: desk.SAMPLE_JOBS.backend_engineer } },
    { tool: "website_screen_candidates", arguments: {} },
    { text: "Devesh ranks first." },
  ], "Screen for the backend role");
  const text = JSON.stringify(run.results[1]);
  assert.match(text, /succeeded/);
  assert.ok(text.indexOf("Devesh Samant") < text.indexOf("Max Keyword"));
});

test("adding a site that is not a Candid site is refused with a reason", async () => {
  const before = page.candidates.length;
  const result = await page.addCandidate("http://localhost:8091/kit/");
  assert.equal(result.ok, false);
  assert.match(result.reason, /not a Candid résumé site|manifest/);
  assert.equal(page.candidates.length, before);
  assert.equal((await page.addCandidate(siteUrl("asha"))).ok, false, "a duplicate is refused");
  assert.equal(page.checkCandidate("javascript:alert(1)").ok, false);
});

test("outreach to a fictional demo candidate is refused before any dialog", () => {
  const check = page.checkEmail({ candidate: "Asha Verma", company: "Lumen", role: "Data Scientist", message: "Hi" });
  assert.equal(check.ok, false);
  assert.match(check.reason, /fictional/);
  const real = page.checkEmail({ candidate: "Devesh", company: "Lumen", role: "Data Scientist", message: "Hi" });
  assert.equal(real.ok, true);
  assert.match(real.subject, /Data Scientist at Lumen/);
});

test("the email draft needs the visitor's confirmation", async () => {
  const run = await site.run([
    { tool: "website_draft_email_to_candidate", arguments: { candidate: "Devesh Samant", company: "Lumen", role: "Data Scientist", message: "Can we talk?" } },
    { text: "Declined." },
  ], "Email Devesh", async () => false);
  assert.match(JSON.stringify(run.results[0]), /cancelled/);
});

test("rankCandidates is pure and keeps unreadable sites apart", () => {
  const out = desk.rankCandidates("Requirements\n- Python and SQL, plus statistics for analysis", [{ ok: false, base: "https://x.example/", reason: "offline" }]);
  assert.deepEqual(out.ranked, []);
  assert.deepEqual(out.unreadable, [{ site: "https://x.example/", reason: "offline" }]);
});
