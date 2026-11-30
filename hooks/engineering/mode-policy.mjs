const levels = {
    lite: "Call out a smaller option when there is a meaningful tradeoff.",
    full: "",
    ultra: "Question unnecessary scope before implementing.",
    off: "",
};
export function isEngineeringMode(level) {
    return typeof level === "string" && Object.hasOwn(levels, level);
}
export function modeContext(level, rules, prose = "") {
    if (level === "off")
        return ["Agentkit engineering mode: off. Stop applying the previously injected mode.", prose]
            .filter(Boolean).join("\n");
    const selected = isEngineeringMode(level) ? level : "full";
    return [`Agentkit engineering mode: ${selected}.`, rules, levels[selected], prose].filter(Boolean).join("\n");
}
