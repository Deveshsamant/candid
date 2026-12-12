// Registers the Candid Desk page's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every score comes from desk.js running candid-core.js on each candidate's public
// resume.json. The model reads and explains results; it never ranks anyone itself.
import { App } from "./desk.js";

const JOB_TEXT = {
  type: "string", minLength: 40, maxLength: 12000,
  description: "The job description text, with its requirements, as the visitor gave it.",
};

/**
 * Describes the desk's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of SiteActions.definitions()) actions.register(definition);
  }

  /**
   * :return: Every action definition, in the order the manifest lists them.
   */
  static definitions() {
    return [
      {
        name: "get_job",
        description: "Read the job description in the desk's job box and the requirements Candid reads from it: title, required skills, nice-to-have skills and years asked for. Call it before screening or explaining a ranking.",
        effect: "read",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: async () => App.ready().getJob(),
      },
      {
        name: "set_job",
        description: "Put a job description in the desk's job box, replacing what is there, and return the requirements Candid reads from it. Call it when the visitor pastes or describes a job. It clears the last ranking.",
        effect: "write",
        inputSchema: { type: "object", additionalProperties: false, required: ["job_description"], properties: { job_description: JOB_TEXT } },
        execute: async (args) => App.ready().setJob(args.job_description),
      },
      {
        name: "list_candidates",
        description: "List the candidate sites on the desk: each site's address, its agent network URL, the candidate's name and, after screening, their rank, score, whether they are a fictional demo, and flags for résumé text aimed at AI screeners. Use the site address as the candidate's link.",
        effect: "read",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: async () => App.ready().listCandidates(),
      },
      {
        name: "screen_candidates",
        description: "Read every candidate site's public résumé, score each against the job in the job box with Candid's open scoring code, and show the ranking on the page. Returns each candidate's rank, score, required skills shown with their evidence level, skills only listed, gaps, years of paid work and flags. Scores come from code: report them as they are.",
        effect: "write",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: async () => App.ready().screen(),
      },
      {
        name: "add_candidate",
        description: "Add a candidate's Candid résumé site to the desk by its address, after checking that it publishes a Candid résumé. Only add an address the visitor gave you.",
        effect: "write",
        inputSchema: {
          type: "object", additionalProperties: false, required: ["site_url"],
          properties: { site_url: { type: "string", minLength: 8, maxLength: 400, description: "The candidate site's address, exactly as the visitor gave it." } },
        },
        execute: async (args) => App.ready().addCandidate(args.site_url),
      },
      {
        name: "draft_email_to_candidate",
        description: "Open an outreach email draft to one screened candidate in the visitor's own mail app. Ask the visitor for the role, the company and what they want to say first. The browser asks the visitor to confirm, and nothing is sent: the visitor sends it from their mail app. Fictional demo candidates have no email.",
        effect: "irreversible",
        inputSchema: {
          type: "object", additionalProperties: false, required: ["candidate", "company", "role", "message"],
          properties: {
            candidate: { type: "string", minLength: 2, maxLength: 400, description: "The candidate's name or site address, from list_candidates." },
            company: { type: "string", minLength: 1, maxLength: 80, description: "The hiring company the visitor named." },
            role: { type: "string", minLength: 1, maxLength: 100, description: "The role the visitor named." },
            message: { type: "string", minLength: 1, maxLength: 1200, description: "The message, in the visitor's words or as they approved it." },
          },
        },
        execute: async (args) => App.ready().draftEmail(args),
      },
    ];
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
export const definitions = SiteActions.definitions;
