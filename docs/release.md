# Sending out a new version

This is how one version of Life Is goes from testing to everyone: iPhone, iPad and Apple Watch, Android, and the Docker
image. All of them come from the same code, and the builds that were tried are the builds that go out.

## The path

| Step | Who | What happens |
|---|---|---|
| 1. Start the version | helper | `node scripts/release/start.mjs 1.0.13` sets the number everywhere and starts `docs/releases/1.0.13.md`. Someone writes the store words there. It goes into `main` like any change. |
| 2. Send test copies | helper, on the owner's yes | Push the tag `test-1.0.13` on that `main` commit. The iPhone app goes to TestFlight, and the Android app to Google Play's internal test. |
| 3. Try it | owner | The short lists in `docs/releases/1.0.13.md`. |
| 4. "Ship it" | owner | The job **Ship to the stores** checks everything, then waits for the owner to press **Approve and deploy**. Then it sends the tested builds to Apple and Google. No new build is made. One store can go alone: uncheck the other, and its words may still be a DRAFT. |
| 5. Wait | Apple and Google | Each reviews in its own time, and each holds the version once it is approved. |
| 6. "Go live" | owner | The job **Go live** checks that every part is approved, then waits for **Approve and deploy**. Then it publishes the Docker image and the GitHub release, and releases the iPhone app. |
| 7. Android | owner | In Play Console, Publishing overview, press **Publish changes**. Google gives no program a way to press it. |

Do 6 and 7 one after the other. Google's page says its part takes a few minutes. Apple says up to 24 hours to show everywhere.

If a store turns a version down, fix it and start again at step 1 with a new number. If the fix is only in the words, or
an answer on a form, do it in that store's own site.

## Running a job

On GitHub: Actions, the job's name, **Run workflow**, type the version. Both jobs do **Check only** unless you pick the other
choice, and a check changes nothing. Uncheck a part to leave it out, for example when one store is slow and you don't want
to wait. The run's page says in plain words what it found.

When a job waits for you: open the run, **Review deployments**, check `app-stores`, **Approve and deploy**. Until then
nothing is sent. Running a job again is safe: it sees what was already sent and skips it.

What the jobs refuse to do:

- send code that is not on `main`, or whose tests did not pass
- send a build with a different version inside
- take the place of a version that is still open at Apple, or cancel a review going on at Google
- go live while a part you left checked is not approved
- run at all without the owner's approval step set up

The website is not part of this. It publishes at every merge to `main`, so a new guide can be up a few days before the
stores have the version it talks about.

## Two choices, in `release.json`

- `"afterApproval"`: `"hold"` keeps an approved version back until **Go live**. That is how everything goes out together.
  `"by itself"` lets each store put it out the moment it approves it, on different days. For Google Play the switch is in
  Play Console as well: Publishing overview, **Managed publishing**. On goes with `"hold"`, off with `"by itself"`.
- `"dockerMatchesPhones"`: `true` gives the Docker image and the Home Assistant add-on the phone apps' number. `false` keeps
  their own number (the script raises the middle one). Change it when a new version is started, not in the middle of one.

## Setting it up, once

Only the owner can do these. They are in order, and each one works without the ones after it.

### 1. The approval step (needed)

This is what makes GitHub stop and ask. On GitHub: the repository, Settings, Environments, **New environment**.

1. Name it `app-stores`. Check **Required reviewers** and add yourself. Leave **Prevent self-review** unchecked, or you
   can't approve your own runs. Uncheck **Allow administrators to bypass**. Save.
2. Under **Deployment branches and tags**, pick **Selected branches and tags** and add the branch `main`.
3. Make a second one named `test-builds`, with no reviewer. Pick **Selected branches and tags** and add the branch `main`,
   and the tags `test-*` and `testflight-*`.

The iPhone and Docker parts work after this, with the Apple key that is already in GitHub.

### 2. Google Play (so Android is sent from here too)

No Google password or key is kept in GitHub. Google is told to trust this repository's own release jobs, and gives them a pass
that lasts minutes. It costs nothing and needs no card.

