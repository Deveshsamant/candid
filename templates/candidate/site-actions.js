// Registers the candidate page's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps an operation of the running page (App.page). The rules stay in
// candid-core.js. app.js is imported by the same URL that index.html uses, so there is
// one page state.
import { App } from "./app.js";

/**
 * Describes the candidate page's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.profileAction());
    actions.register(SiteActions.evidenceAction());
    actions.register(SiteActions.fitAction());
    actions.register(SiteActions.showFitAction());
    actions.register(SiteActions.emailAction());
  }

  /**
   * :return: The read of the public profile.
   */
  static profileAction() {
    return {
      name: "get_profile",
      description: "Read the candidate's public profile: name, headline, summary, location, links, years of paid work, roles, education, the roles and places they are open to, when they can start, their strongest skills with evidence levels, and what they do not publish. Call it first in a turn that needs any fact about the candidate.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => (await App.ready()).getProfile(),
    };
  }

  /**
   * :return: The read that finds evidence for a topic.
   */
  static evidenceAction() {
    return {
      name: "find_evidence",
      description: "Find the work entries, projects, certificates and education that show a skill or kind of work, strongest first, each with its dates, its evidence level (linked = public link, self-reported = in a role or project with no link) and its link. listedOnly names skills the résumé lists with nothing behind them. Call it before saying whether the candidate has done something.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 2, maxLength: 300, description: "The skill or kind of work, such as \"Kafka\" or \"fine-tuning LLMs\"." },
        },
      },
      execute: async (args) => (await App.ready()).findEvidence(args.query),
    };
  }

  /**
   * :return: The read that checks a job description.
   */
  static fitAction() {
    return {
      name: "check_fit",
      description: "Check the candidate against a job description with Candid's open scoring code: each required and nice-to-have skill gets linked, self-reported, listed or missing, with the evidence behind it, plus a score from 0 to 100 and a note on years of experience. Pass the job text as the visitor gave it. The score comes from code; report it, never change it.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["job_description"],
        properties: {
          job_description: { type: "string", minLength: 40, maxLength: 12000, description: "The job description text, with its requirements." },
        },
      },
      execute: async (args) => (await App.ready()).checkFit(args.job_description),
    };
  }

  /**
   * :return: The write that shows a fit check in the page's panel.
   */
  static showFitAction() {
    return {
      name: "show_fit_on_page",
      description: "Show a fit check for a job description in the page's \"Check fit for a job\" panel, as a table the visitor can read and open links from. Call it when the visitor gives a job description and wants to see the fit. Returns the score and gaps. It only changes what the panel shows.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["job_description"],
        properties: {
          job_description: { type: "string", minLength: 40, maxLength: 12000, description: "The job description text, with its requirements." },
        },
      },
      execute: async (args) => (await App.ready()).showFit(args.job_description),
    };
  }

  /**
   * :return: The irreversible action that opens an email draft to the candidate.
   */
  static emailAction() {
    return {
      name: "draft_email_to_candidate",
      description: "Open an email draft to the candidate in the visitor's own mail app, about a role. First ask the visitor for the role, the company and what they want to say. The browser asks the visitor to confirm, and nothing is sent: the visitor sends it from their mail app. Never put the visitor's phone number or other personal details in the message.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["company", "role", "message"],
        properties: {
          company: { type: "string", minLength: 1, maxLength: 80, description: "The hiring company the visitor named." },
          role: { type: "string", minLength: 1, maxLength: 100, description: "The role the visitor named." },
          message: { type: "string", minLength: 1, maxLength: 1200, description: "The message, in the visitor's words or as they approved it." },
        },
      },
      execute: async (args) => (await App.ready()).draftEmail(args),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
