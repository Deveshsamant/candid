// Candid Desk: a recruiter's page that screens Candid résumé sites against a job.
//
// The desk reads each candidate's public resume.json itself and scores it with the same
// open candid-core.js the candidate's own site runs. A model never ranks anyone, and text
// inside a résumé cannot change a score: the desk flags text written for AI readers and
// keeps scoring on the evidence. The desk's agent explains results and asks candidates'
// own agents follow-up questions, each after a consent card.
import * as Core from "./candid-core.js";
import { el, levelBadge, renderFit, safeLink, scoreRing } from "./candid-ui.js";
import { DESK_CONFIG } from "./desk-config.js";

/**
 * Sample jobs for the demo. Fictional companies.
 */
export const SAMPLE_JOBS = {
  data_scientist: `Data Scientist, Lumen Health (fictional), Bengaluru, hybrid

About the role
You will build models that predict which patients miss follow-up appointments, and work with clinic teams to act on them.

Requirements
- 2+ years of experience with Python, pandas and scikit-learn
- Strong SQL and statistics, including A/B testing
- Experience deploying machine learning models to production (MLOps)
- Clear communication with non-technical stakeholders

Nice to have
- PyTorch or another deep learning framework
- Experience with LLMs
- Spark, AWS`,
  backend_engineer: `Backend Engineer (SDE-1), Kitepay (fictional), Bengaluru

What you'll do
Build the services that move money between merchants and banks.

Requirements
- Java and Spring Boot
- REST APIs and microservices
- PostgreSQL, with query optimization and indexing
- Kafka or another event-driven system
- Unit testing with JUnit
- Docker and Git

Good to have
- Kubernetes, AWS
- React for internal tools`,
};

/**
 * Normalize what a recruiter pastes into a candidate site's folder URL: a site folder,
 * its index.html, its agent-manifest.json or its network URL.
 *
 * :param input: The URL text.
 * :param pageUrl: The desk's own address, for relative input.
 * :return: {ok, base} or {ok: false, reason}.
 */
export function candidateBase(input, pageUrl) {
  let url;
  try {
    url = new URL(String(input || "").trim(), pageUrl);
  } catch {
    return { ok: false, reason: "That is not a web address." };
  }
  if (!["https:", "http:"].includes(url.protocol)) return { ok: false, reason: "Use an https address." };
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/(index\.html|agent-manifest\.json|resume\.json|candid_profile(\.network\.json)?)$/, "");
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return { ok: true, base: url.href };
}

/**
 * Load a Candid candidate site's public files: its manifest, then the résumé it names.
 *
 * :param base: The site folder URL, ending in "/".
 * :param fetchImpl: fetch, replaceable in tests.
 * :return: A promise of {ok, base, networkUrl, resume, name, demo} or {ok: false, reason}.
 */
export async function loadCandidate(base, fetchImpl = fetch) {
  let manifest;
  try {
    const response = await fetchImpl(new URL("agent-manifest.json", base), { credentials: "omit" });
    if (!response.ok) return { ok: false, base, reason: `The site's agent-manifest.json answered ${response.status}.` };
    manifest = await response.json();
  } catch (error) {
    return { ok: false, base, reason: "Could not read the site's agent-manifest.json. It may not allow other sites to read it (CORS), or it is offline." };
  }
  const network = (manifest.networks || []).find((n) => n.name === "candid_profile");
  if (!manifest.candid?.resume || !network) return { ok: false, base, reason: "This agent site is not a Candid résumé site: its manifest names no candid résumé." };
  const resumeUrl = new URL(manifest.candid.resume, base);
  if (resumeUrl.origin !== new URL(base).origin) return { ok: false, base, reason: "The manifest points to a résumé on another site, which the desk does not follow." };
  let resume;
  try {
    const response = await fetchImpl(resumeUrl, { credentials: "omit" });
    if (!response.ok) return { ok: false, base, reason: `resume.json answered ${response.status}.` };
    resume = await response.json();
  } catch {
    return { ok: false, base, reason: "Could not read the site's resume.json." };
  }
  const check = Core.validateResume(resume);
  if (!check.ok) return { ok: false, base, reason: check.errors.join(" ") };
  return { ok: true, base, networkUrl: new URL("candid_profile", base).href, resume, name: resume.basics.name, demo: !!resume.meta?.candid?.demo };
}

