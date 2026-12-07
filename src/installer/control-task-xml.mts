import type { ControlServiceDefinition } from "./control-service.mts";

export function controlTaskXml(definition: ControlServiceDefinition, marker: string, maintenance?: string): string {
  const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const username = process.env.USERNAME ?? process.env.USER;
  if (!username) throw new Error("Could not identify the interactive Windows user for Agentkit Control.");
  const user = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${username}` : username;
  const triggers = maintenance === undefined ? "<LogonTrigger><Enabled>true</Enabled></LogonTrigger>" : "";
  const recovery = maintenance === undefined ? "<RestartOnFailure><Interval>PT1M</Interval><Count>10</Count></RestartOnFailure>" : "";
  const argumentsText = maintenance ?? `"${definition.launcher}" --service`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n`
    + `<RegistrationInfo><Description>${xml(marker)}</Description></RegistrationInfo>\n`
    + `<Triggers>${triggers}</Triggers>\n`
    + `<Principals><Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>\n`
    + `<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><ExecutionTimeLimit>PT0S</ExecutionTimeLimit>${recovery}<Enabled>true</Enabled><StartWhenAvailable>true</StartWhenAvailable></Settings>\n`
    + `<Actions Context="Author"><Exec><Command>${xml(definition.program)}</Command><Arguments>${xml(argumentsText).replaceAll('"', "&quot;")}</Arguments></Exec></Actions>\n</Task>\n`;
}
