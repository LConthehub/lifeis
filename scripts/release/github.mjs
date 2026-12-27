// What GitHub knows about a build: which commit it came from, whether the tests passed, and whether the owner's OK is on.
import { ask, Stop } from './net.mjs';

export function github({ repo, token }) {
  const base = `https://api.github.com/repos/${repo}`;
  const get = (path, more) => ask('GitHub', `${base}${path}`, { token, ...more });

  return {
    /** The commit a TestFlight build was made from. The build number is the run number of testflight.yml. */
    async commitOfBuild(build) {
      for (let page = 1; page <= 10; page++) {
        const { workflow_runs: runs = [] } = await get(`/actions/workflows/testflight.yml/runs?per_page=100&page=${page}`);
        const run = runs.find((r) => String(r.run_number) === String(build));
        if (run) {
          if (run.conclusion !== 'success') throw new Stop(`The GitHub run that made iPhone build ${build} did not finish well.`);
          return run.head_sha;
        }
        if (runs.length < 100) break;
      }
      throw new Stop(`GitHub has no "iPhone to TestFlight" run number ${build}, so the code it came from is not known.`);
    },

    async onMain(commit) {
      const { status } = await get(`/compare/${commit}...main`);
      return status === 'ahead' || status === 'identical';
    },

    /** "success", "failure"... for the newest finished Tests run on this commit, or null when there is none. */
    async testsOn(commit) {
      const { workflow_runs: runs = [] } = await get(`/actions/workflows/test.yml/runs?head_sha=${commit}&per_page=50`);
      const done = runs.filter((r) => r.head_sha === commit && r.status === 'completed')
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return done[0]?.conclusion ?? null;
    },

    async fileAt(commit, path) {
      const file = await get(`/contents/${path}?ref=${commit}`);
      return Buffer.from(file.content, 'base64').toString('utf8');
    },

    /** Whether the "app-stores" gate stops and asks the owner. A gate that was never set up lets everything through. */
    async gate(name) {
      const place = await get(`/environments/${name}`, { missing: null });
      return {
        asks: Boolean(place?.protection_rules?.some((r) => r.type === 'required_reviewers' && r.reviewers?.length)),
        mainOnly: Boolean(place?.deployment_branch_policy),
      };
    },

    /** The commit a tag points at, or null when there is no such tag. */
    async tag(name) {
      const ref = await get(`/git/ref/tags/${name}`, { missing: null });
      if (!ref) return null;
      if (ref.object.type !== 'tag') return ref.object.sha;
      return (await get(`/git/tags/${ref.object.sha}`)).object.sha;
    },
  };
}
