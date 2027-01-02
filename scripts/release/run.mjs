// The one program the release jobs on GitHub run (ship.yml, go-live.yml, android-test.yml). docs/release.md says how a
// release goes from start to end. Each command reads its settings from the environment, and says what it found or did in
// plain words on the run's page.
//
//   node scripts/release/run.mjs check-ship     look at everything and change nothing
//   node scripts/release/run.mjs ship-iphone    send the tested iPhone build to Apple
//   node scripts/release/run.mjs ship-android   send the tested Android build to Google
//   node scripts/release/run.mjs check-live     is every part approved?
//   node scripts/release/run.mjs live-iphone    release the approved iPhone version
//   node scripts/release/run.mjs live-notes     write the GitHub release's words to release-notes.md
//   node scripts/release/run.mjs android-test   put a signed bundle on Google's internal test
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { apple as appleFor, appleHeld, appleOut } from './apple.mjs';
import { google as googleFor, googleHeld, googleOut } from './google.mjs';
import { github as githubFor } from './github.mjs';
import { changelogPart, readNotes, wordsFor } from './notes.mjs';
import { Stop } from './net.mjs';

export const APP = 'living.lifeis.app';
export const GATE = 'app-stores';

/** The version numbers written in the code. "read" gives a file's text: from the folder, or from one commit. */
export async function numbersIn(read) {
  const gradle = await read('frontend/android/app/build.gradle');
  const phone = /^\s*versionName\s+"([^"]+)"/m.exec(gradle)?.[1];
  const code = /^\s*versionCode\s+(\d+)/m.exec(gradle)?.[1];
  if (!phone || !code) throw new Stop('versionName or versionCode could not be read from frontend/android/app/build.gradle.');
  const packages = await Promise.all(['core', 'server', 'frontend'].map(async (p) => JSON.parse(await read(`${p}/package.json`)).version));
  if (new Set(packages).size !== 1) throw new Stop(`core, server and frontend have different versions (${packages.join(', ')}). "node scripts/release/start.mjs" sets them all.`);
  return { phone, code, server: packages[0] };
}

/** The owner's two choices, in release.json. */
export function choices(text) {
  const { dockerMatchesPhones, afterApproval } = JSON.parse(text);
  if (typeof dockerMatchesPhones !== 'boolean') throw new Stop('release.json: dockerMatchesPhones has to be true or false.');
  if (!['hold', 'by itself'].includes(afterApproval)) throw new Stop('release.json: afterApproval has to be "hold" or "by itself".');
  return { dockerMatchesPhones, hold: afterApproval === 'hold' };
}

const yes = (value) => value === 'true';

/** What every command needs, from the environment. */
export function setup(env, root = '.') {
  const version = env.VERSION?.trim();
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Stop('Type the version as three numbers, such as 1.0.13.');
  const build = env.BUILD?.trim() ?? '';
  if (build && !/^\d+$/.test(build)) throw new Stop('The TestFlight build is a whole number, such as 12. Leave it empty for the newest one.');
  return {
    version,
    build,
    want: { iphone: yes(env.IPHONE), android: yes(env.ANDROID), docker: yes(env.DOCKER) },
    choice: choices(readFileSync(`${root}/release.json`, 'utf8')),
    apple: () => appleFor({ keyId: env.ASC_KEY_ID, issuerId: env.ASC_ISSUER_ID, key: env.ASC_KEY_P8, bundleId: APP }),
    google: env.GOOGLE_ACCESS_TOKEN ? () => googleFor({ token: env.GOOGLE_ACCESS_TOKEN, packageName: APP }) : null,
    github: () => githubFor({ repo: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN }),
    root,
  };
}

