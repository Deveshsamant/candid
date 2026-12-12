// Build every Candid site for one target into dist/<target>/.
//
// Usage: node tools/build.mjs [local|pages] [--check]
//
// Each site goes to dist/<target>/<site>/ with the browser runtime, the shared Candid code
// and its agent network, built and checked by the agentify-website skill's
// build_network.mjs. The "local" target gives each site its own port, so the desk calls
// candidates across origins as it would on the web. The "pages" target puts every site
// under one GitHub Pages address.
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL = path.join(ROOT, "vendor", "agentify-website");
const SHARED = [
  ["core/candid-core.js", "candid-core.js"],
  ["core/candid-ui.js", "candid-ui.js"],
  ["templates/candidate/styles.css", "styles.css"],
];

/**
 * Builds the Candid sites of one target.
 */
class CandidBuild {
  /**
   * :param config: The parsed candid.config.json.
   * :param target: The target name.
   */
  constructor(config, target) {
    if (!config.targets[target]) throw new Error(`Unknown target "${target}". Use one of: ${Object.keys(config.targets).join(", ")}.`);
    this.config = config;
    this.target = target;
    this.out = path.join(ROOT, "dist", target);
    this.problems = [];
  }

  /**
   * The public folder URL of a site in this target, ending in "/".
   *
   * :param site: The site name.
   * :return: The URL.
   */
  siteUrl(site) {
    const t = this.config.targets[this.target];
    if (t.origins) return `${t.origins[site]}/${site}/`;
    return new URL(`${site}/`, t.home).href;
  }

  /**
   * :param site: The site name.
   * :return: The site's origin.
   */
  siteOrigin(site) {
    return new URL(this.siteUrl(site)).origin;
  }

  /**
   * Build every site, the home page and the hosting files.
   */
  async run() {
    await rm(this.out, { recursive: true, force: true });
    await mkdir(this.out, { recursive: true });
    for (const [site, spec] of Object.entries(this.config.sites)) {
      if (spec.type === "kit" && !existsSync(path.join(ROOT, "kit", "index.html"))) continue;
      await this.buildSite(site, spec);
    }
    await this.buildHome();
    await writeFile(path.join(this.out, ".nojekyll"), "");
    const urls = Object.fromEntries(Object.keys(this.config.sites).map((s) => [s, this.siteUrl(s)]));
    await writeFile(path.join(this.out, "sites.json"), `${JSON.stringify({ target: this.target, home: this.config.targets[this.target].home, sites: urls }, null, 2)}\n`);
  }

  /**
   * Assemble one site folder and build its network.
   *
   * :param site: The site name.
   * :param spec: The site's entry in candid.config.json.
   */
  async buildSite(site, spec) {
    const dir = path.join(this.out, site);
    const source = { candidate: "templates/candidate", desk: "desk", kit: "kit" }[spec.type];
    await cp(path.join(ROOT, source), dir, { recursive: true });
    for (const [from, to] of SHARED) {
      if (!existsSync(path.join(dir, to))) await cp(path.join(ROOT, from), path.join(dir, to));
    }
    await cp(path.join(SKILL, "runtime"), path.join(dir, "runtime"), { recursive: true });
    let hocon;
    if (spec.type === "kit") {
      await this.buildKit(dir);
      hocon = path.join(dir, "candid_kit.hocon");
    } else if (spec.type === "candidate") {
      await cp(path.join(ROOT, spec.profile, "resume.json"), path.join(dir, "resume.json"));
      hocon = path.join(dir, "candid_profile.hocon");
    } else {
      hocon = await this.prepareDesk(dir, spec);
    }
    this.network(site, hocon, path.join(dir, "agent-manifest.json"));
  }

