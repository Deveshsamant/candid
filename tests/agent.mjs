// Runs a built site's real agent network with a scripted model, as the browser would.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ScriptedModel } from "./stubs/scripted_model.mjs";

/**
 * Load a built site's runtime, network and actions.
 *
 * :param dir: The site's build folder.
 * :param url: The site's URL in the local target.
 * :param networkName: The network's name.
 * :return: Helpers to run the front agent and call actions.
 */
export async function loadAgentSite(dir, url, networkName) {
  const at = (file) => pathToFileURL(path.join(dir, file)).href;
  const { ActionRegistry } = await import(at("runtime/actions.js"));
  const { AgentNetwork, validateNetwork } = await import(at("runtime/kernel.js"));
  const { buildToolTable, runAgent } = await import(at("runtime/runner.js"));
  const { TraceBus } = await import(at("runtime/trace.js"));
  const config = JSON.parse(await readFile(path.join(dir, `${networkName}.network.json`), "utf8"));
  const manifest = JSON.parse(await readFile(path.join(dir, "agent-manifest.json"), "utf8"));
  const network = new AgentNetwork(config, networkName);
  const base = new URL(url).origin;
  const registry = new ActionRegistry();
  const { registerActions } = await import(at("site-actions.js"));
  await registerActions({ register: registry.register.bind(registry, { base, network: networkName }) });

  const context = (model, confirm) => ({
    network, manifest, actions: registry, baseOrigin: base, displayOrigin: new URL(base).host,
    trace: new TraceBus(), isTop: true, frontMan: network.findFrontMan(), history: [], llm: model,
    confirmWebsiteActions: confirm,
  });

  return {
    config, manifest, network, registry, validateNetwork,
    /**
     * The tool names the front agent is offered.
     */
    async toolNames() {
      const spec = network.getAgentSpec(network.findFrontMan());
      const table = await buildToolTable(context(new ScriptedModel([]), async () => false), spec, [], null);
      return [...table.toolByName.keys()];
    },
    /**
     * Run the front agent on one visitor message with a scripted model.
     *
     * :param steps: The model's script.
     * :param confirm: Answers confirmation requests; default declines.
     * :return: {answer, model, tool results}.
     */
    async run(steps, message = "test", confirm = async () => false) {
      const model = new ScriptedModel(steps);
      const answer = await runAgent(context(model, confirm), network.findFrontMan(), message, null, []);
      const results = model.calls.slice(1).map((call) => call.messages.filter((m) => m.role === "tool").at(-1)?.content);
      return { answer, model, results };
    },
  };
}
