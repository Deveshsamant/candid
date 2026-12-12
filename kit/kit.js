// Candid Kit: turn a JSON Resume into a Candid résumé site you can host for free.
//
// Everything runs in the visitor's browser. The page checks the résumé with the same
// candid-core.js that every Candid site and desk runs, previews what a desk will see,
// and downloads a ready site as a zip: the generic candidate site from ./template/ plus
// this resume.json. Nothing is uploaded anywhere.
import * as Core from "./candid-core.js";
import { el, levelBadge, renderFit } from "./candid-ui.js";
import { makeZip } from "./zip.js";

const SAMPLE_JOB = `Software Engineer
Requirements
- Python or Java
- SQL and REST APIs
- Git and Docker
Nice to have
- AWS, React`;

const README = `# My Candid résumé site

This folder is a complete website: your résumé (resume.json), a page that shows every
claim with its evidence, and an agent that answers recruiters' questions from it.
It was made with Candid Kit. Nothing in it is secret: every file is public once hosted.

## Publish it for free

GitHub Pages:
1. Create a new public repository on GitHub, for example "candid".
2. Upload every file and folder in this folder (keep .nojekyll).
3. In the repository's Settings > Pages, choose "Deploy from a branch", branch main, folder / (root).
4. Your site appears at https://<your-user-name>.github.io/<repository>/ after a minute.

Cloudflare Pages or Netlify also work: drag this folder onto their "deploy" page.
The _headers file there lets recruiters' desks read your résumé.

## Keep it up to date

Edit resume.json (it follows https://jsonresume.org/schema) and upload it again.
Add a "url" to each project, certificate or role you can link: linked evidence counts most.

## Share it

Give recruiters the site's address. Any Candid Desk can add it and screen it against a job,
and any agent website can call its agent at <your site>/candid_profile.
`;

const HEADERS = `/*
  Access-Control-Allow-Origin: *
`;

/**
 * The running kit page: the draft résumé and what the checks say about it.
 */
export class KitPage {
  /**
   * :return: The text in the résumé box.
   */
  text() {
    return document.querySelector("#resume-json")?.value || "";
  }

  /**
   * Parse and check the draft résumé.
   *
   * :return: {ok, resume, errors, warnings, ...summary}, or {ok: false, errors} when the
   *   text is not JSON.
   */
  check() {
    const text = this.text().trim();
    if (!text) return { ok: false, errors: ["The résumé box is empty."], warnings: [] };
    let resume;
    try {
      resume = JSON.parse(text);
    } catch (error) {
      return { ok: false, errors: [`This is not valid JSON: ${error.message}`], warnings: [] };
    }
    const result = Core.validateResume(resume);
    const ledger = Core.skillLedger(resume);
    const items = Core.evidenceItems(resume);
    return {
      ...result,
      resume,
      name: resume.basics?.name || "",
      evidence: { linked: items.filter((i) => i.level === "linked").length, selfReported: items.filter((i) => i.level === "self-reported").length },
      skills: {
        linked: ledger.filter((s) => s.level === "linked").length,
        selfReported: ledger.filter((s) => s.level === "self-reported").length,
        listedOnly: ledger.filter((s) => s.level === "listed").length,
        listedOnlyNames: ledger.filter((s) => s.level === "listed").map((s) => s.name).slice(0, 20),
      },
      flags: Core.scanForInstructions(resume).map((f) => ({ field: f.path, reason: f.reason })),
    };
  }

  /**
   * The draft as the agent sees it: the check, without the whole résumé.
   *
   * :return: The check result, with the JSON text when it is short.
   */
  getDraft() {
    const { resume, ...result } = this.check();
    const text = this.text();
    return { ...result, length: text.length, json: text.length <= 12000 ? text : `${text.slice(0, 12000)}…`, sections: resume ? Object.keys(resume) : [] };
  }

  /**
   * Replace the draft with new JSON Resume text, then check it.
   *
   * :param json: The JSON text.
   * :return: The check result, or {ok: false, reason} when the text is not a résumé.
   */
  putResume(json) {
    let resume;
    try {
      resume = JSON.parse(String(json || ""));
    } catch (error) {
      return { ok: false, reason: `That is not valid JSON: ${error.message}. Nothing changed.` };
    }
    const result = Core.validateResume(resume);
    if (!result.ok) return { ok: false, reason: `Nothing changed: ${result.errors.join(" ")}` };
    document.querySelector("#resume-json").value = JSON.stringify(resume, null, 2);
    this.render();
    const { resume: _drop, ...summary } = this.check();
    return summary;
  }

