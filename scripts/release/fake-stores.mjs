// Pretend Apple, Google and GitHub for the tests. They keep just enough to answer the way the real ones do, and "sent"
// lists every request that would have changed something.
import { generateKeyPairSync } from 'node:crypto';

export const KEY = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
export const COMMIT = 'c'.repeat(40);

const gradle = (version, code) => `android {\n    defaultConfig {\n        versionCode ${code}\n        versionName "${version}"\n    }\n}\n`;

export function fakeStores(change = {}) {
  const world = {
    versions: [{ id: 'v-old', version: '1.0.12', state: 'READY_FOR_DISTRIBUTION', build: 'b-11' }],
    builds: [
      { id: 'b-12', number: '12', version: '1.0.13', processingState: 'VALID', expired: false, usesNonExemptEncryption: false },
      { id: 'b-11', number: '11', version: '1.0.12', processingState: 'VALID', expired: false, usesNonExemptEncryption: false },
    ],
    locales: ['en-US', 'es-MX'],
    submissions: [],
    whatsNew: {},
    releaseTypes: {},
    tracks: { internal: [{ name: '1.0.13 (14)', versionCodes: ['14'], status: 'completed' }], production: [{ name: '1.0.12 (13)', versionCodes: ['13'], status: 'completed' }] },
    listings: ['en-US'],
    play: { 13: 'RELEASE_LIFECYCLE_STATE_PUBLISHED' },
    playInReview: false,
    edit: null,
    files: { phone: '1.0.13', code: 14, server: '0.5.0' },
    main: 'ahead',
    tests: 'success',
    gate: { protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User' }] }], deployment_branch_policy: { custom_branch_policies: true } },
    tags: {},
    fail: null, // (method, url) => a status to answer with once
    sent: [],
    ...change,
  };
  const find = (list, id) => list.find((x) => x.id === id);

  function appleAnswer(method, path, query, data) {
    if (path === '/v1/apps') return { data: [{ type: 'apps', id: 'app-2', attributes: { bundleId: 'living.lifeis.app.other' } }, { type: 'apps', id: 'app-1', attributes: { bundleId: 'living.lifeis.app' } }] };
    if (path === '/v1/builds') {
      return { data: world.builds.filter((b) => b.version === query.get('filter[preReleaseVersion.version]') && (!query.get('filter[version]') || b.number === query.get('filter[version]')))
        .map(({ id, number, ...a }) => ({ type: 'builds', id, attributes: { version: number, processingState: a.processingState, expired: a.expired, usesNonExemptEncryption: a.usesNonExemptEncryption } })) };
    }
    if (path === '/v1/apps/app-1/appStoreVersions') return { data: world.versions.map((v) => ({ type: 'appStoreVersions', id: v.id, attributes: { versionString: v.version, appVersionState: v.state } })) };
    let m = /^\/v1\/appStoreVersions\/([^/]+)\/build$/.exec(path);
    if (m) { const b = find(world.builds, find(world.versions, m[1]).build); return { data: b ? { type: 'builds', id: b.id, attributes: { version: b.number } } : null }; }
    m = /^\/v1\/appStoreVersions\/([^/]+)\/appStoreVersionLocalizations$/.exec(path);
    if (m) return { data: world.locales.map((locale) => ({ type: 'appStoreVersionLocalizations', id: `${m[1]}:${locale}`, attributes: { locale } })) };
    if (path === '/v1/reviewSubmissions' && method === 'GET') return { data: world.submissions.map((s) => ({ type: 'reviewSubmissions', id: s.id, attributes: { state: s.state } })) };
    m = /^\/v1\/reviewSubmissions\/([^/]+)\/items$/.exec(path);
    if (m) return { data: find(world.submissions, m[1]).items.map((id, i) => ({ type: 'reviewSubmissionItems', id: `i-${i}`, relationships: { appStoreVersion: { data: id && { type: 'appStoreVersions', id } } } })) };
    if (method === 'POST' && path === '/v1/appStoreVersions') {
      const v = { id: 'v-new', version: data.attributes.versionString, state: 'PREPARE_FOR_SUBMISSION', build: data.relationships.build.data.id };
      world.versions.push(v); world.releaseTypes[v.version] = data.attributes.releaseType;
      return { data: { type: 'appStoreVersions', id: v.id } };
    }
    m = /^\/v1\/appStoreVersions\/([^/]+)$/.exec(path);
    if (m && method === 'PATCH') { const v = find(world.versions, m[1]); v.build = data.relationships.build.data.id; world.releaseTypes[v.version] = data.attributes.releaseType; return { data: { id: v.id } }; }
    m = /^\/v1\/appStoreVersionLocalizations\/(.+)$/.exec(path);
    if (m && method === 'PATCH') { world.whatsNew[m[1].split(':')[1]] = data.attributes.whatsNew; return { data: { id: m[1] } }; }
    if (method === 'POST' && path === '/v1/reviewSubmissions') { const s = { id: 's-1', state: 'READY_FOR_REVIEW', items: [] }; world.submissions.push(s); return { data: { type: 'reviewSubmissions', id: s.id } }; }
    if (method === 'POST' && path === '/v1/reviewSubmissionItems') {
      const v = data.relationships.appStoreVersion.data.id;
      find(world.submissions, data.relationships.reviewSubmission.data.id).items.push(v); find(world.versions, v).state = 'READY_FOR_REVIEW';
      return { data: { id: 'i-0' } };
    }
    m = /^\/v1\/reviewSubmissions\/([^/]+)$/.exec(path);
    if (m && method === 'PATCH') { const s = find(world.submissions, m[1]); s.state = 'WAITING_FOR_REVIEW'; for (const id of s.items) find(world.versions, id).state = 'WAITING_FOR_REVIEW'; return { data: { id: s.id } }; }
    if (method === 'POST' && path === '/v1/appStoreVersionReleaseRequests') { find(world.versions, data.relationships.appStoreVersion.data.id).state = 'PROCESSING_FOR_DISTRIBUTION'; return { data: { id: 'r-1' } }; }
    return null;
  }

  function googleAnswer(method, path, query, body) {
    const app = '/androidpublisher/v3/applications/living.lifeis.app';
    if (path === `${app}/tracks/production/releases`) return { releases: Object.entries(world.play).map(([code, releaseLifecycleState]) => ({ track: 'production', releaseLifecycleState, activeArtifacts: [{ versionCode: Number(code) }] })) };
    if (path === `${app}/edits`) { world.edit = structuredClone(world.tracks); return { id: 'e1', expiryTimeSeconds: '9' }; }
    const edit = `${app}/edits/e1`;
    if (path === `/upload${edit}/bundles`) return { versionCode: 14 };
    if (path === `${edit}/tracks`) return { tracks: Object.entries(world.edit).map(([track, releases]) => ({ track, releases })) };
    if (path === `${edit}/listings`) return { listings: world.listings.map((language) => ({ language })) };
    if (method === 'PUT') { world.edit[path.split('/').pop()] = body.releases; return body; }
    if (path === `${edit}:validate`) return { id: 'e1' };
    if (path === `${edit}:commit`) {
      if (world.playInReview && query.get('changesInReviewBehavior') === 'ERROR_IF_IN_REVIEW') return { status: 400, error: { message: 'There are changes in review.' } };
      const before = world.tracks.production[0].versionCodes[0];
      world.tracks = world.edit; world.edit = null;
      const now = world.tracks.production[0].versionCodes[0];
      if (now !== before) world.play[now] = 'RELEASE_LIFECYCLE_STATE_IN_REVIEW';
      return { id: 'e1' };
    }
    if (method === 'DELETE' && path === edit) { world.edit = null; return {}; }
    return null;
  }

  function githubAnswer(path) {
    const p = path.replace('/repos/LConthehub/lifeis', '');
    if (p === '/actions/workflows/testflight.yml/runs') return { workflow_runs: [{ run_number: 13, head_sha: 'd'.repeat(40), conclusion: 'failure' }, { run_number: 12, head_sha: COMMIT, conclusion: 'success' }, { run_number: 11, head_sha: 'a'.repeat(40), conclusion: 'success' }] };
    if (p === '/actions/workflows/test.yml/runs') return { workflow_runs: world.tests ? [{ head_sha: COMMIT, status: 'completed', conclusion: world.tests, created_at: '2026-12-26' }] : [] };
    if (p.startsWith('/compare/')) return { status: world.main };
    if (p.startsWith('/contents/')) {
      const text = p.endsWith('build.gradle') ? gradle(world.files.phone, world.files.code) : JSON.stringify({ version: world.files.server });
      return { content: Buffer.from(text).toString('base64') };
    }
    if (p === '/environments/app-stores') return world.gate ?? { status: 404, message: 'Not Found' };
    const tag = /^\/git\/ref\/tags\/(.+)$/.exec(p);
    if (tag) return world.tags[tag[1]] ? { object: { type: 'commit', sha: world.tags[tag[1]] } } : { status: 404, message: 'Not Found' };
    return null;
  }

  globalThis.fetch = async (address, { method = 'GET', body } = {}) => {
    const url = new URL(address);
    const json = typeof body === 'string' ? JSON.parse(body) : undefined;
    globalThis.lookAtRequest?.({ url, method, json });
    if (method !== 'GET') world.sent.push(`${method} ${url.pathname.replace('/androidpublisher/v3/applications/living.lifeis.app', '')}`);
    const failed = world.fail?.(method, url);
    if (failed) { world.fail = null; return new Response(JSON.stringify({ message: 'try later' }), { status: failed }); }
    const said = url.host === 'api.github.com' ? githubAnswer(url.pathname)
      : url.host === 'androidpublisher.googleapis.com' ? googleAnswer(method, url.pathname, url.searchParams, json)
        : url.host === 'api.appstoreconnect.apple.com' ? appleAnswer(method, url.pathname, url.searchParams, json?.data) : null;
    if (!said) throw new Error(`The pretend stores do not know ${method} ${url}`);
    if (said.status >= 400 && typeof said.status === 'number') return new Response(JSON.stringify(said), { status: said.status });
    return new Response(JSON.stringify(said), { status: 200 });
  };
  return world;
}
