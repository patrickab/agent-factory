/**
 * One-time script: removes the retired `extensions` key from every stored repository settings file
 * (`<agentDir()>/factory/repos/*.yaml`), keeping all other keys. Files without the key stay untouched.
 * Runs once at the deploy of the pi-slots wave; the supervisor then deletes it in a commit.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { agentDir } from "../src/settings.ts";
import { writeAtomic } from "../src/util.ts";

const reposDirectory = join(agentDir(), "factory", "repos");
let rewrittenCount = 0;

for (const fileName of (await readdir(reposDirectory)).filter((name) => name.endsWith(".yaml"))) {
  const path = join(reposDirectory, fileName);
  const settings = Bun.YAML.parse(await Bun.file(path).text()) as Record<string, unknown>;
  if (!settings || !("extensions" in settings)) continue;
  delete settings.extensions;
  await writeAtomic(path, `${Bun.YAML.stringify(settings, null, 2).trimEnd()}\n`);
  console.log(path);
  rewrittenCount++;
}
console.log(`rewritten: ${rewrittenCount}`);
