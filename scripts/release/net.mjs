// One small way to ask Apple, Google and GitHub something over the internet. Reads are tried again when the other side
// is busy. Anything that changes something is sent once, so nothing is ever sent twice by accident.

/** A stop that a person can act on. The message is shown as it is, with no code around it. */
export class Stop extends Error {}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** What Apple, Google or GitHub said was wrong, in one line. */
export function reason(body, status) {
  const apple = body?.errors?.map((e) => {
    const more = Object.values(e.meta?.associatedErrors ?? {}).flat().map((a) => a.detail || a.title);
    return [e.detail || e.title || e.code, ...more].join(' ');
  });
  if (apple?.length) return apple.join(' ');
  return body?.error?.message || body?.error_description || body?.message || `answer ${status}`;
}

/**
 * Ask, and get the answer as JSON.
 * @param who    the name used in messages: "Apple", "Google" or "GitHub"
 * @param missing what to return for "not found" instead of stopping
 */
export async function ask(who, url, { method = 'GET', token, json, body, headers = {}, missing } = {}) {
  const reading = method === 'GET';
  for (let turn = 1; ; turn++) {
    let answer;
    try {
      answer = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(json ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: json ? JSON.stringify(json) : body,
        ...(body ? { duplex: 'half' } : {}),
      });
    } catch (error) {
      if (reading && turn < 4) { await wait(turn * 2000); continue; }
      throw new Stop(`${who} could not be reached (${error.cause?.code ?? error.message}). `
        + (reading ? 'Try again later.' : 'It may or may not have gone through: run "Check only" to see before trying again.'));
    }
    if (reading && (answer.status === 429 || answer.status >= 500) && turn < 4) { await wait(turn * 2000); continue; }
    const text = await answer.text();
    let said = {};
    try { said = text ? JSON.parse(text) : {}; } catch { said = {}; }
    if (answer.ok) return said;
    if (answer.status === 404 && missing !== undefined) return missing;
    const error = new Stop(`${who} said no: ${reason(said, answer.status)}`);
    error.status = answer.status;
    throw error;
  }
}
