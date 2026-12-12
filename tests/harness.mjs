// Shared setup for the site tests: a DOM stand-in for one built site, a fetch that reads
// the built files for file: and local-target URLs, and helpers that run the real runtime
// with a scripted model. Build first: node tools/build.mjs local
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { StubDocument } from "./stubs/stub_document.mjs";
import { StubOption } from "./stubs/stub_option.mjs";
import { StubElement } from "./stubs/stub_element.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DIST = path.join(ROOT, "dist", "local");
const CONFIG = JSON.parse(await readFile(path.join(ROOT, "candid.config.json"), "utf8"));

/**
 * The local-target URL of a site, as the build wrote it.
 *
 * :param site: The site name.
 * :return: Its folder URL, ending in "/".
 */
export function siteUrl(site) {
  return `${CONFIG.targets.local.origins[site]}/${site}/`;
}

/**
 * Map a URL of the local target, or a file: URL in dist, to its built file.
 *
 * :param url: The URL.
 * :return: The file path, or null when the URL is not one of ours.
 */
function fileFor(url) {
  const u = new URL(String(url));
  if (u.protocol === "file:") return fileURLToPath(u);
  for (const [site, origin] of Object.entries(CONFIG.targets.local.origins)) {
    if (u.origin === origin && u.pathname.startsWith(`/${site}/`)) return path.join(DIST, decodeURIComponent(u.pathname));
  }
  return null;
}

/**
 * A fetch that serves the built files, as tools/serve.mjs would, and refuses every
 * other address, so no test reaches the network.
 */
export async function localFetch(url) {
  const file = fileFor(url);
  if (!file || !existsSync(file)) return new Response("Not found", { status: 404 });
  const body = await readFile(file);
  const type = file.endsWith(".json") ? "application/json" : "text/plain";
  return new Response(body, { status: 200, headers: { "Content-Type": type } });
}

/**
 * Give a built site's page a DOM stand-in and the browser globals its scripts use.
 *
 * :param site: The site name.
 * :param selectors: Selectors the page searches beyond ids, each with its elements.
 * :return: The site's folder path and URL.
 */
export async function setUpPage(site, selectors = {}) {
  const dir = path.join(DIST, site);
  if (!existsSync(path.join(dir, "index.html"))) throw new Error(`Build first: node tools/build.mjs local (no ${dir}).`);
  const url = siteUrl(site);
  const doc = StubDocument.fromHtml(await readFile(path.join(dir, "index.html"), "utf8"), url);
  StubElement.prototype.closest ??= function closest() { return null; };
  StubElement.prototype.toggleAttribute ??= function toggleAttribute(name, force) {
    if (force) this.setAttribute(name, ""); else this.removeAttribute(name);
  };
  StubElement.prototype.querySelectorAll ??= function querySelectorAll() { return []; };
  const create = doc.createElement.bind(doc);
  // candid-ui.js sets a CSS variable with style.setProperty.
  doc.createElement = (tag) => {
    const element = create(tag);
    element.style.setProperty = (name, value) => { element.style[name] = value; };
    return element;
  };
  doc.createTextNode = (text) => {
    const node = create("#text");
    node.textContent = String(text);
    return node;
  };
  doc.createDocumentFragment = () => create("#fragment");
  doc.URL = url;
  for (const [selector, elements] of Object.entries(selectors)) doc.provide(selector, elements);
  globalThis.document = doc;
  globalThis.Option = StubOption;
  globalThis.Node = StubElement;
  globalThis.fetch = localFetch;
  return { dir, url, dirUrl: pathToFileURL(`${dir}/`).href };
}
