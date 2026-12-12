# Candid: résumés that answer back, with evidence

AI screening rewards keyword lists, and people now hide instructions for AI inside their
résumés. Candid is a small open agentic web for hiring that makes evidence count instead:

- **Candidate sites.** Each job seeker publishes their own static site from a
  [JSON Resume](https://jsonresume.org/schema). Every skill is marked **linked** (a public
  link anyone can open), **self-reported** (inside a role or project) or **listed only**.
  An agent answers recruiters' questions from the résumé, with the evidence and link for
  each claim, checks fit for a job, and opens an email draft the visitor confirms. Any
  agent website can call it at `<site>/candid_profile`.
- **Candid Desk.** A recruiter pastes a job and the addresses of candidates' sites. The
  desk reads each public `resume.json` and ranks them with the same open scoring code
  each candidate's site runs. Text aimed at AI screeners is flagged and changes nothing.
  The desk's agent explains the ranking and asks each candidate's own agent follow-up
  questions, after the recruiter agrees on a consent card.
- **Candid Kit.** A job seeker pastes their résumé; the kit's agent writes the JSON Resume
  using only their words, shows what a desk will see, and the page downloads a ready site
  to host free on GitHub Pages, Cloudflare Pages or Netlify.

Live: https://deveshsamant.github.io/candid/

## Why it stays honest

- Scores come from code, not a model: [`core/candid-core.js`](core/candid-core.js), about
  650 lines anyone can read. Agents explain results; they never rank people.
- Evidence weights: linked 1, self-reported 0.75, listed only 0.35. Nice-to-have skills
  count half. Years of experience are reported, never scored.
- Every résumé field and every partner reply is treated as data. Prompt-injection text is
  detected (`scanForInstructions`) and shown as a flag.
- No salary, age, caste, religion, health, phone or address is published or guessed.
- Static files, the visitor's own AI key (BYOK), no accounts, no tracking.

## How it is built

Candid follows the [Open Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web)
and uses its agentify-website skill and nsDeploy browser runtime, vendored in
`vendor/agentify-website/`. Each site has an `agent-manifest.json`, a Neuro SAN network
(`*.hocon`, built to `*.network.json` by the skill's `build_network.mjs`), the browser
runtime with a BYOK chat, and its page operations exposed as `website_*` tools with read,
write or irreversible effects. Candidate sites share three public reads through their
action bridge; the desk lists every candidate's network as a partner tool.

```
core/            candid-core.js (scoring, evidence, injection scan), candid-ui.js
templates/       the generic candidate site (page, actions, bridge, network)
profiles/        resume.json for each published candidate
desk/            Candid Desk (page, actions, network template)
kit/             Candid Kit (page, actions, network, zip writer)
site/            the home page
tools/           build.mjs (assembles dist/<target>/), serve.mjs (local multi-port server)
tests/           node --test suites with the real runtime and a scripted model
```

## Run it

Node 22 or newer, no dependencies.

```
npm test                 # builds dist/local and runs every test
node tools/serve.mjs     # serves each site on its own port, so calls cross origins
```

Open http://localhost:8080/. The agents need an AI key: in a site's AI model settings,
choose a provider such as OpenRouter or Google AI Studio and paste your own key. Screening,
fit checks and the kit work without a key.

`node tools/build.mjs pages` builds the GitHub Pages target; the workflow in
`.github/workflows/pages.yml` publishes it on every push to `main`.

## Add yourself

Use the Kit, or copy `profiles/asha/` to `profiles/<you>/`, edit `resume.json`, add a
site entry to `candid.config.json` and rebuild.

## License

Apache License 2.0. See LICENSE and NOTICE.
