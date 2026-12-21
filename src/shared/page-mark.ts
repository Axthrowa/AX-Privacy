/**
 * What the icon marks a site with, by origin, in `storage.local` where content scripts can read
 * it: a page of a site seen before asks the worker only when there is something to show.
 */
export type PageMark = 'warn' | 'gov' | '';

export const MARK_PREFIX = 'mark/';

export const markKey = (origin: string) => `${MARK_PREFIX}${origin}`;