1. Make a project named `life-is-release` at Google Cloud's [new project page](https://console.cloud.google.com/projectcreate).
2. Open [Cloud Shell](https://shell.cloud.google.com), pick that project, and paste this:

   ```
   PROJECT=$(gcloud config get-value project)
   NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
   gcloud services enable androidpublisher.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
   gcloud iam service-accounts create life-is-release --display-name="Life Is releases"
   gcloud iam workload-identity-pools create github --location=global --display-name="GitHub"
   gcloud iam workload-identity-pools providers create-oidc lifeis --location=global --workload-identity-pool=github \
     --issuer-uri="https://token.actions.githubusercontent.com" \
     --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
     --attribute-condition="assertion.repository_id == '1464425368' && assertion.environment in ['test-builds', 'app-stores']"
   gcloud iam service-accounts add-iam-policy-binding "life-is-release@$PROJECT.iam.gserviceaccount.com" \
     --role=roles/iam.workloadIdentityUser \
     --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/1464425368"
   echo; echo "GOOGLE_SERVICE_ACCOUNT   life-is-release@$PROJECT.iam.gserviceaccount.com"
   echo "GOOGLE_WORKLOAD_PROVIDER projects/$NUMBER/locations/global/workloadIdentityPools/github/providers/lifeis"
   ```

3. On GitHub: Settings, Secrets and variables, Actions, the **Variables** tab. Add the two names it printed at the end, each with
   the text beside it. They are names, not secrets.
4. In Play Console: Users and permissions, **Invite new users**. The email is the `life-is-release@...` one. Under App permissions
   add Life Is only, with **View app information (read-only)**, **Release to production, exclude devices, and use Play App
   Signing** and **Release apps to testing tracks**. Send the invite.
5. In Play Console: Publishing overview. Check that **Managed publishing** is on.

Without this, Android goes on by hand: Play Console, Production, Create new release, **Add from library**, pick the tested
build, paste the words, and send it for review. Then uncheck Android in both jobs.

### 3. The Android signing key (optional)

With the key in GitHub, step 2 builds, signs and sends the Android test copy by itself. Without it, the bundle is built on the
owner's PC as `MAP.md` says, from the same `main` commit, and uploaded to the internal test in Play Console. Steps 4 to 7 are
the same either way.

What to weigh: this is the *upload* key. Someone who got hold of it would still need to get into the Play account to use it,
and Google can replace it ("Request upload key reset"). The key that phones trust is held by Google and is never here. The
key is kept in the `test-builds` environment, and only the signing job sees it, which runs none of the app's packages.

On the PC, with the GitHub command line tool signed in, from the `lifeis-signing` folder. Each command asks for its value,
or reads the file, and shows nothing:

```
base64 -w0 <the key file> | gh secret set ANDROID_KEYSTORE_BASE64 --env test-builds -R LConthehub/lifeis
gh secret set ANDROID_KEYSTORE_PASSWORD --env test-builds -R LConthehub/lifeis
gh secret set ANDROID_KEY_ALIAS --env test-builds -R LConthehub/lifeis
gh secret set ANDROID_KEY_PASSWORD --env test-builds -R LConthehub/lifeis
```

The four values are in `keystore.properties` in that folder. Keep the folder and its backup: GitHub never shows a secret again.

## Who can reach the keys

The repository is public, so this matters.

- A pull request from someone else's copy gets no secrets and no Google pass. None of the release jobs run on pull requests.
- The jobs that hold keys start only from `main` or a test tag, once the environments above are set up.
- Sending to a store and going live both stop for the owner's approval.
- What is left: anyone who can push to this repository could push a test tag with changed code, and that run could use the keys.
  So give push access only to people and helpers you trust with them.
- `ASC_KEY_P8` and the other Apple secrets were added to the whole repository, so a run on any branch can read them. Adding
  them to both environments and then removing them from the repository closes that. GitHub can't show the old values, so it
  takes the saved `.p8` file or a new key.

## Where the parts are

| File | What it does |
|---|---|
| `.github/workflows/testflight.yml`, `android-test.yml` | Step 2: the test copies |
| `.github/workflows/ship.yml` | Step 4: check, wait for the owner, send |
| `.github/workflows/go-live.yml`, `release.yml` | Step 6: check, wait for the owner, publish |
| `scripts/release/run.mjs` | The program those jobs run. `apple.mjs`, `google.mjs` and `github.mjs` talk to each one, `notes.mjs` reads the store words. |
| `scripts/release/start.mjs` | Step 1 |
| `scripts/release/release.test.mjs` | Tests against pretend stores: `node --test scripts/release/release.test.mjs` |
| `docs/releases/` | The store words and the lists to try, one file for each version |
