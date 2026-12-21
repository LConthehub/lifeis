import axios, { AxiosError } from 'axios';
import { askToStart } from '../trialStart.js';

/** The app's own background work never opens a screen: it is refused, and says nothing. */
const silent = (config) => config.quiet === true || config.headers?.['X-Background'] === '1';

/**
 * Every request the pages make with axios is answered by `answer` (answer.js) instead of going out. On the iPhone, a change that needs the
 * free trial waits here while the person chooses (trialStart.js). The page is still saving meanwhile, so what was typed stays where it is.
 * After a yes the same change is made; after a no the page gets the refusal, like any other.
 */
export function answerInside(answer) {
  axios.defaults.adapter = async (config) => {
    const address = axios.getUri(config);
    let body = config.data;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const send = () => answer((config.method ?? 'get').toUpperCase(), address, body);
    let got = await send();
    if (got.data?.trial_ask === true && !silent(config) && await askToStart({ saving: true })) got = await send();
    const response = { data: got.data, status: got.status, statusText: '', headers: got.headers, config, request: null };
    if (got.status >= 200 && got.status < 300) return response;
    throw new AxiosError(`Request failed with status code ${got.status}`, got.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, null, response);
  };
}
