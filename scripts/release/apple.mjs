// Talks to App Store Connect: finds the TestFlight build, sends that same build to App Review, and releases it later.
// Apple's own description of every call: https://developer.apple.com/documentation/appstoreconnectapi
import { createPrivateKey, sign } from 'node:crypto';
import { ask, Stop } from './net.mjs';

const API = 'https://api.appstoreconnect.apple.com';

/** Apple's names for where a version is, in plain words. */
export const APPLE_STATES = {
  PREPARE_FOR_SUBMISSION: 'not sent yet',
  READY_FOR_REVIEW: 'ready, but not sent yet',
  WAITING_FOR_REVIEW: 'waiting for Apple to review it',
  IN_REVIEW: 'being reviewed by Apple',
  WAITING_FOR_EXPORT_COMPLIANCE: 'waiting for the encryption question',
  ACCEPTED: 'accepted, and waiting for the rest of what was sent',
  PENDING_DEVELOPER_RELEASE: 'approved and held, ready to go out',
  PENDING_APPLE_RELEASE: 'approved, and Apple releases it on its date',
  PROCESSING_FOR_DISTRIBUTION: 'going out now',
  READY_FOR_DISTRIBUTION: 'out on the App Store',
  REJECTED: 'turned down by Apple',
  METADATA_REJECTED: 'turned down by Apple (words or pictures)',
  DEVELOPER_REJECTED: 'taken back before Apple finished',
  INVALID_BINARY: 'refused by Apple (the build is not valid)',
  REPLACED_WITH_NEW_VERSION: 'replaced by a newer version',
};
const CAN_CHANGE = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'];
const SENT = ['WAITING_FOR_REVIEW', 'IN_REVIEW', 'ACCEPTED', 'PENDING_DEVELOPER_RELEASE', 'PENDING_APPLE_RELEASE',
  'PROCESSING_FOR_DISTRIBUTION', 'READY_FOR_DISTRIBUTION'];
export const appleOut = (state) => ['PROCESSING_FOR_DISTRIBUTION', 'READY_FOR_DISTRIBUTION'].includes(state);
export const appleHeld = (state) => state === 'PENDING_DEVELOPER_RELEASE';

/** The short-lived pass made from the App Store Connect key. It lasts 15 minutes; Apple allows 20 at most. */
export function applePass({ keyId, issuerId, key }, now = Date.now()) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const start = Math.floor(now / 1000);
  const text = `${part({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${part({
    iss: issuerId, iat: start, exp: start + 15 * 60, aud: 'appstoreconnect-v1',
  })}`;
  const mark = sign('sha256', Buffer.from(text), { key: createPrivateKey(key), dsaEncoding: 'ieee-p1363' });
  return `${text}.${mark.toString('base64url')}`;
}