  /**
   * Fill the desk's candidate list, partner tools, consent labels and allowed peers.
   *
   * :param dir: The desk's build folder.
   * :param spec: The desk's entry in candid.config.json.
   * :return: The path of the filled HOCON file.
   */
  async prepareDesk(dir, spec) {
    const candidates = [];
    for (const name of spec.candidates) {
      const resume = JSON.parse(await readFile(path.join(ROOT, this.config.sites[name].profile, "resume.json"), "utf8"));
      const demo = resume.meta?.candid?.demo ? " (fictional demo)" : "";
      candidates.push({ site: this.siteUrl(name), label: `${resume.basics.name}${demo}`, network: `${this.siteUrl(name)}candid_profile` });
    }
    await writeFile(path.join(dir, "desk-config.js"), `// Written by tools/build.mjs for the "${this.target}" target.\nexport const DESK_CONFIG = ${JSON.stringify({ target: this.target, candidates: candidates.map(({ site, label }) => ({ site, label })) }, null, 2)};\n`);
    const hoconPath = path.join(dir, "candid_desk.hocon");
    let hocon = await readFile(hoconPath, "utf8");
    const labels = candidates.map((c) => `        ${JSON.stringify(c.network)}: ${JSON.stringify(c.label)}`).join(",\n");
    hocon = hocon.replace(/^\s*"@@LINK_LABELS@@": ""$/m, labels);
    const toolName = (url) => new URL(url).pathname.replace(/^\//, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+/, "").slice(0, 60);
    hocon = hocon.replace("@@PARTNER_LINES@@", candidates.map((c) => `  - For ${c.label}, ask ${toolName(c.network)}.`).join("\n"));
    hocon = hocon.replace('"@@PARTNERS@@"', candidates.map((c) => JSON.stringify(c.network)).join(", "));
    await writeFile(hoconPath, hocon);
    const manifestPath = path.join(dir, "agent-manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.allowed_peers = [...new Set(spec.candidates.map((n) => this.siteOrigin(n)))];
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    return hoconPath;
  }

  /**
   * Put the generic candidate site into the kit, for the zip it hands out.
   *
   * :param dir: The kit's build folder.
   */
  async buildKit(dir) {
    const template = path.join(dir, "template");
    await cp(path.join(ROOT, "templates/candidate"), template, { recursive: true });
    for (const [from, to] of SHARED) await cp(path.join(ROOT, from), path.join(template, to));
    await cp(path.join(SKILL, "runtime"), path.join(template, "runtime"), { recursive: true });
    await cp(path.join(ROOT, "profiles/asha/resume.json"), path.join(template, "resume.json"));
    this.network("kit template", path.join(template, "candid_profile.hocon"), path.join(template, "agent-manifest.json"));
    await rm(path.join(template, "resume.json"));
    const files = [];
    const walk = async (folder) => {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) await walk(full);
        else files.push(path.relative(template, full).split(path.sep).join("/"));
      }
    };
    await walk(template);
    files.sort();
    await writeFile(path.join(dir, "template-files.json"), `${JSON.stringify(files, null, 2)}\n`);
  }

  /**
   * Run the skill's build_network.mjs on one network and keep any problem it reports.
   *
   * :param site: The site name, for messages.
   * :param hocon: The HOCON file.
   * :param manifest: The site's agent-manifest.json.
   */
  network(site, hocon, manifest) {
    const result = spawnSync(process.execPath, [path.join(SKILL, "scripts", "build_network.mjs"), hocon, "--manifest", manifest], { encoding: "utf8" });
    const output = `${result.stdout}${result.stderr}`.trim();
    const warnings = output.split("\n").filter((line) => /^(WARNING|ERROR)/.test(line.trim()));
    if (result.status !== 0 || warnings.length) this.problems.push(`${site}:\n${output}`);
    console.log(`${result.status === 0 ? "built" : "FAILED"} ${site}${warnings.length ? ` (${warnings.length} warnings)` : ""}`);
  }

  /**
   * Write the home page from site/home.html, with links for this target.
   */
  async buildHome() {
    const file = path.join(ROOT, "site", "home.html");
    if (!existsSync(file)) return;
    let html = await readFile(file, "utf8");
    for (const site of Object.keys(this.config.sites)) html = html.replaceAll(`@@${site.toUpperCase()}@@`, this.siteUrl(site));
    await writeFile(path.join(this.out, "index.html"), html);
    for (const extra of ["home.css"]) {
      if (existsSync(path.join(ROOT, "site", extra))) await cp(path.join(ROOT, "site", extra), path.join(this.out, extra));
    }
    await cp(path.join(ROOT, "templates/candidate/favicon.svg"), path.join(this.out, "favicon.svg"));
    await cp(path.join(ROOT, "templates/candidate/styles.css"), path.join(this.out, "styles.css"));
  }
}

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--")) || "local";
const config = JSON.parse(await readFile(path.join(ROOT, "candid.config.json"), "utf8"));
const build = new CandidBuild(config, target);
await build.run();
if (build.problems.length) {
  console.log(`\n${build.problems.join("\n\n")}`);
  process.exitCode = 1;
} else {
  console.log(`\nAll sites built into dist/${target}/ with no warnings.`);
}
