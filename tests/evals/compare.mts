import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compareTrials, comparisonPlan, type ComparableTrial } from './comparison.mts';

const args = process.argv.slice(2);
if (args[0] === '--plan') {
  const [, caseList, hostList, repeatText] = args;
  const plan = comparisonPlan(caseList?.split(',').filter(Boolean), hostList?.split(',').filter(Boolean), Number(repeatText));
  process.stdout.write(JSON.stringify(plan, null, 2) + '\n');
} else {
  if (!args.length) throw new Error('Usage: node compare.mts <results.json> [additional-results.json ...]');
  const read = (path: string) => {
    const file = resolve(path);
    const data = JSON.parse(readFileSync(file, 'utf8')) as { trials?: ComparableTrial[]; metadata?: { variants?: string[] } };
    if (!Array.isArray(data.trials)) throw new Error(`No normalized trials in ${file}`);
    return { ...data, trials: data.trials };
  };
  const inputs = args.map(read);
  const variants = inputs[0]?.metadata?.variants ?? ['installed', 'absent'];
  const result = compareTrials(inputs.flatMap(({ trials }) => trials), variants);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}
