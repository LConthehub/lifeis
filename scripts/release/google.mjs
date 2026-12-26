// Talks to Google Play: puts a signed bundle on the internal test, and sends that same bundle to production.
// Google's own description of every call: https://developers.google.com/android-publisher
//
// There is no call for the "Publish changes" button in Play Console. So while Managed publishing is on there, nothing sent
// from here reaches people until the owner presses it.
import { ask, Stop } from './net.mjs';

const HOST = 'https://androidpublisher.googleapis.com';

/** Google's names for where a release is, in plain words. */
export const GOOGLE_STATES = {
  RELEASE_LIFECYCLE_STATE_DRAFT: 'a draft, not sent yet',
  RELEASE_LIFECYCLE_STATE_NOT_SENT_FOR_REVIEW: 'saved, but not sent for review',
  RELEASE_LIFECYCLE_STATE_IN_REVIEW: 'being reviewed by Google',
  RELEASE_LIFECYCLE_STATE_APPROVED_NOT_PUBLISHED: 'approved and held, ready for "Publish changes" in Play Console',
  RELEASE_LIFECYCLE_STATE_NOT_APPROVED: 'turned down by Google',
  RELEASE_LIFECYCLE_STATE_PUBLISHED: 'out on Google Play',
  RELEASE_LIFECYCLE_STATE_QUEUED: 'waiting behind another review',
};
export const googleOut = (state) => state === 'RELEASE_LIFECYCLE_STATE_PUBLISHED';
export const googleHeld = (state) => state === 'RELEASE_LIFECYCLE_STATE_APPROVED_NOT_PUBLISHED';

export function google({ token, packageName }) {
  const app = `/androidpublisher/v3/applications/${packageName}`;
  const call = (path, more) => ask('Google', `${HOST}${path}`, { token, ...more });

  /** Google's changes happen in an "edit": a private copy that does nothing until it is committed. */
  async function inEdit(work) {
    const { id } = await call(`${app}/edits`, { method: 'POST', json: {} });
    const edit = `${app}/edits/${id}`;
    let kept = false;
    const commit = async () => {
      // Never cancel a review that is already going on.
      await call(`${edit}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`, { method: 'POST' });
      kept = true;
    };
    try {
      return await work(edit, commit);
    } finally {
      if (!kept) await call(edit, { method: 'DELETE' }).catch(() => {});
    }
  }

  const has = (release, code) => release.versionCodes?.map(String).includes(String(code));

  /** Put the tested bundle on production inside an edit, and have Google check it. */
  async function prepare(edit, { code, name, words, say }) {
    const { tracks = [] } = await call(`${edit}/tracks`);
    const tested = tracks.find((t) => t.track !== 'production' && t.releases?.some((r) => has(r, code) && r.status !== 'draft'));
    if (!tested) throw new Stop(`Google Play has no Android build ${code} on a test track. Put it on internal testing and try it first.`);
    const { listings = [] } = await call(`${edit}/listings`);
    const languages = listings.map((l) => l.language);
    const releaseNotes = (languages.length ? languages : ['en-US']).map((language) => ({ language, text: words(language) }));
    await call(`${edit}/tracks/production`, {
      method: 'PUT',
      json: { track: 'production', releases: [{ name, versionCodes: [String(code)], status: 'completed', releaseNotes }] },
    });
    await call(`${edit}:validate`, { method: 'POST' });
    say(`Android ${name} is the build from the "${tested.track}" test. What's new is filled in for ${releaseNotes.map((n) => n.language).join(', ')}.`);
  }

  /** Where this build is on production, or null when it was never sent there. */
  async function status(code) {
    const { releases = [] } = await call(`${app}/tracks/production/releases`);
    const mine = releases.find((r) => r.activeArtifacts?.some((a) => String(a.versionCode) === String(code)));
    if (!mine) return { state: null, words: 'not sent to Google yet' };
    return { state: mine.releaseLifecycleState, words: GOOGLE_STATES[mine.releaseLifecycleState] ?? mine.releaseLifecycleState };
  }
  const sentAlready = (state) => ['IN_REVIEW', 'APPROVED_NOT_PUBLISHED', 'PUBLISHED', 'QUEUED'].some((s) => state === `RELEASE_LIFECYCLE_STATE_${s}`);

  /** Everything the real send does except the last step, then throws the private copy away. Nothing is changed. */
  async function rehearse({ code, name, words, say = () => {} }) {
    const now = await status(code);
    if (sentAlready(now.state)) { say(`Android ${name} was already sent. It is ${now.words}.`); return; }
    await inEdit((edit) => prepare(edit, { code, name, words, say }));
  }

  async function submit({ code, name, words, say = () => {} }) {
    const now = await status(code);
    if (sentAlready(now.state)) { say(`Android ${name} was already sent. It is ${now.words}.`); return; }
    await inEdit(async (edit, commit) => {
      await prepare(edit, { code, name, words, say });
      await commit();
    });
    say(`Android ${name} was sent to Google for review.`);
  }

  /** Upload a signed bundle and give it to the internal testers. */
  async function uploadForTesting({ bundle, code, name, text, say = () => {} }) {
    await inEdit(async (edit, commit) => {
      const sent = await call(`/upload${edit}/bundles?uploadType=media`, {
        method: 'POST', body: bundle, headers: { 'Content-Type': 'application/octet-stream' },
      });
      if (String(sent.versionCode) !== String(code)) throw new Stop(`Google read build ${sent.versionCode} in the bundle, not ${code}.`);
      await call(`${edit}/tracks/internal`, {
        method: 'PUT',
        json: { track: 'internal', releases: [{ name, versionCodes: [String(code)], status: 'completed', releaseNotes: [{ language: 'en-US', text }] }] },
      });
      await call(`${edit}:validate`, { method: 'POST' });
      await commit();
    });
    say(`Android ${name} is on the internal test.`);
  }

  return { status, rehearse, submit, uploadForTesting };
}
