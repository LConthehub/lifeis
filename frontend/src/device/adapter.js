import axios, { AxiosError } from 'axios';

/** Every request the pages make with axios is answered by `answer` (answer.js) instead of going out. */
export function answerInside(answer) {
  axios.defaults.adapter = async (config) => {
    const address = axios.getUri(config);
    let body = config.data;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const got = await answer((config.method ?? 'get').toUpperCase(), address, body);
    const response = { data: got.data, status: got.status, statusText: '', headers: got.headers, config, request: null };
    if (got.status >= 200 && got.status < 300) return response;
    throw new AxiosError(`Request failed with status code ${got.status}`, got.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, null, response);
  };
}
