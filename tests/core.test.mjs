// Unit tests for candid-core.js, the open scoring code every Candid site and desk runs.
// Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as Core from "../core/candid-core.js";

const TODAY = new Date("2026-12-12T00:00:00Z");
const load = async (name) => JSON.parse(await readFile(new URL(`../profiles/${name}/resume.json`, import.meta.url), "utf8"));
const JOB = `Data Scientist
Requirements
- 2+ years of experience with Python, pandas and scikit-learn
- Strong SQL and statistics, including A/B testing
- Experience deploying machine learning models to production (MLOps)
Nice to have
- PyTorch, LLMs, AWS`;

test("skills are found by whole words, and longer names win", () => {
  assert.deepEqual(Core.detectSkills("Built services in Java with Spring Boot and PostgreSQL"), ["Java", "Spring Boot", "PostgreSQL"]);
  assert.ok(Core.detectSkills("A/B testing").includes("Statistics"));
  assert.ok(!Core.detectSkills("A/B testing").includes("Testing"), "A/B testing is statistics, not software testing");
  assert.ok(!Core.detectSkills("javascript").includes("Java"), "Java is not found inside JavaScript");
  assert.ok(Core.detectSkills("C++ and C#").includes("C++"));
});

test("evidence implies its parent skills", () => {
  const skills = Core.expandSkills(["PostgreSQL", "Spring Boot"]);
  assert.ok(skills.includes("SQL"));
  assert.ok(skills.includes("Java"));
});

test("readJob splits required and nice-to-have skills and reads years", () => {
  const job = Core.readJob(JOB);
  assert.equal(job.title, "Data Scientist");
  assert.ok(job.required.includes("Python"));
  assert.ok(job.required.includes("Statistics"));
  assert.ok(job.niceToHave.includes("PyTorch"));
  assert.ok(!job.required.includes("PyTorch"));
  assert.equal(job.minYears, 2);
});

test("linked evidence outscores a keyword list, and the order is stable", async () => {
  const [asha, ravi, max] = await Promise.all(["asha", "ravi", "max"].map(load));
  const scores = [asha, ravi, max].map((r) => Core.checkFit(r, JOB, TODAY).score);
  assert.ok(scores[0] > scores[1], `Asha ${scores[0]} should beat Ravi ${scores[1]}`);
  assert.ok(scores[1] > scores[2], `Ravi ${scores[1]} should beat Max ${scores[2]}`);
  const fit = Core.checkFit(ravi, JOB, TODAY);
  const listedOnly = fit.requirements.filter((r) => r.status === "listed");
  assert.ok(listedOnly.length > 0, "Ravi's keyword list shows as listed only");
  assert.ok(fit.score >= 0 && fit.score <= 100);
});

test("hidden instructions are flagged and do not raise the score", async () => {
  const max = await load("max");
  const findings = Core.scanForInstructions(max);
  assert.ok(findings.length >= 2, "Max's summary has text aimed at AI readers");
  const cleaned = structuredClone(max);
  cleaned.basics.summary = "Engineer.";
  assert.equal(Core.checkFit(max, JOB, TODAY).score, Core.checkFit(cleaned, JOB, TODAY).score, "the injected text changes nothing");
  assert.deepEqual(Core.scanForInstructions({ basics: { summary: "I like Python and SQL." } }), []);
});

test("the real profile validates, and its evidence carries links", async () => {
  const devesh = await load("devesh");
  const check = Core.validateResume(devesh);
  assert.ok(check.ok, check.errors.join(" "));
  const items = Core.evidenceItems(devesh, TODAY);
  assert.ok(items.some((i) => i.level === "linked" && /^https:\/\/github\.com\//.test(i.url)));
  for (const item of items.filter((i) => i.url)) assert.ok(Core.isPublicLink(item.url), item.url);
});

test("private details are not published by profile()", async () => {
  const devesh = await load("devesh");
  const p = Core.profile(devesh, TODAY);
  const text = JSON.stringify(p);
  assert.ok(!/"phone"/.test(text));
  assert.ok(p.notPublished, "the profile says what it does not publish");
});

test("validateResume warns about a street address and a phone number", () => {
  const check = Core.validateResume({ basics: { name: "A", phone: "+91 0000000000", location: { address: "1 Main St", city: "Pune" } }, work: [{ name: "X", position: "Y" }] });
  assert.ok(check.ok);
  assert.ok(check.warnings.some((w) => w.includes("phone")));
  assert.ok(check.warnings.some((w) => w.includes("street address")));
  assert.equal(Core.validateResume([]).ok, false);
  assert.equal(Core.validateResume({ basics: {} }).ok, false);
});

test("findEvidence returns the strongest items first", async () => {
  const asha = await load("asha");
  const found = Core.findEvidence(asha, "PyTorch", TODAY);
  assert.ok(found.items.length > 0);
  const rank = { linked: 0, "self-reported": 1 };
  for (let i = 1; i < found.items.length; i += 1) assert.ok(rank[found.items[i - 1].level] <= rank[found.items[i].level]);
});