export function apple({ keyId, issuerId, key, bundleId }) {
  if (!keyId || !issuerId || !key) throw new Stop('The App Store Connect key is not in GitHub (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8).');
  const call = (path, more) => ask('Apple', `${API}${path}`, { token: applePass({ keyId, issuerId, key }), ...more });
  const send = (method, path, data) => call(path, { method, json: { data } });
  const one = (type, id) => ({ data: { type, id } });
  let known;

  async function appId() {
    if (known) return known;
    const { data } = await call(`/v1/apps?filter[bundleId]=${bundleId}&fields[apps]=bundleId&limit=20`);
    const app = data.find((a) => a.attributes.bundleId === bundleId);
    if (!app) throw new Stop(`Apple shows no app ${bundleId} for this key.`);
    return (known = app.id);
  }

  async function versions() {
    const { data } = await call(`/v1/apps/${await appId()}/appStoreVersions?filter[platform]=IOS&limit=50`);
    return data.map((v) => ({ id: v.id, version: v.attributes.versionString, state: v.attributes.appVersionState }));
  }

  /** The TestFlight build with this number, or the newest one of this version. */
  async function build(version, number) {
    const { data } = await call(`/v1/builds?filter[app]=${await appId()}&filter[preReleaseVersion.version]=${version}`
      + `&filter[preReleaseVersion.platform]=IOS${number ? `&filter[version]=${number}` : ''}&sort=-uploadedDate&limit=10`);
    const found = data[0];
    if (!found) throw new Stop(`TestFlight has no iPhone build ${number ? `${number} ` : ''}of version ${version}.`);
    const a = found.attributes;
    return { id: found.id, number: a.version, processing: a.processingState, expired: a.expired, encryption: a.usesNonExemptEncryption };
  }

  /** What would stop this build from being sent, as sentences. */
  function buildProblems(b) {
    const wrong = [];
    if (b.processing === 'PROCESSING') wrong.push(`Apple is still getting iPhone build ${b.number} ready. Try again in half an hour.`);
    else if (b.processing !== 'VALID') wrong.push(`Apple says iPhone build ${b.number} is not valid. A new TestFlight build is needed.`);
    if (b.expired) wrong.push(`iPhone build ${b.number} has expired in TestFlight. A new TestFlight build is needed.`);
    if (b.encryption === null || b.encryption === undefined) {
      wrong.push(`iPhone build ${b.number} is waiting for your answer to the encryption question: App Store Connect, TestFlight, "Manage" beside Missing Compliance.`);
    }
    return wrong;
  }

  /** Where this version is. "number" is the build that goes with it, when one is picked. */
  async function status(version) {
    const mine = (await versions()).find((v) => v.version === version);
    if (!mine) return { state: null, number: null, words: 'not made in App Store Connect yet' };
    const { data } = await call(`/v1/appStoreVersions/${mine.id}/build`, { missing: { data: null } });
    return { ...mine, number: data?.attributes.version ?? null, words: APPLE_STATES[mine.state] ?? mine.state };
  }

  /** What would stop this version from being sent, looking only. */
  async function sendProblems(version, buildNumber) {
    const all = await versions();
    const mine = all.find((v) => v.version === version);
    if (mine && SENT.includes(mine.state)) {
      const { number } = await status(version);
      return number === String(buildNumber) ? [] : [`iPhone ${version} was already sent with build ${number}, and it is ${APPLE_STATES[mine.state]}. Take it back in App Store Connect first, or make a new version.`];
    }
    const other = all.find((v) => v.version !== version && (CAN_CHANGE.includes(v.state) || v.state === 'READY_FOR_REVIEW'
      || (SENT.includes(v.state) && !appleOut(v.state))));
    if (other) return [`iPhone ${other.version} is still open in App Store Connect (${APPLE_STATES[other.state]}). Apple allows one at a time: finish it or remove it there first.`];
    const open = await openSubmissions();
    if (open.some((s) => s.state !== 'READY_FOR_REVIEW')) return ['Apple still has an unfinished review for this app. Look under App Review in App Store Connect.'];
    if (open[0] && (await itemsOf(open[0].id)).some((id) => id !== mine?.id)) {
      return ['A review you started in App Store Connect has something else in it. Send it or take that out there first.'];
    }
    if (mine?.state === 'READY_FOR_REVIEW' && (await status(version)).number !== String(buildNumber)) {
      return [`iPhone ${version} is in an unsent review with another build. Take it out of the review in App Store Connect first.`];
    }
    return [];
  }

  async function openSubmissions() {
    const { data } = await call(`/v1/reviewSubmissions?filter[app]=${await appId()}&filter[platform]=IOS`
      + '&filter[state]=READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES,CANCELING,COMPLETING&limit=20');
    return data.map((s) => ({ id: s.id, state: s.attributes.state }));
  }

  /** The app versions in a review that was not sent yet. Anything that is not an app version comes back as null. */
  async function itemsOf(review) {
    const { data } = await call(`/v1/reviewSubmissions/${review}/items?include=appStoreVersion&limit=50`);
    return data.map((i) => i.relationships?.appStoreVersion?.data?.id ?? null);
  }

  /** Make the version in App Store Connect if it is not there, and fill in its build, its release choice and What's New. */
  async function fill({ mine, version, tested, release, words, say }) {
    const attributes = { releaseType: release };
    const relationships = { build: one('builds', tested.id) };
    if (mine) {
      await send('PATCH', `/v1/appStoreVersions/${mine.id}`, { type: 'appStoreVersions', id: mine.id, attributes, relationships });
    } else {
      const { data } = await send('POST', '/v1/appStoreVersions', {
        type: 'appStoreVersions',
        attributes: { ...attributes, platform: 'IOS', versionString: version },
        relationships: { ...relationships, app: one('apps', await appId()) },
      });
      mine = { id: data.id };
    }
    say(`iPhone ${version} has build ${tested.number}, the one from TestFlight.`);

    const { data: pages } = await call(`/v1/appStoreVersions/${mine.id}/appStoreVersionLocalizations?limit=50`);
    for (const page of pages) {
      await send('PATCH', `/v1/appStoreVersionLocalizations/${page.id}`, {
        type: 'appStoreVersionLocalizations', id: page.id, attributes: { whatsNew: words(page.attributes.locale) },
      });
      say(`What's New is filled in for ${page.attributes.locale}.`);
    }
    return mine;
  }

  /**
   * Send the tested build to App Review. Safe to run again: it picks up where it stopped, and does nothing when this
   * build was already sent.
   * @param words   gives the "What's New" for a store language, such as "en-US"
   * @param release "MANUAL" holds it after approval, "AFTER_APPROVAL" lets it go out by itself
   */
  async function submit({ version, number, release, words, say = () => {} }) {
    const wrong = await sendProblems(version, number);
    if (wrong.length) throw new Stop(wrong.join(' '));
    let mine = (await versions()).find((v) => v.version === version);
    if (mine && SENT.includes(mine.state)) { say(`iPhone ${version} (${number}) was already sent. It is ${APPLE_STATES[mine.state]}.`); return; }

    const tested = await build(version, number);
    const bad = buildProblems(tested);
    if (bad.length) throw new Stop(bad.join(' '));
    if (mine?.state !== 'READY_FOR_REVIEW') mine = await fill({ mine, version, tested, release, words, say });

    let review = (await openSubmissions()).find((s) => s.state === 'READY_FOR_REVIEW');
    if (!review) {
      ({ data: review } = await send('POST', '/v1/reviewSubmissions', {
        type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: one('apps', await appId()) },
      }));
    }
    if (!(await itemsOf(review.id)).includes(mine.id)) {
      await send('POST', '/v1/reviewSubmissionItems', {
        type: 'reviewSubmissionItems',
        relationships: { reviewSubmission: one('reviewSubmissions', review.id), appStoreVersion: one('appStoreVersions', mine.id) },
      });
    }
    await send('PATCH', `/v1/reviewSubmissions/${review.id}`, { type: 'reviewSubmissions', id: review.id, attributes: { submitted: true } });
    say(`iPhone ${version} (${number}) was sent to Apple for review.`);
  }

  /** Put an approved, held version on the App Store. */
  async function release(version, say = () => {}) {
    const now = await status(version);
    if (appleOut(now.state)) { say(`iPhone ${version} is ${now.words} already.`); return; }
    if (!appleHeld(now.state)) throw new Stop(`iPhone ${version} can't go out: it is ${now.words}.`);
    await send('POST', '/v1/appStoreVersionReleaseRequests', {
      type: 'appStoreVersionReleaseRequests', relationships: { appStoreVersion: one('appStoreVersions', now.id) },
    });
    say(`iPhone ${version} was released. Apple says it can take up to 24 hours to show everywhere.`);
  }

  return { build, buildProblems, status, sendProblems, submit, release };
}
