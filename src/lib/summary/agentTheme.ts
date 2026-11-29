// =============================================================
// Per-agent look of the visa-run Summary sheet
// =============================================================
// The sheet for everyone, and อาเต่า's, keep the office colour (orange for
// Chiang Saen). An agent listed here gets their own colours and frame, so the
// picture sent to each agent is told apart at a glance. Add an agent = add a row.
export type AgentTheme = { accent: string; bg: string; header: string; emoji: string; frame: string };

const THEMES: { match: RegExp; theme: AgentTheme }[] = [
  {
    match: /หนูนา|NUNA/i,
    theme: {
      accent: "#8b5cf6",                                                   // violet
      bg: "linear-gradient(135deg,#ede9fe,#fdf4ff 45%,#fbcfe8)",          // lavender → pink
      header: "linear-gradient(120deg,#8b5cf6,#c084fc 55%,#f472b6)",
      emoji: "🌸",
      frame: "5px solid #c4b5fd",
    },
  },
];

export function runAgentTheme(agent: string): AgentTheme | null {
  if (!agent) return null;
  return THEMES.find((t) => t.match.test(agent))?.theme ?? null;
}