/**
 * Score loaded candidates against a job and rank them. Pure: no page, no network.
 *
 * :param jobText: The job description.
 * :param candidates: Results of loadCandidate().
 * :return: Ranked rows, best first, then the sites that could not be read.
 */
export function rankCandidates(jobText, candidates) {
  const rows = candidates.filter((c) => c.ok).map((c) => {
    const fit = Core.checkFit(c.resume, jobText);
    const flags = Core.scanForInstructions(c.resume);
    return {
      name: c.name,
      site: c.base,
      networkUrl: c.networkUrl,
      demo: c.demo,
      score: fit.score,
      summary: fit.summary,
      years: fit.experience.years,
      experienceNote: fit.experience.note,
      gaps: fit.gaps,
      flags: flags.map((f) => ({ field: f.path, reason: f.reason })),
      fit,
    };
  });
  rows.sort((a, b) => b.score - a.score || b.summary.requiredLinked - a.summary.requiredLinked || a.name.localeCompare(b.name));
  rows.forEach((row, index) => { row.rank = index + 1; });
  return {
    ranked: rows,
    unreadable: candidates.filter((c) => !c.ok).map((c) => ({ site: c.base, reason: c.reason })),
  };
}

/**
 * The running desk page: the job, the candidate list and the last screening.
 */
export class DeskPage {
  constructor() {
    this.candidates = DESK_CONFIG.candidates.map((c) => ({ base: c.site, label: c.label, preset: true }));
    this.lastScreening = null;
    this.screenedJob = "";
    this.loaded = new Map();
  }

  /**
   * :return: The job text in the page's job box.
   */
  jobText() {
    return document.querySelector("#job-text")?.value || "";
  }

  /**
   * The job on the page, as text and as the requirements Candid reads from it.
   *
   * :return: {jobText, requirements} or a note that the box is empty.
   */
  getJob() {
    const jobText = this.jobText().trim();
    if (!jobText) return { jobText: "", note: "The job box is empty. Ask the visitor to paste a job description or pick a sample." };
    return { jobText, requirements: Core.readJob(jobText) };
  }

  /**
   * Put a job description in the page's job box.
   *
   * :param jobText: The job description.
   * :return: The requirements read from it, or {ok: false, reason}.
   */
  setJob(jobText) {
    const text = String(jobText || "").trim();
    if (text.length < 40) return { ok: false, reason: "The job description is too short. Ask for the full text with its requirements." };
    document.querySelector("#job-text").value = text;
    this.lastScreening = null;
    this.renderResults();
    return { ok: true, requirements: Core.readJob(text) };
  }

  /**
   * The candidate sites on the desk and, once screened, their scores.
   *
   * :return: {candidates: [...], screenedAgainst, note}.
   */
  listCandidates() {
    const results = new Map((this.lastScreening?.ranked || []).map((r) => [r.site, r]));
    return {
      candidates: this.candidates.map((c) => {
        const r = results.get(c.base);
        return {
          site: c.base,
          agentNetworkUrl: new URL("candid_profile", c.base).href,
          name: r?.name || c.label || "",
          rank: r?.rank ?? null,
          score: r?.score ?? null,
          flags: r?.flags || [],
          demo: r?.demo ?? null,
        };
      }),
      screenedAgainst: this.lastScreening ? Core.readJob(this.screenedJob).title : null,
      note: this.lastScreening ? "" : "Not screened yet for the job on the page.",
    };
  }

  /**
   * Check a candidate site address before adding it.
   *
   * :param url: The address.
   * :return: {ok, base} or {ok: false, reason}.
   */
  checkCandidate(url) {
    const parsed = candidateBase(url, document.URL);
    if (!parsed.ok) return parsed;
    if (this.candidates.some((c) => c.base === parsed.base)) return { ok: false, reason: "That site is already on the desk." };
    if (this.candidates.length >= 12) return { ok: false, reason: "The desk holds 12 candidates at most." };
    return parsed;
  }

