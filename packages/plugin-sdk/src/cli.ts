#!/usr/bin/env node
/**
 * Outil des auteurs de plugins.
 * Usage :
 *   mire-plugin validate <dossier> [--official]
 *   mire-plugin i18n init <code> [--dir <dossier>] [--id <identifiant>] [--name <nom>] [--reference <en.json>]
 *   mire-plugin i18n check [<dossier>] [--official] [--reference <en.json>]
 * --official : validation pour le dépôt officiel (préfixe `mire.` permis, textes français obligatoires).
 * Code de sortie : 0 si tout va bien, 1 s'il y a un problème, 2 pour une commande mal écrite.
 */
import { checkLanguagePacks, initLanguagePack, readReference } from './i18n-tools.ts';
import { validatePluginDir } from './validate-dir.ts';

const USAGE = [
  'Usage :',
  '  mire-plugin validate <dossier> [--official]',
  '  mire-plugin i18n init <code> [--dir <dossier>] [--id <identifiant>] [--name <nom>] [--reference <en.json>]',
  '  mire-plugin i18n check [<dossier>] [--official] [--reference <en.json>]',
].join('\n');

const VALUED = ['--dir', '--id', '--name', '--reference'];

/** Arguments : positionnels, options à valeur (`--dir x`) et options simples (`--official`) ; `null` si mal écrits. */
function parse(argv: string[]): { args: string[]; values: Record<string, string>; flags: string[] } | null {
  const args: string[] = [];
  const values: Record<string, string> = {};
  const flags: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (VALUED.includes(a)) {
      const v = argv[++i];
      if (v === undefined) return null;
      values[a.slice(2)] = v;
    } else if (a === '--official') flags.push(a);
    else if (a.startsWith('--')) return null;
    else args.push(a);
  }
  return { args, values, flags };
}

async function validate(dir: string, official: boolean): Promise<number> {
  const result = await validatePluginDir(dir, { official });
  if (result.ok) {
    console.log(`${dir} : plugin valide.`);
    return 0;
  }
  for (const i of result.issues) console.error(`${i.path || '(manifeste)'} [${i.code}] ${i.message}`);
  console.error(`${dir} : ${result.issues.length} problème(s).`);
  return 1;
}

async function i18nCheck(dir: string, official: boolean, reference?: string): Promise<number> {
  const r = await checkLanguagePacks(dir, await readReference(reference), { official });
  for (const w of r.warnings) console.warn(`avertissement : ${w}`);
  for (const e of r.errors) console.error(e);
  for (const c of r.coverage)
    console.log(
      `${c.code} : ${c.translated} textes traduits sur ${c.total} (${Math.floor((c.translated * 100) / (c.total || 1))} %) ; les autres s'afficheront en anglais.`,
    );
  console.log(r.ok ? `${dir} : pack de langue valide.` : `${dir} : ${r.errors.length} problème(s).`);
  return r.ok ? 0 : 1;
}

async function main(argv: string[]): Promise<number> {
  const p = parse(argv);
  if (!p) return usage();
  const { args, values, flags } = p;
  const official = flags.includes('--official');
  if (args[0] === 'validate' && args.length === 2 && !Object.keys(values).length) return validate(args[1]!, official);
  if (args[0] === 'i18n' && args[1] === 'check' && args.length <= 3 && !values.dir && !values.id && !values.name)
    return i18nCheck(args[2] ?? '.', official, values.reference);
  if (args[0] === 'i18n' && args[1] === 'init' && args.length === 3 && !official) {
    const dir = await initLanguagePack({ code: args[2]!, dir: values.dir, id: values.id, name: values.name, reference: await readReference(values.reference) });
    console.log(`Pack créé dans ${dir} : traduisez languages/*.json, puis lancez « mire-plugin i18n check ${dir} ».`);
    return 0;
  }
  return usage();
}

function usage(): number {
  console.error(USAGE);
  return 2;
}

process.exitCode = await main(process.argv.slice(2)).catch((err: Error) => {
  console.error(err.message);
  return 1;
});
