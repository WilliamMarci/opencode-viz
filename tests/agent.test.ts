import { describe, expect, it } from "vitest";
import plugin, { CHAT_AGENT_ID, MINISVG_SKILL_ID, PLOT_SKILL_ID, VIZ_SKILL_ID } from "../src/index.ts";
import { CHAT_SYSTEM_PROMPT } from "../src/chat-prompt.ts";

function defaultChat() {
  return {
    name: "chat",
    description: "",
    mode: "primary",
    color: "",
    system: "",
    permissions: [
      { action: "*", resource: "*", effect: "allow" },
      { action: "read", resource: "*.env", effect: "ask" },
      { action: "read", resource: "*.env.*", effect: "ask" },
      { action: "read", resource: "*.env.example", effect: "allow" },
      { action: "browser", resource: "*", effect: "deny" },
      { action: "skill", resource: "browser", effect: "deny" },
    ] as Array<{ action: string; resource: string; effect: string }>,
  };
}

async function runSetup(chat: ReturnType<typeof defaultChat>) {
  const addedSkills: Array<Record<string, unknown>> = [];
  let disposed = 0;
  const ctx = {
    agent: {
      transform: async (callback: (editor: { update: (id: string, update: (agent: typeof chat) => void) => void }) => void) => {
        callback({
          update: (id, update) => {
            expect(id).toBe(CHAT_AGENT_ID);
            update(chat);
          },
        });
        return { dispose: async () => { disposed += 1; } };
      },
    },
    skill: {
      transform: async (callback: (editor: { add: (skill: Record<string, unknown>) => void }) => void) => {
        callback({ add: (skill) => { addedSkills.push(skill); } });
        return { dispose: async () => { disposed += 1; } };
      },
    },
  };
  const cleanup = await plugin.setup(ctx as never);
  return { addedSkills, disposed: () => disposed, cleanup };
}

describe("plugin registration", () => {
  it("registers Chat with edit: ask, question allow and split viz skills", async () => {
    const chat = defaultChat();
    const { addedSkills, disposed, cleanup } = await runSetup(chat);

    expect(chat.name).toBe("Chat");
    expect(chat.system).toBe(CHAT_SYSTEM_PROMPT);
    expect(chat.permissions).toContainEqual({ action: "question", resource: "*", effect: "allow" });
    expect(chat.permissions).toContainEqual({ action: "edit", resource: "*", effect: "ask" });

    expect(addedSkills.map((skill) => skill.id)).toEqual([VIZ_SKILL_ID, PLOT_SKILL_ID, MINISVG_SKILL_ID]);
    expect(addedSkills.map((skill) => skill.name)).toEqual(["Viz", "Plot", "MiniSVG"]);
    for (const skill of addedSkills) expect(skill.autoinvoke).toBe(true);
    expect(String(addedSkills[0].path)).toMatch(/skills\/viz\/SKILL\.md$/);
    expect(String(addedSkills[0].content)).toContain("Viz block reference");
    expect(String(addedSkills[0].content)).toContain("Load the `plot` skill");
    expect(String(addedSkills[1].path)).toMatch(/skills\/plot\/SKILL\.md$/);
    expect(String(addedSkills[1].content)).toContain("Plot reference");
    expect(String(addedSkills[2].path)).toMatch(/skills\/minisvg\/SKILL\.md$/);
    expect(String(addedSkills[2].content)).toContain("MiniSVG reference");

    await cleanup?.();
    expect(disposed()).toBe(2);
  });

  it("does not duplicate permission rules when the transform runs again", async () => {
    const chat = defaultChat();
    await runSetup(chat);
    await runSetup(chat);

    expect(chat.permissions.filter((rule) => rule.action === "question")).toHaveLength(1);
    expect(chat.permissions.filter((rule) => rule.action === "edit")).toHaveLength(1);
    expect(chat.permissions.find((rule) => rule.action === "edit")?.effect).toBe("ask");
  });
});
