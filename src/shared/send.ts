import type { Api, MessageType, Reply } from './messages.ts';

// Apart from messages.ts so content scripts get only this, not the parsers and their imports.
export async function send<K extends MessageType>(
  type: K,
  req: Api[K]['req'],
): Promise<Api[K]['res']> {
  const reply = (await chrome.runtime.sendMessage({ type, ...req })) as Reply<Api[K]['res']>;
  if (!reply?.ok) throw new Error(reply?.error ?? 'No reply from background');
  return reply.data;
}
