// Registers the Candid Kit page's operations with the agent runtime.
// The agent helps a visitor turn their own résumé into a JSON Resume. It writes only to
// the page's résumé box; the visitor downloads the site themselves.
import { App } from "./kit.js";

/**
 * Describes the kit's operations as actions the agents can call.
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
        name: "get_draft",
        description: "Read the résumé box: its JSON text (cut at 12,000 characters), whether it is a valid résumé, the errors and warnings, how many skills have linked, self-reported or only listed evidence, and any text written for AI readers. Call it before advising on the résumé or changing it.",
        effect: "read",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: async () => App.ready().getDraft(),
      },
      {
        name: "put_resume_json",
        description: "Replace the résumé box with a complete JSON Resume document (https://jsonresume.org/schema) and check it. Use only facts the visitor gave you, in their words. Never invent links, dates, employers, numbers or skills, and never add phone numbers or street addresses. Returns the check, or ok false with the reason when nothing changed.",
        effect: "write",
        inputSchema: {
          type: "object", additionalProperties: false, required: ["resume_json"],
          properties: { resume_json: { type: "string", minLength: 20, maxLength: 60000, description: "The whole JSON Resume document as JSON text." } },
        },
        execute: async (args) => App.ready().putResume(args.resume_json),
      },
      {
        name: "preview_fit",
        description: "Check the résumé in the box against a job description with Candid's open scoring code, as a recruiter's desk would, and show the result on the page. Returns the score, each requirement's evidence level and the gaps.",
        effect: "write",
        inputSchema: {
          type: "object", additionalProperties: false, required: ["job_description"],
          properties: { job_description: { type: "string", minLength: 40, maxLength: 12000, description: "The job description text, with its requirements." } },
        },
        execute: async (args) => App.ready().previewFit(args.job_description),
      },
    ];
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
export const definitions = SiteActions.definitions;