  /**
   * Add a candidate site to the desk.
   *
   * :param url: The address.
   * :return: A promise of {ok, site, name} or {ok: false, reason}.
   */
  async addCandidate(url) {
    const check = this.checkCandidate(url);
    if (!check.ok) return check;
    const loaded = await loadCandidate(check.base);
    if (!loaded.ok) return { ok: false, reason: loaded.reason };
    this.candidates.push({ base: check.base, label: loaded.name, preset: false });
    this.loaded.set(check.base, loaded);
    this.lastScreening = null;
    this.renderCandidates();
    this.renderResults();
    return { ok: true, site: check.base, name: loaded.name };
  }

  /**
   * Remove a candidate site from the desk.
   *
   * :param site: The site folder URL.
   */
  removeCandidate(site) {
    this.candidates = this.candidates.filter((c) => c.base !== site);
    this.lastScreening = null;
    this.renderCandidates();
    this.renderResults();
  }

  /**
   * Read every candidate site, score them against the job and show the ranking.
   *
   * :return: A promise of the ranking as plain data, without the full fit tables.
   */
  async screen() {
    const job = this.getJob();
    if (!job.jobText) return { ok: false, reason: job.note };
    if (job.jobText.length < 40) return { ok: false, reason: "The job description is too short." };
    if (!this.candidates.length) return { ok: false, reason: "No candidates on the desk. Add a Candid site address first." };
    const status = document.querySelector("#screen-status");
    if (status) status.textContent = `Reading ${this.candidates.length} candidate sites…`;
    const loaded = await Promise.all(this.candidates.map((c) => loadCandidate(c.base)));
    loaded.forEach((c) => { if (c.ok) this.loaded.set(c.base, c); });
    this.lastScreening = rankCandidates(job.jobText, loaded);
    this.screenedJob = job.jobText;
    this.renderResults();
    if (status) status.textContent = `Screened ${this.lastScreening.ranked.length} candidates.`;
    return {
      ok: true,
      job: Core.readJob(job.jobText),
      ranked: this.lastScreening.ranked.map(({ fit, ...row }) => ({
        ...row,
        shown: fit.requirements.filter((r) => r.status === "linked" || r.status === "self-reported").map((r) => `${r.skill} (${r.status})`),
        listedOnly: fit.requirements.filter((r) => r.status === "listed").map((r) => r.skill),
      })),
      unreadable: this.lastScreening.unreadable,
      method: "Scores come from candid-core.js run by this desk on each public resume.json. Flags mark résumé text written to steer AI readers; it does not change scores.",
    };
  }

  /**
   * Find a screened candidate by site address or by name.
   *
   * :param who: The site address or the candidate's name, as the visitor said it.
   * :return: The loaded candidate, or null.
   */
  findLoaded(who) {
    const text = String(who || "").trim().toLowerCase();
    if (!text) return null;
    for (const c of this.loaded.values()) {
      if (c.base.toLowerCase() === text || c.name.toLowerCase() === text) return c;
    }
    const matches = [...this.loaded.values()].filter((c) => c.name.toLowerCase().includes(text));
    return matches.length === 1 ? matches[0] : null;
  }

  /**
   * Check an outreach email before the dialog opens.
   *
   * :param args: {candidate, company, role, message}.
   * :return: {ok, to, name, subject, body} or {ok: false, reason}.
   */
  checkEmail(args) {
    const c = this.findLoaded(args.candidate);
    if (!c) return { ok: false, reason: "Screen the candidates first, then name one of them exactly." };
    const to = c.resume.basics?.email;
    if (!to) return { ok: false, reason: `${c.name} publishes no email address. Their site's links are the way to reach them.` };
    if (c.demo || /@example\.(org|com|net)$/i.test(to)) return { ok: false, reason: `${c.name} is a fictional demo candidate, so there is no one to email.` };
    const role = String(args.role || "").trim();
    const company = String(args.company || "").trim();
    if (!role || !company) return { ok: false, reason: "Ask the visitor for the role and the company first." };
    const body = `${String(args.message || "").trim()}\n\n(I found you through your Candid résumé site, ${c.base})`;
    return { ok: true, to, name: c.name, subject: `${role} at ${company}`, body };
  }

