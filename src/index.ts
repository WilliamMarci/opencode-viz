import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Plugin, Skill } from "@opencode/plugin";
import { CHAT_SYSTEM_PROMPT } from "./chat-prompt.ts";

export const PLUGIN_ID = "opencode.visualize";
export const CHAT_AGENT_ID = "chat";
export const VIZ_SKILL_ID = "viz";
export const PLOT_SKILL_ID = "plot";
export const MINISVG_SKILL_ID = "minisvg";

function loadSkill(id: string): { path: string; content: string } {
  const file = new URL(`./skills/${id}/SKILL.md`, import.meta.url);
  return { path: fileURLToPath(file), content: readFileSync(file, "utf8") };
}

const VIZ_SKILL = loadSkill(VIZ_SKILL_ID);
const PLOT_SKILL = loadSkill(PLOT_SKILL_ID);
const MINISVG_SKILL = loadSkill(MINISVG_SKILL_ID);
const VIZ_SKILL_DESCRIPTION =
  "Core reference for Chat's viz fenced JSON blocks: composition, bar, sparkline, matrix and timeline components, styles, fill and limits. " +
  "Load when emitting a viz block or when you need core fields. Load `plot` for coordinate plots and `minisvg` before writing SVG.";
const PLOT_SKILL_DESCRIPTION =
  "Detailed `plot` component reference for Chat's viz blocks: line, scatter, function, histogram, box and vertical bar plots, scales, ranges, error bars, refs, annotations and examples. " +
  "Load when emitting a plot with custom fields or non-default kinds.";
const MINISVG_SKILL_DESCRIPTION =
  "MiniSVG subset and sketch reference for Chat's viz blocks: wireframe style, semantic colours, labels, viewBox sizing, file workflow, allowed elements and attributes. " +
  "Load before writing an SVG sketch.";

/**
 * Server part: register the Chat primary agent and its on-demand viz reference skill.
 *
 * Chat's system prompt is a generic chat-assistant base plus compact visual
 * routing rules. The detailed viz field reference lives in the `viz` skill so
 * simple chat turns do not carry the full schema. File edits require approval
 * (`edit: ask`), while Shell remains available for computation and temporary
 * SVG generation.
 */
export default Plugin.define({
  id: PLUGIN_ID,
  async setup(ctx) {
    const agentRegistration = await ctx.agent.transform((editor) => {
      editor.update(CHAT_AGENT_ID, (agent) => {
        agent.name = "Chat" as typeof agent.name;
        agent.description = "General chat assistant with terminal-native visual answers";
        agent.mode = "primary";
        agent.color = "#9ece6a";
        agent.system = CHAT_SYSTEM_PROMPT;

        const permissions = agent.permissions;
        if (!permissions.some((rule) => rule.action === "question" && rule.resource === "*")) {
          permissions.push({ action: "question", resource: "*", effect: "allow" });
        }
        const editRule = permissions.find((rule) => rule.action === "edit" && rule.resource === "*");
        if (editRule) editRule.effect = "ask";
        else permissions.push({ action: "edit", resource: "*", effect: "ask" });
      });
    });

    const skillRegistration = await ctx.skill.transform((editor) => {
      for (const [id, name, description, skill] of [
        [VIZ_SKILL_ID, "Viz", VIZ_SKILL_DESCRIPTION, VIZ_SKILL],
        [PLOT_SKILL_ID, "Plot", PLOT_SKILL_DESCRIPTION, PLOT_SKILL],
        [MINISVG_SKILL_ID, "MiniSVG", MINISVG_SKILL_DESCRIPTION, MINISVG_SKILL],
      ] as const) {
        editor.add({
          id: Skill.ID.make(id),
          name: Skill.Name.make(name),
          description,
          autoinvoke: true,
          path: Skill.Info.fields.path.make(skill.path),
          content: skill.content,
        });
      }
    });

    return async () => {
      await Promise.all([agentRegistration.dispose(), skillRegistration.dispose()]);
    };
  },
});
