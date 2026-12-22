import axios from 'axios';

/** Asks the one dialog (components/TrialEndedDialog.jsx) to open. */
export const openTrialEnded = () => window.dispatchEvent(new Event('lifeis-trial-ended'));

const silent = (config) => config?.quiet === true || config?.headers?.['X-Background'] === '1';
const refusedForTrial = (err) => err?.response?.status === 402 && err.response.data?.trial_ended === true;
/** On the iPhone: "Not now" on the screen that starts the trial (trialStart.js). */
const notStarted = (err) => err?.response?.data?.trial_ask === true;

let installed = false;
/**
 * Any request refused because the free trial has ended opens the same dialog, from this one place, so no page has to. A page that
 * does not catch the refusal no longer leaves an uncaught "Request failed with status code 402" behind. A request marked `quiet`
 * (kept on the phone and sent later, such as a place in cooking mode) stays quiet.
 */
export function installTrialEnded() {
  if (installed) return;
  installed = true;
  axios.interceptors.response.use((response) => response, (err) => {
    if (refusedForTrial(err) && !silent(err.config)) openTrialEnded();
    return Promise.reject(err);
  });
  window.addEventListener('unhandledrejection', (event) => { if (refusedForTrial(event.reason) || notStarted(event.reason)) event.preventDefault(); });
}