  /**
   * Check the draft against a job, as a desk would.
   *
   * :param jobText: A job description.
   * :return: The fit result, or {ok: false, reason}.
   */
  previewFit(jobText) {
    const draft = this.check();
    if (!draft.resume || !draft.ok) return { ok: false, reason: `Fix the résumé first: ${draft.errors.join(" ")}` };
    const fit = Core.checkFit(draft.resume, jobText || SAMPLE_JOB);
    const box = document.querySelector("#kit-fit");
    if (box) { box.replaceChildren(renderFit(fit)); box.hidden = false; }
    return fit;
  }

  /**
   * Show the check result on the page.
   */
  render() {
    const result = this.check();
    const box = document.querySelector("#kit-check");
    if (!box) return result;
    const parts = [];
    if (result.errors.length) parts.push(el("div", { class: "flag" }, el("strong", { text: "Fix before you download: " }), result.errors.join(" ")));
    if (result.resume) {
      parts.push(el("p", { class: "kit-name", text: result.name || "No name yet" }));
      parts.push(el("p", {},
        levelBadge("linked"), ` ${result.skills.linked} skills  `,
        levelBadge("self-reported"), ` ${result.skills.selfReported}  `,
        levelBadge("listed"), ` ${result.skills.listedOnly}`));
      parts.push(el("p", { class: "muted", text: `${result.evidence.linked} entries with a public link, ${result.evidence.selfReported} without.` }));
    }
    if (result.warnings.length) parts.push(el("ul", { class: "warnings" }, result.warnings.map((w) => el("li", { text: w }))));
    if (result.ok && !result.warnings.length) parts.push(el("p", { class: "ok", text: "Looks good. Download your site below." }));
    box.replaceChildren(...parts);
    document.querySelector("#download-button").disabled = !result.ok;
    return result;
  }

  /**
   * Build the site zip from ./template/ and the draft résumé.
   *
   * :param fetchImpl: fetch, replaceable in tests.
   * :return: A promise of {ok, bytes, files} or {ok: false, reason}.
   */
  async buildZip(fetchImpl = fetch) {
    const draft = this.check();
    if (!draft.ok) return { ok: false, reason: draft.errors.join(" ") };
    const base = new URL("./template/", import.meta.url);
    const list = await (await fetchImpl(new URL("../template-files.json", base))).json();
    const files = [];
    for (const name of list) {
      const response = await fetchImpl(new URL(name, base));
      if (!response.ok) return { ok: false, reason: `Could not read template file ${name}.` };
      files.push({ name: `candid-site/${name}`, data: new Uint8Array(await response.arrayBuffer()) });
    }
    files.push({ name: "candid-site/resume.json", data: `${JSON.stringify(draft.resume, null, 2)}\n` });
    files.push({ name: "candid-site/README.md", data: README });
    files.push({ name: "candid-site/_headers", data: HEADERS });
    files.push({ name: "candid-site/.nojekyll", data: "" });
    return { ok: true, bytes: makeZip(files), files: files.length };
  }

  /**
   * Download the site zip.
   */
  async download() {
    const note = document.querySelector("#download-note");
    note.textContent = "Building your site…";
    const result = await this.buildZip();
    if (!result.ok) { note.textContent = result.reason; return; }
    const link = el("a", { href: URL.createObjectURL(new Blob([result.bytes], { type: "application/zip" })), download: "candid-site.zip" });
    document.body.append(link);
    link.click();
    link.remove();
    note.textContent = `Downloaded candid-site.zip (${result.files} files, ${Math.round(result.bytes.length / 1024)} KB). Its README says how to publish it for free.`;
  }

  /**
   * Wire the page's controls.
   */
  bind() {
    const area = document.querySelector("#resume-json");
    area?.addEventListener("input", () => this.render());
    document.querySelector("#example-button")?.addEventListener("click", async () => {
      const response = await fetch(new URL("./example-resume.json", import.meta.url));
      area.value = await response.text();
      this.render();
    });
    document.querySelector("#file-input")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (file.size > 500000) { document.querySelector("#kit-check").textContent = "That file is larger than 500 KB; a résumé JSON is much smaller."; return; }
      area.value = await file.text();
      this.render();
    });
    document.querySelector("#fit-preview-button")?.addEventListener("click", () => {
      const job = document.querySelector("#kit-job").value.trim();
      this.previewFit(job.length >= 40 ? job : SAMPLE_JOB);
    });
    document.querySelector("#download-button")?.addEventListener("click", () => this.download());
    this.render();
  }
}

/**
 * Keeps the one kit page object for the page and the agent.
 */
export class App {
  static page = null;

  /**
   * :return: The KitPage, created and bound on first use.
   */
  static ready() {
    if (!App.page) {
      App.page = new KitPage();
      if (typeof document !== "undefined" && document.querySelector("#resume-json")) App.page.bind();
    }
    return App.page;
  }
}

if (typeof window !== "undefined") App.ready();
