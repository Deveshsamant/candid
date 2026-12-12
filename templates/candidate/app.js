// The candidate page: renders resume.json and owns every operation the page and its
// agent share. The rules live in candid-core.js; this file only reads, renders and wraps.
//
// Everything from resume.json is put on the page with textContent, never as HTML, so a
// résumé cannot add scripts or links of its own beyond its declared URLs.
import * as Core from "./candid-core.js";
import { el, levelBadge, renderFit, safeLink } from "./candid-ui.js";

/**
 * The running candidate page: the résumé, what the visitor last checked, and the
 * operations the page's buttons and the agent both call.
 */
export class ProfilePage {
  /**
   * :param resume: The parsed resume.json.
   * :param baseUrl: The folder the page was loaded from.
   */
  constructor(resume, baseUrl) {
    this.resume = resume;
    this.baseUrl = baseUrl;
    this.lastFit = null;
  }

  /**
   * The public profile: name, headline, summary, links, preferences and strongest skills.
   *
   * :return: Core.profile() of the résumé.
   */
  getProfile() {
    return Core.profile(this.resume);
  }

  /**
   * Evidence for a topic, strongest first.
   *
   * :param query: The topic in plain words.
   * :return: Core.findEvidence() of the résumé, or {ok: false, reason}.
   */
  findEvidence(query) {
    if (!String(query || "").trim()) return { ok: false, reason: "Say what to look for, such as a skill or a kind of work." };
    return Core.findEvidence(this.resume, query);
  }

  /**
   * Check the résumé against a job description.
   *
   * :param jobText: The job description.
   * :return: Core.checkFit() of the résumé, or {ok: false, reason}.
   */
  checkFit(jobText) {
    const text = String(jobText || "").trim();
    if (text.length < 40) return { ok: false, reason: "The job description is too short. Paste the role's requirements." };
    return Core.checkFit(this.resume, text);
  }

  /**
   * Check fit and show it in the page's fit panel, as the panel's own button does.
   *
   * :param jobText: The job description.
   * :return: A short receipt with the score and gaps, or {ok: false, reason}.
   */
  showFit(jobText) {
    const fit = this.checkFit(jobText);
    if (fit.ok === false) return fit;
    this.lastFit = fit;
    const box = document.querySelector("#fit-job");
    if (box) box.value = String(jobText);
    const out = document.querySelector("#fit-result");
    if (out) {
      out.replaceChildren(renderFit(fit));
      out.hidden = false;
    }
    return { ok: true, shownOnPage: true, score: fit.score, summary: fit.summary, gaps: fit.gaps, experience: fit.experience.note };
  }

  /**
   * Check an email draft before the dialog opens: is there an address, and is it short.
   *
   * :param args: {company, role, message}.
   * :return: {ok, to, subject, body} or {ok: false, reason}.
   */
  checkEmail(args) {
    const to = this.resume.basics?.email;
    if (!to) return { ok: false, reason: "This person publishes no email address. Use the links on the page." };
    const role = String(args.role || "").trim();
    const company = String(args.company || "").trim();
    const message = String(args.message || "").trim();
    if (!role || !company) return { ok: false, reason: "Ask the visitor for the role and the company first." };
    const subject = `${role} at ${company}`;
    const body = `${message}\n\n(I found you through your Candid résumé site.)`;
    return { ok: true, to, subject, body };
  }

  /**
   * Open an email draft to the candidate in the visitor's own mail app. Nothing is sent:
   * the visitor sends it from there, or not.
   *
   * :param args: {company, role, message}.
   * :return: {ok: true, opened: "email draft"} or {ok: false, reason}.
   */
  draftEmail(args) {
    const check = this.checkEmail(args);
    if (!check.ok) return check;
    const href = `mailto:${encodeURIComponent(check.to)}?subject=${encodeURIComponent(check.subject)}&body=${encodeURIComponent(check.body)}`;
    window.location.href = href;
    return { ok: true, opened: "an email draft in the visitor's mail app; nothing was sent", subject: check.subject };
  }

