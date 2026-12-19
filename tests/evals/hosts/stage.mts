interface HostLayout {
  id: string;
  skillsDirectory: string;
  rulesFile: string;
}

import { createHash } from 'node:crypto';
import { readFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

function copyFiles(source: string, destination: string) {
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const input = join(source, entry.name);
    const output = join(destination, entry.name);
    if (entry.isDirectory()) copyFiles(input, output);
    else if (entry.isFile()) {
      mkdirSync(dirname(output), { recursive: true });
      copyFileSync(input, output);
    } else throw new Error(`Unsupported skill file type: ${input}`);
  }
}

export function stageBundle(source: string, workspace: string, host: HostLayout, variant: string, targetSkill: string) {
  if (!['installed', 'absent'].includes(variant) || !/^[a-z0-9-]+$/.test(targetSkill)) {
    throw new Error('Invalid comparison variant or target skill');
  }
  const { skillsDirectory, rulesFile } = host;
  const destinationRoot = join(workspace, skillsDirectory);
  rmSync(destinationRoot, { recursive: true, force: true });
  mkdirSync(destinationRoot, { recursive: true });
  rmSync(join(workspace, rulesFile), { force: true });
  const skills = join(source, 'skills');
  const directories: [string, string][] = readdirSync(skills, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => [name, join(skills, name)]);
  directories.push(['vault', join(source, 'features', 'obsidian', 'vault')]);
  const staged = [];
  for (const [name, directory] of directories) {
    const skillFile = join(directory, 'SKILL.md');
    if (!existsSync(skillFile) || !lstatSync(skillFile).isFile()) continue;
    if (variant === 'absent' && name === targetSkill) continue;
    copyFiles(directory, join(destinationRoot, name));
    staged.push(name);
  }
  const rules = join(source, 'instructions', 'global.md');
  mkdirSync(workspace, { recursive: true });
  if (existsSync(rules)) copyFileSync(rules, join(workspace, rulesFile));
  return verifyBundle(workspace, host, variant, targetSkill, staged);
}

export function verifyBundle(workspace: string, host: HostLayout, variant: string, targetSkill: string, staged: string[] = []) {
  const root = join(workspace, host.skillsDirectory);
  const target = join(root, targetSkill);
  const targetAvailable = existsSync(join(target, 'SKILL.md'));
  const siblings = readdirSync(root, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory() && entry.name !== targetSkill && existsSync(join(root, entry.name, 'SKILL.md')))
    .map(({ name }) => name).sort();
  const valid = variant === 'installed' ? targetAvailable : !targetAvailable;
  const siblingHash = createHash('sha256').update(JSON.stringify(
    siblings.map(name => [name, hashDirectory(join(root, name))]))).digest('hex');
  return { host: host.id, variant, targetSkill, targetAvailable, siblingHash, siblings, staged: [...staged].sort(), valid };
}

export function hashDirectory(directory: string) {
  const digest = createHash('sha256');
  for (const file of readdirSync(directory, { recursive: true, encoding: 'utf8' }).sort()) {
    const path = join(directory, file);
    if (!lstatSync(path).isFile()) continue;
    digest.update(file.replaceAll('\\', '/')).update('\0').update(createHash('sha256').update(readFileSync(path)).digest());
  }
  return digest.digest('hex');
}
