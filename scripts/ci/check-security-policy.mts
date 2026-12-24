// SECURITY.md must name a place where a report can really be made (KOTOBA-997).
// The policy once sent reporters to a repository that answered 404.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type Status = (url: string) => Promise<number>;

const OWN = "https://github.com/kotoba-lang/kotoba";
const REPORT = `${OWN}/security/advisories/new`;

export function repositories(policy: string): string[] {
  const found = policy.matchAll(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)/g);
  return [...new Set([...found].map(([, owner, repo]) => `https://github.com/${owner}/${repo}`))];
}

export async function problems(policy: string, status: Status): Promise<string[]> {
  const out: string[] = [];
  const forms = [...policy.matchAll(/https:\/\/github\.com\/[^\s)]*\/security\/advisories\/new/g)].map(([url]) => url);
  if (!forms.includes(REPORT)) out.push(`no link to ${REPORT}`);
  for (const url of new Set(forms)) if (url !== REPORT) out.push(`reports are sent to another repository: ${url}`);
  for (const heading of ["## Response times", "## Supported versions"]) {
    if (!policy.split("\n").includes(heading)) out.push(`section missing: ${heading}`);
  }
  for (const url of repositories(policy)) {
    const code = await status(url);
    if (code !== 200) out.push(`${url} answered ${code}, not 200`);
  }
  return out;
}

async function liveStatus(url: string): Promise<number> {
  let code = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((done) => setTimeout(done, 2000 * attempt));
    try {
      code = (await fetch(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(15_000) })).status;
    } catch {
      code = 0;
    }
    if (code !== 0 && code !== 429 && code < 500) break;
  }
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = await problems(readFileSync(new URL("../../SECURITY.md", import.meta.url), "utf8"), liveStatus);
  for (const line of found) console.error(line);
  if (found.length > 0) process.exit(1);
  console.log("security policy ok");
}
