type Rule = chrome.declarativeNetRequest.Rule;
type Update = chrome.declarativeNetRequest.UpdateRuleOptions;

let queue: Promise<unknown> = Promise.resolve();

/**
 * Changes the session rules one caller at a time: new rules are numbered from `nextId`, after the
 * highest in use, so two changes at the same moment never pick the same number.
 */
export function updateSession(
  change: (rules: Rule[], nextId: number) => Update | null,
): Promise<void> {
  const run = queue.then(async () => {
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    const update = change(rules, rules.reduce((max, r) => Math.max(max, r.id), 0) + 1);
    if (update) await chrome.declarativeNetRequest.updateSessionRules(update);
  });
  queue = run.catch(() => undefined);
  return run;
}