/** Find the tested build and the commit behind it, and check that commit. */
async function tested(job, number) {
  const apple = job.apple();
  const hub = job.github();
  const wrong = [];
  const iphone = await apple.build(job.version, number || job.build);
  const commit = await hub.commitOfBuild(iphone.number);
  const code = await numbersIn((path) => hub.fileAt(commit, path));
  if (code.phone !== job.version) wrong.push(`The code behind iPhone build ${iphone.number} says ${code.phone}, not ${job.version}.`);
  if (job.choice.dockerMatchesPhones && code.server !== job.version) {
    wrong.push(`release.json says the Docker image matches the phones, but that code says ${code.server} for Docker.`);
  }
  if (!await hub.onMain(commit)) wrong.push(`The code behind iPhone build ${iphone.number} (${commit.slice(0, 7)}) is not on main.`);
  const tests = await hub.testsOn(commit);
  if (tests !== 'success') wrong.push(`The Tests job on that code ${tests ? `ended with "${tests}"` : 'has no finished run'}.`);
  return { apple, hub, iphone, commit, code, wrong };
}

const androidName = (version, code) => `${version} (${code})`;

/** Look at everything a send needs. Throws one Stop that lists every problem, not only the first. */
export async function checkShip(job, say) {
  if (!job.want.iphone && !job.want.android) throw new Stop('Pick iPhone, Android or both.');
  const { apple, hub, iphone, commit, code, wrong } = await tested(job);
  const stores = [job.want.iphone && 'App Store', job.want.android && 'Google Play'].filter(Boolean);
  const notes = readNotes(job.version, job.root, stores);
  wrong.push(...notes.problems);
  say(`**The code:** ${commit.slice(0, 7)}, phone version ${code.phone}, Docker version ${code.server}. No new build is made.`);

  if (job.want.iphone) {
    wrong.push(...apple.buildProblems(iphone), ...await apple.sendProblems(job.version, iphone.number));
    say(`**iPhone:** TestFlight build ${iphone.number}. ${job.choice.hold ? 'Held after Apple approves it.' : 'Goes out by itself once Apple approves it.'}`);
  }
  let android = 'false';
  if (job.want.android && job.google) {
    android = 'true';
    const name = androidName(job.version, code.code);
    await job.google().rehearse({ code: code.code, name, words: (l) => wordsFor(notes.parts, 'Google Play', l), say })
      .catch((error) => { if (!(error instanceof Stop)) throw error; wrong.push(error.message); });
    say(`**Android:** build ${code.code}. ${job.choice.hold
      ? 'Managed publishing has to be On in Play Console, or it goes out by itself once Google approves it. This job can\'t see that switch.'
      : 'Goes out by itself once Google approves it, if Managed publishing is Off in Play Console.'}`);
  } else if (job.want.android) {
    say(`**Android:** Google Play is not connected to GitHub yet, so build ${code.code} is sent by hand in Play Console. docs/release.md has the steps.`);
  }

  const gate = await hub.gate(GATE);
  if (!gate.asks) wrong.push(`GitHub is not set to ask you first. Set up the "${GATE}" environment with you as the reviewer (docs/release.md).`);
  else if (!gate.mainOnly) say(`The "${GATE}" environment takes any branch. Limit it to main (docs/release.md).`);
  return { wrong, notes: notes.parts, out: { commit, build: iphone.number, code: code.code, server: code.server, android } };
}

/** Is every part ready to go out? Throws one Stop that lists what is not. */
export async function checkLive(job, say) {
  const { iphone, android, docker } = job.want;
  if (!iphone && !android && !docker) throw new Stop('Pick at least one part.');
  // The build that is attached in App Store Connect is the one Apple approved, so its code is the release.
  const now = await job.apple().status(job.version);
  const { hub, commit, code, wrong } = await tested(job, now.number);
  say(`**The code:** ${commit.slice(0, 7)}, phone version ${code.phone}, Docker version ${code.server}.`);
  if (iphone) {
    say(`**iPhone:** ${now.words}.`);
    if (!appleHeld(now.state) && !appleOut(now.state)) wrong.push(`iPhone is ${now.words}.`);
  }
  if (android && job.google) {
    const play = await job.google().status(code.code);
    say(`**Android:** ${play.words}.`);
    if (!googleHeld(play.state) && !googleOut(play.state)) wrong.push(`Android is ${play.words}.`);
    if (googleHeld(play.state)) say('Android goes out when you press **Publish changes** in Play Console, under Publishing overview. Google has no way for GitHub to press it.');
  } else if (android) {
    wrong.push('Google Play is not connected to GitHub, so this job can\'t see Android. Look in Play Console, under Publishing overview. When it is ready there, run this again with Android unchecked.');
  }
  let image = 'false';
  if (docker) {
    const tag = await hub.tag(`v${code.server}`);
    if (tag && tag !== commit) wrong.push(`Docker version ${code.server} is already out with different code. The next version needs a new number.`);
    image = tag ? 'false' : 'true';
    say(`**Docker:** ${tag ? `version ${code.server} has its tag already, so no new image is made.` : `version ${code.server} is built and published, with a GitHub release.`}`);
  }
  const gate = await hub.gate(GATE);
  if (!gate.asks) wrong.push(`GitHub is not set to ask you first. Set up the "${GATE}" environment with you as the reviewer (docs/release.md).`);
  return { wrong, out: { commit, code: code.code, server: code.server, image } };
}

