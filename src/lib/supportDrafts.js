// src/lib/supportDrafts.js — answers and notes typed at the support desk and
// not sent yet. Kept while the portal is open, whichever conversation is on
// screen; gone when the person signs out.
import { newSendId } from './support';

/** @typedef {{ text: string, sendOnceId: string }} Draft */
/** @type {Map<string, Draft>} */
const drafts = new Map();

/** @param {string} key @returns {Draft|undefined} */
export const draftOf = (key) => drafts.get(key);
export const clearDrafts = () => drafts.clear();

/** Changed words are a new message, so they get a new send id. @param {string} key @param {string} text */
export function typeDraft(key, text) {
  if (text) drafts.set(key, { text, sendOnceId: newSendId() }); else drafts.delete(key);
}

/** What was sent is no longer a draft; words typed since stay. @param {string} key @param {Draft} sent */
export function forgetSent(key, sent) {
  if (drafts.get(key)?.sendOnceId === sent.sendOnceId) drafts.delete(key);
}
