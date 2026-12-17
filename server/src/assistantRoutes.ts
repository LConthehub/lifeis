/**
 * The addresses for the optional assistant (/api/assistant). What it does is core/'s assistant.ts; this only
 * reads what was sent and passes it on.
 */
import { assistant, type AssistantTools, type Db } from '../../core/src/index.ts';
import { read, type Body, type Context, type Route } from './http.ts';

const sent = (body: Body, name: string) => Object.hasOwn(body, name);

export function assistantRoutes(db: Db, tools?: AssistantTools): Route[] {
  const helper = (c: Context) => assistant(db, c.user.id, c.clock, tools);
  return [
    ['GET', /^\/api\/assistant$/, async (c) => ({ json: await helper(c).status() })],
    ['PUT', /^\/api\/assistant$/, async (c) => ({
      json: await helper(c).save({
        ...(sent(c.body, 'source') ? { source: read.maybeText(c.body, 'source') ?? undefined } : {}),
        ...(sent(c.body, 'enabled') ? { enabled: read.yesNo(c.body, 'enabled') } : {}),
        ...(sent(c.body, 'url') ? { url: read.maybeText(c.body, 'url') } : {}),
        ...(sent(c.body, 'model') ? { model: read.maybeText(c.body, 'model') } : {}),
        ...(sent(c.body, 'photo_model') ? { photo_model: read.maybeText(c.body, 'photo_model') ?? '' } : {}),
        ...(sent(c.body, 'cloud_ok') ? { cloud_ok: read.yesNo(c.body, 'cloud_ok') } : {}),
        ...(sent(c.body, 'key') ? { key: read.maybeText(c.body, 'key') } : {}),
        ...(sent(c.body, 'clear_key') ? { clear_key: read.yesNo(c.body, 'clear_key') } : {}),
        ...(sent(c.body, 'areas') ? { areas: read.texts(c.body, 'areas') } : {}),
        ...(sent(c.body, 'show') ? { show: read.maybeText(c.body, 'show') ?? undefined } : {}),
      }),
    })],
    ['DELETE', /^\/api\/assistant$/, async (c) => ({ json: await helper(c).forget() })],
    ['POST', /^\/api\/assistant\/models$/, async (c) => ({ json: { models: await helper(c).models() } })],
    ['POST', /^\/api\/assistant\/phone$/, async (c) => ({ json: await helper(c).phoneCheck() })],
    // A photo of a handwritten recipe, copied out by the model. The photo goes to the model and is not kept.
    ['POST', /^\/api\/assistant\/read-recipe$/, async (c) => ({
      json: await helper(c).readRecipePhoto({ type: read.maybeText(c.body, 'type'), base64: read.maybeText(c.body, 'base64') }),
    })],
    // A photo of a handwritten note (a shopping or to-do list), copied out by the model. The photo goes to the model and is not kept.
    ['POST', /^\/api\/assistant\/read-note$/, async (c) => ({
      json: await helper(c).readNotePhoto({ type: read.maybeText(c.body, 'type'), base64: read.maybeText(c.body, 'base64') }),
    })],
    // A photo from a store (a price sign), read by the model and offered for the Wanted list. Not kept; nothing is added.
    // A photo the page could not tell on the device: the model says what it is and copies out its words. Nothing is kept or added.
    ['POST', /^\/api\/assistant\/read-photo$/, async (c) => ({
      json: await helper(c).readPhoto({ type: read.maybeText(c.body, 'type'), base64: read.maybeText(c.body, 'base64') }),
    })],
    ['POST', /^\/api\/assistant\/read-sign$/, async (c) => ({
      json: await helper(c).readSign({ type: read.maybeText(c.body, 'type'), base64: read.maybeText(c.body, 'base64') }),
    })],
    // A photo of a shelf, its spines read left to right by the model. Not kept; the Collection is matched on this side, never sent.
    ['POST', /^\/api\/assistant\/read-spines$/, async (c) => ({
      json: await helper(c).readSpines({ type: read.maybeText(c.body, 'type'), base64: read.maybeText(c.body, 'base64') }),
    })],
    // A draft of 14 dinners from the person's assistant. Nothing is put on the Week; the page shows the draft first.
    ['POST', /^\/api\/assistant\/two-weeks$/, async (c) => ({ json: await helper(c).planTwoWeeks(read.maybeText(c.body, 'start'), read.maybeWhole(c.body, 'days')) })],
    // The person tapped Yes on a change the chat suggested: one of the connector's tools, run in their checked parts.
    ['POST', /^\/api\/assistant\/do$/, async (c) => ({ json: await helper(c).doTool(c.body.tool, c.body.args) })],
    ['POST', /^\/api\/assistant\/ask$/, async (c) => ({ json: await helper(c).ask(read.maybeText(c.body, 'question'), c.body.history) })],
  ];
}