  /**
   * Render the whole profile into the page.
   */
  render() {
    const r = this.resume;
    const p = this.getProfile();
    document.title = `${p.name} · Candid profile`;
    const set = (sel, text) => { const n = document.querySelector(sel); if (n) n.textContent = text; };
    set("#name", p.name);
    set("#headline", p.headline);
    set("#location", p.location);
    set("#summary", p.summary);
    set("#assistant-heading", `Ask ${p.name.split(" ")[0]}'s agent`);
    document.querySelectorAll("[data-first-name]").forEach((n) => { n.textContent = p.name.split(" ")[0]; });
    set("#network-url", new URL("candid_profile", this.baseUrl).href);
    if (r.meta?.candid?.demo) document.querySelector("#demo-flag")?.removeAttribute("hidden");
    const links = document.querySelector("#links");
    links?.replaceChildren(...p.links.map((l) => el("li", {}, safeLink(l.url, l.network))));
    const open = p.openTo || {};
    const openList = document.querySelector("#open-to");
    openList?.replaceChildren(...[
      ["Roles", (open.roles || []).join(", ")],
      ["Work", (open.workModes || []).join(", ")],
      ["Places", (open.locations || []).join(", ")],
      ["Start", open.availability || ""],
    ].filter(([, v]) => v).map(([k, v]) => el("div", {}, el("dt", { text: k }), el("dd", { text: v }))));

    const items = Core.evidenceItems(r);
    const section = (sel, kinds) => {
      const box = document.querySelector(sel);
      if (!box) return;
      const list = items.filter((i) => kinds.includes(i.kind));
      box.replaceChildren(...list.map((item) => el("article", { class: "entry", id: item.id },
        el("header", {},
          el("h3", {}, item.url ? safeLink(item.url, item.title) : item.title),
          levelBadge(item.level)),
        el("p", { class: "muted", text: [item.org, item.dates].filter(Boolean).join(" · ") }),
        item.highlights.length ? el("ul", {}, item.highlights.map((h) => el("li", { text: h }))) : null,
        !item.highlights.length && item.text ? el("p", { text: item.text.split(" \n")[0] }) : null,
        item.skills.length ? el("p", { class: "chips" }, item.skills.slice(0, 8).map((s) => el("span", { class: "chip", text: s }))) : null)));
      box.closest("section")?.toggleAttribute("hidden", list.length === 0);
    };
    section("#work-list", ["work", "volunteer"]);
    section("#project-list", ["project", "publication"]);
    section("#education-list", ["education", "certificate", "award"]);

    const ledger = Core.skillLedger(r);
    const skills = document.querySelector("#skill-list");
    skills?.replaceChildren(...["linked", "self-reported", "listed"].map((level) => {
      const group = ledger.filter((s) => s.level === level);
      if (!group.length) return null;
      return el("div", { class: "skill-group" },
        el("h3", {}, levelBadge(level), ` ${group.length}`),
        el("p", { class: "chips" }, group.map((s) => el("a", { class: `chip level-${level}`, href: s.evidence.length ? `#${s.evidence[0]}` : "#skills", title: s.evidence.length ? `Shown in ${s.evidence.length} entr${s.evidence.length === 1 ? "y" : "ies"}` : "Only in the skills list", text: s.name }))));
    }).filter(Boolean));
    const linkedCount = items.filter((i) => i.level === "linked").length;
    set("#evidence-count", `${linkedCount} of ${items.length} entries link to public work.`);
  }

  /**
   * Wire the fit panel and the email button to the same operations the agent calls.
   */
  bind() {
    document.querySelector("#fit-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = this.showFit(document.querySelector("#fit-job").value);
      const note = document.querySelector("#fit-note");
      if (note) note.textContent = result.ok === false ? result.reason : "";
    });
    const contact = document.querySelector("#contact-button");
    if (contact) {
      if (!this.resume.basics?.email) contact.hidden = true;
      contact.addEventListener("click", () => {
        window.location.href = `mailto:${encodeURIComponent(this.resume.basics.email)}`;
      });
    }
  }
}

/**
 * Loads resume.json once and keeps the page object for the page and the agent.
 */
export class App {
  static page = null;
  static #loading = null;

  /**
   * Wait for the page object.
   *
   * :return: A promise of the ProfilePage.
   */
  static ready() {
    if (!App.#loading) {
      App.#loading = App.load();
    }
    return App.#loading;
  }

  /**
   * Fetch resume.json, render it and bind the page's controls.
   *
   * :return: A promise of the ProfilePage.
   */
  static async load() {
    const base = new URL("./", import.meta.url).href;
    const response = await fetch(new URL("resume.json", base));
    if (!response.ok) throw new Error(`resume.json answered ${response.status}`);
    const page = new ProfilePage(await response.json(), base);
    App.page = page;
    if (typeof document !== "undefined" && document.querySelector("#name")) {
      page.render();
      page.bind();
    }
    return page;
  }
}

if (typeof window !== "undefined") {
  App.ready().catch((error) => {
    console.error("Could not load resume.json", error);
    const n = document.querySelector("#summary");
    if (n) n.textContent = "This profile could not load its résumé file.";
  });
}