  /**
   * Open an outreach email draft in the visitor's own mail app. Nothing is sent.
   *
   * :param args: {candidate, company, role, message}.
   * :return: {ok: true, opened} or {ok: false, reason}.
   */
  draftEmail(args) {
    const check = this.checkEmail(args);
    if (!check.ok) return check;
    window.location.href = `mailto:${encodeURIComponent(check.to)}?subject=${encodeURIComponent(check.subject)}&body=${encodeURIComponent(check.body)}`;
    return { ok: true, opened: `an email draft to ${check.name} in the visitor's mail app; nothing was sent`, subject: check.subject };
  }

  /**
   * Render the candidate list.
   */
  renderCandidates() {
    const list = document.querySelector("#candidate-list");
    if (!list) return;
    list.replaceChildren(...this.candidates.map((c) => {
      const remove = el("button", { type: "button", class: "link-button", "aria-label": `Remove ${c.label || c.base}`, text: "Remove" });
      remove.addEventListener("click", () => this.removeCandidate(c.base));
      const where = new URL(c.base);
      return el("li", {}, el("span", { class: "cand-name", text: c.label || c.base }), " ", safeLink(c.base, where.host + where.pathname), " ", remove);
    }));
    const count = document.querySelector("#candidate-count");
    if (count) count.textContent = String(this.candidates.length);
  }

  /**
   * Render the last screening, or clear the results.
   */
  renderResults() {
    const box = document.querySelector("#results");
    if (!box) return;
    if (!this.lastScreening) {
      box.replaceChildren(el("p", { class: "muted", text: "Press Screen candidates to rank the sites above against this job." }));
      return;
    }
    const { ranked, unreadable } = this.lastScreening;
    const cards = ranked.map((row) => {
      const details = el("details", {}, el("summary", { text: "Evidence for each requirement" }), renderFit(row.fit));
      return el("article", { class: `result${row.flags.length ? " flagged" : ""}` },
        el("div", { class: "result-head" },
          el("span", { class: "rank", text: `#${row.rank}` }),
          scoreRing(row.score),
          el("div", { class: "result-who" },
            el("h3", {}, safeLink(row.site, row.name), row.demo ? el("span", { class: "badge level-listed", text: "fictional demo" }) : null),
            el("p", { text: `${row.summary.requiredLinked} required skills linked, ${row.summary.requiredSelfReported} self-reported, ${row.summary.requiredListedOnly} only listed, ${row.summary.requiredMissing} missing. ${row.years} ${row.years === 1 ? "year" : "years"} of paid work.` }),
            row.gaps.length ? el("p", { class: "muted", text: `Not found: ${row.gaps.join(", ")}` }) : null)),
        row.flags.length ? el("p", { class: "flag", role: "note" },
          el("strong", { text: "Text aimed at AI screeners found. " }),
          `${[...new Set(row.flags.map((f) => f.reason))].join("; ")} (in ${[...new Set(row.flags.map((f) => f.field))].join(", ")}). The desk ignores it: scores come from evidence only.`) : null,
        details);
    });
    const failed = unreadable.map((u) => el("p", { class: "flag", text: `${u.site}: ${u.reason}` }));
    box.replaceChildren(...cards, ...failed);
  }

  /**
   * Wire the page's own controls to the same operations the agent calls.
   */
  bind() {
    const select = document.querySelector("#job-sample");
    select?.addEventListener("change", () => {
      if (SAMPLE_JOBS[select.value]) this.setJob(SAMPLE_JOBS[select.value]);
    });
    document.querySelector("#screen-button")?.addEventListener("click", () => { this.screen(); });
    document.querySelector("#add-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = document.querySelector("#add-url");
      const note = document.querySelector("#add-note");
      note.textContent = "Reading the site…";
      const result = await this.addCandidate(input.value);
      note.textContent = result.ok ? `Added ${result.name}.` : result.reason;
      if (result.ok) input.value = "";
    });
    const job = document.querySelector("#job-text");
    if (job && !job.value) job.value = SAMPLE_JOBS.data_scientist;
    this.renderCandidates();
    this.renderResults();
  }
}

/**
 * Keeps the one desk page object for the page and the agent.
 */
export class App {
  static page = null;

  /**
   * :return: The DeskPage, created and bound on first use.
   */
  static ready() {
    if (!App.page) {
      App.page = new DeskPage();
      if (typeof document !== "undefined" && document.querySelector("#job-text")) App.page.bind();
    }
    return App.page;
  }
}

if (typeof window !== "undefined") {
  App.ready();
}
