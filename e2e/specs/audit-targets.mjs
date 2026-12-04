// Not a check: the audit of controls under 44px on a phone. It writes e2e/shots/audit-targets.md and prints the total.
// Kept out of the default list in run.mjs; ask for it by name (node e2e/run.mjs audit-targets).
import { audit } from '../audit-targets.mjs';
const [base, shots] = process.argv.slice(2);
const { total, all } = await audit(base, shots);
for (const r of [...all].sort((a, b) => b.list.length - a.list.length).slice(0, 12)) console.log(`${r.list.length}\t${r.where}`);
console.log(`PASS audit finished: ${total} short controls on ${all.length} pages and dialogs (see e2e/shots/audit-targets.md)`);
