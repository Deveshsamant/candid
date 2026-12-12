// Candid UI helpers shared by the candidate page, the desk and the kit. Everything from a
// résumé goes on the page with textContent, never as HTML.
import * as Core from "./candid-core.js";

/**
 * Build a DOM element with attributes and children.
 *
 * :param tag: The tag name.
 * :param attrs: Attributes; "text" sets textContent and "class" sets className.
 * :param children: Child nodes or strings.
 * :return: The element.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") node.textContent = String(value);
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/**
 * A link that opens a résumé URL safely, or plain text when the URL is not public.
 *
 * :param url: The URL from resume.json.
 * :param label: The link text.
 * :return: An anchor or a span.
 */
export function safeLink(url, label) {
  if (!Core.isPublicLink(url)) return el("span", { text: label });
  return el("a", { href: url, rel: "noopener noreferrer", target: "_blank", text: label });
}

/**
 * The words and style for an evidence level.
 */
export const LEVELS = {
  linked: { label: "Linked", title: "Backed by a public link you can open" },
  "self-reported": { label: "Self-reported", title: "In a role or project, with no public link" },
  listed: { label: "Listed only", title: "Only in the skills list, with no role or project behind it" },
  missing: { label: "Not found", title: "Nothing in the résumé shows this" },
};

/**
 * A badge for an evidence level.
 *
 * :param level: linked, self-reported, listed or missing.
 * :return: A span.
 */
export function levelBadge(level) {
  const info = LEVELS[level] || LEVELS.missing;
  return el("span", { class: `badge level-${level}`, title: info.title, text: info.label });
}

/**
 * A round score badge, filled in proportion to the score.
 *
 * :param score: 0 to 100.
 * :return: A div.
 */
export function scoreRing(score) {
  const ring = el("div", { class: "score", role: "img", "aria-label": `Fit score ${score} out of 100` }, el("span", { text: score }));
  ring.style.setProperty("--score", String(score));
  return ring;
}

/**
 * Render a fit result: the score, the requirement table and the notes.
 *
 * :param fit: The result of Core.checkFit().
 * :return: A document fragment.
 */
export function renderFit(fit) {
  const frag = document.createDocumentFragment();
  const head = el("div", { class: "fit-head" },
    scoreRing(fit.score),
    el("div", {},
      el("p", { class: "fit-title", text: fit.job.title || "Job description" }),
      el("p", { text: `${fit.summary.requiredLinked + fit.summary.requiredSelfReported} of ${fit.summary.required} required skills shown in work or projects, ${fit.summary.requiredListedOnly} only listed, ${fit.summary.requiredMissing} not found. ${fit.summary.niceToHaveMet} of ${fit.summary.niceToHave} nice-to-haves.` }),
      el("p", { class: "muted", text: fit.experience.note })));
  frag.append(head);
  if (!fit.requirements.length) {
    frag.append(el("p", { text: "No skills from Candid's vocabulary were found in this job text. Paste the full description, with its requirements." }));
    return frag;
  }
  const rows = fit.requirements.map((req) => el("tr", {},
    el("th", { scope: "row", text: req.skill }),
    el("td", { text: req.importance }),
    el("td", {}, levelBadge(req.status)),
    el("td", {}, req.evidence.length
      ? el("ul", { class: "plain" }, req.evidence.slice(0, 3).map((ev) => el("li", {}, ev.url ? safeLink(ev.url, ev.title) : ev.title, ev.org ? ` · ${ev.org}` : "")))
      : el("span", { class: "muted", text: req.status === "listed" ? "Skills list only" : "—" }))));
  frag.append(el("div", { class: "table-wrap" }, el("table", { class: "fit-table" },
    el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Skill" }), el("th", { scope: "col", text: "Job asks" }), el("th", { scope: "col", text: "Evidence" }), el("th", { scope: "col", text: "Where" }))),
    el("tbody", {}, rows))));
  frag.append(el("p", { class: "method", text: fit.method }));
  return frag;
}