/** The words of the GitHub release: its own part of the version's file, or that version's part of the changelog. */
export function releaseWords({ notes, changelog, version, server }) {
  const own = notes['GitHub release'];
  if (own) return own;
  return `The phone apps with the same code are version ${version}. The Docker image is ghcr.io/lconthehub/lifeis:${server}.\n\n${changelogPart(changelog, server) ?? notes['App Store']}`;
}

async function main(command, env) {
  const page = [];
  const say = (line) => { console.log(line.replace(/\*\*/g, '')); page.push(line); };
  const summary = () => { if (env.GITHUB_STEP_SUMMARY && page.length) appendFileSync(env.GITHUB_STEP_SUMMARY, `${page.join('\n\n')}\n\n`); };
  const output = (values) => { if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join('')); };
  try {
    const job = setup(env);
    const words = (store) => { const { parts } = readNotes(job.version); return (language) => wordsFor(parts, store, language); };
    if (command === 'check-ship' || command === 'check-live') {
      say(command === 'check-ship' ? `### Sending ${job.version} to the stores` : `### Releasing ${job.version}`);
      const { wrong, out, notes } = await (command === 'check-ship' ? checkShip : checkLive)(job, say);
      if (notes) for (const store of ['App Store', 'Google Play']) if (notes[store]) page.push(`**What's new, ${store}**`, notes[store]);
      if (wrong.length) {
        say('### Not ready');
        for (const line of wrong) say(`- ${line}`);
        throw new Stop(`${wrong.length === 1 ? 'One thing is' : `${wrong.length} things are`} in the way. They are listed on the run's page. Nothing was sent.`);
      }
      output(out);
      say('Everything checked is ready. Nothing was sent.');
    } else if (command === 'ship-iphone') {
      await job.apple().submit({ version: job.version, number: job.build, release: job.choice.hold ? 'MANUAL' : 'AFTER_APPROVAL', words: words('App Store'), say });
    } else if (command === 'ship-android') {
      if (!job.google) throw new Stop('Google Play is not connected to GitHub.');
      await job.google().submit({ code: env.CODE, name: androidName(job.version, env.CODE), words: words('Google Play'), say });
    } else if (command === 'live-iphone') {
      await job.apple().release(job.version, say);
    } else if (command === 'live-notes') {
      writeFileSync('release-notes.md', releaseWords({
        notes: readNotes(job.version).parts, changelog: readFileSync('CHANGELOG.md', 'utf8'), version: job.version, server: env.SERVER,
      }));
    } else if (command === 'android-test') {
      if (!job.google) throw new Stop('Google Play is not connected to GitHub.');
      const { code } = await numbersIn((path) => readFileSync(path, 'utf8'));
      await job.google().uploadForTesting({
        bundle: readFileSync(env.BUNDLE), code, name: `${androidName(job.version, code)} ${env.GITHUB_SHA.slice(0, 7)}`,
        text: `Test copy of ${job.version}.`, say,
      });
    } else throw new Stop(`There is no command "${command}".`);
    summary();
  } catch (error) {
    summary();
    if (!(error instanceof Stop)) throw error;
    console.log(`::error title=Stopped::${error.message.replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === import.meta.filename) await main(process.argv[2], process.env);
