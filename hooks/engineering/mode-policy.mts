const levels = {
  lite: "Call out a smaller option when there is a meaningful tradeoff.",
  full: "",
  ultra: "Question unnecessary scope before implementing.",
  off: "",
} as const;
export type EngineeringMode = keyof typeof levels;

export function isEngineeringMode(level: unknown): level is EngineeringMode {
  return typeof level === "string" && Object.hasOwn(levels, level);
}

export function modeContext(level: string, rules: string, prose = ""): string {
  if (level === "off") return ["Agentkit engineering mode: off. Stop applying the previously injected mode.", prose]
    .filter(Boolean).join("\n");
  const selected = isEngineeringMode(level) ? level : "full";
  return [`Agentkit engineering mode: ${selected}.`, rules, levels[selected], prose].filter(Boolean).join("\n");
}
