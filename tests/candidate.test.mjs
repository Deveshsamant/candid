// The candidate site: page operations, agent tools, and the evidence rules end to end.
// Run after node tools/build.mjs local.
import assert from "node:assert/strict";
import test from "node:test";
import { setUpPage } from "./harness.mjs";
import { loadAgentSite } from "./agent.mjs";

const { dir, url } = await setUpPage("devesh", { "[data-first-name]": [] });
const { App } = await import(new URL("app.js", `file://${dir}/`).href);
const page = await App.ready();
const site = await loadAgentSite(dir, url, "candid_profile");

test("the network is valid and offers exactly the five page actions", async () => {
  assert.deepEqual(site.validateNetwork(site.network).errors, []);
  const tools = (await site.toolNames()).filter((t) => t.startsWith("website_")).sort();
  assert.deepEqual(tools, ["website_check_fit", "website_draft_email_to_candidate", "website_find_evidence", "website_get_profile", "website_show_fit_on_page"]);
});

test("the page renders the profile from resume.json", () => {
  assert.equal(document.querySelector("#name").textContent, "Devesh Samant");
  assert.ok(document.querySelector("#evidence-count").textContent.length > 0);
});

test("the agent finds linked evidence with a link the visitor can open", async () => {
  const run = await site.run([
    { tool: "website_find_evidence", arguments: { query: "Python" } },
    { text: "Yes, with linked evidence." },
  ], "Has Devesh used Python?");
  const result = JSON.stringify(run.results[0]);
  assert.match(result, /linked/);
  assert.match(result, /github\.com\/Deveshsamant\//);
});

test("the fit check comes from code and refuses a too-short job", async () => {
  const short = page.checkFit("Python");
  assert.equal(short.ok, false);
  const fit = page.checkFit("Backend Engineer\nRequirements\n- Java and Spring Boot\n- PostgreSQL and Kafka\nNice to have\n- AWS");
  assert.ok(fit.score > 0 && fit.score <= 100);
  assert.ok(fit.requirements.find((r) => r.skill === "Kafka"));
});

test("the email draft needs the visitor's confirmation and runs nothing when declined", async () => {
  const run = await site.run([
    { tool: "website_draft_email_to_candidate", arguments: { company: "Kitepay", role: "Backend Engineer", message: "Would you like to talk?" } },
    { text: "You declined, so nothing opened." },
  ], "Email him", async () => false);
  assert.match(JSON.stringify(run.results[0]), /\\"status\\":\\"cancelled\\"/);
  assert.equal(globalThis.window, undefined, "nothing tried to open a mail app");
});

test("a confirmed email draft opens the visitor's mail app and sends nothing", async () => {
  globalThis.window = { location: { href: "" } };
  const run = await site.run([
    { tool: "website_draft_email_to_candidate", arguments: { company: "Kitepay", role: "Backend Engineer", message: "Would you like to talk?" } },
    { text: "The draft is open in your mail app." },
  ], "Email him", async () => true);
  assert.match(window.location.href, /^mailto:/);
  assert.match(decodeURIComponent(window.location.href), /Backend Engineer at Kitepay/);
  assert.match(JSON.stringify(run.results[0]), /nothing was sent/);
  delete globalThis.window;
});

test("private details are refused by the profile read", async () => {
  const run = await site.run([{ tool: "website_get_profile", arguments: {} }, { text: "Not published." }], "How old is he and what salary?");
  const text = JSON.stringify(run.results[0]);
  assert.match(text, /notPublished/);
  assert.doesNotMatch(text, /"phone"/);
});

