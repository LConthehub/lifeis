/**
 * The way out, when everything is kept on the phone: how Life Is asks an outside address for something (the
 * weather, a recipe's web page), and only ever when a page the person is using asks for it.
 *
 * The phone makes the request itself. A page inside an app is not allowed to read other sites; the phone is.
 */
import { CapacitorHttp } from '@capacitor/core';
import { phoneAnswer } from './phoneAnswer.js';

export const phoneFetcher = async (url, headers, send) => phoneAnswer(
  await CapacitorHttp.request({ url, method: send?.method ?? 'GET', headers, data: send?.body, responseType: 'arraybuffer', connectTimeout: 10000, readTimeout: 30000 }));
