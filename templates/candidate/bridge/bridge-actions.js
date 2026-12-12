// The reads this candidate site shares with every other agent site, through its action
// bridge. They return only what the public profile page shows, so they are shared with
// "*": a recruiter's desk anywhere on the web can ask for evidence and a fit check.
// The frame has no page, so each read loads resume.json and runs candid-core.js.
import * as Core from "../candid-core.js";

/**
 * Shares the candidate's public reads with the agent sites that call this network.
 */
class BridgeActions {
  /**
   * Every site on the web: these reads return only the public profile.
   */
  static EVERY_SITE = ["*"];

  static #resume = null;

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.share({
      name: "get_profile",
      description: "Read the candidate's public profile: name, headline, summary, location, links, years of paid work, roles, education, the roles and places they are open to, when they can start, their strongest skills with evidence levels, and what they do not publish. Call it first in a turn that needs any fact about the candidate.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => Core.profile(await BridgeActions.resume()),
    }));
    actions.register(BridgeActions.share({
      name: "find_evidence",
      description: "Find the work entries, projects, certificates and education that show a skill or kind of work, strongest first, each with its dates, its evidence level (linked = public link, self-reported = in a role or project with no link) and its link. listedOnly names skills the résumé lists with nothing behind them. Call it before saying whether the candidate has done something.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: { query: { type: "string", minLength: 2, maxLength: 300, description: "The skill or kind of work, such as \"Kafka\" or \"fine-tuning LLMs\"." } },
      },
      execute: async (args) => Core.findEvidence(await BridgeActions.resume(), args.query),
    }));
    actions.register(BridgeActions.share({
      name: "check_fit",
      description: "Check the candidate against a job description with Candid's open scoring code: each required and nice-to-have skill gets linked, self-reported, listed or missing, with the evidence behind it, plus a score from 0 to 100 and a note on years of experience. Pass the job text as given. The score comes from code; report it, never change it.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["job_description"],
        properties: { job_description: { type: "string", minLength: 40, maxLength: 12000, description: "The job description text, with its requirements." } },
      },
      execute: async (args) => Core.checkFit(await BridgeActions.resume(), args.job_description),
    }));
  }

  /**
   * Add the fields every shared read has.
   *
   * :param definition: name, description, inputSchema and execute.
   * :return: The action definition.
   */
  static share(definition) {
    return { ...definition, effect: "read", availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE };
  }

  /**
   * Load the site's resume.json once.
   *
   * :return: A promise of the parsed résumé.
   */
  static async resume() {
    if (!BridgeActions.#resume) {
      const response = await fetch(new URL("../resume.json", import.meta.url));
      if (!response.ok) throw new Error(`resume.json answered ${response.status}`);
      BridgeActions.#resume = await response.json();
    }
    return BridgeActions.#resume;
  }
}

export const registerActions = BridgeActions.registerActions;
