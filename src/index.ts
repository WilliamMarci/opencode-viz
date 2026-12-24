import { Plugin } from "@opencode/plugin";
import { CHAT_SYSTEM_PROMPT } from "./chat-prompt.ts";

export const PLUGIN_ID = "opencode.visualize";
export const CHAT_AGENT_ID = "chat";

/**
 * Server part: register the Chat primary agent.
 *
 * Its system prompt is a generic chat-assistant base (DeepSeek-Chat-style,
 * stripped of all provider/model references) with our visual instructions
 * appended. It inherits the session's selected model and default permissions,
 * so it works with any available model and can use Shell to compute real data.
 */
export default Plugin.define({
  id: PLUGIN_ID,
  async setup(ctx) {
    const registration = await ctx.agent.transform((editor) => {
      editor.update(CHAT_AGENT_ID, (agent) => {
        agent.name = "Chat" as typeof agent.name;
        agent.description = "General chat assistant with terminal-native visual answers";
        agent.mode = "primary";
        agent.color = "#9ece6a";
        agent.system = CHAT_SYSTEM_PROMPT;
      });
    });
    return async () => {
      await registration.dispose();
    };
  },
});
