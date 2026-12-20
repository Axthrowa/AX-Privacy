/** The filter log reads which rule matched; asked for only when the user opens it. */
export const LOG_PERMISSIONS: chrome.permissions.Permissions = {
  permissions: ['declarativeNetRequestFeedback'],
};

export const hasPermissions = (p: chrome.permissions.Permissions): Promise<boolean> =>
  chrome.permissions.contains(p).catch(() => false);

/** Must run inside a click handler: browsers ask only during a user gesture. */
export const askPermissions = (p: chrome.permissions.Permissions): Promise<boolean> =>
  chrome.permissions.request(p).catch(() => false);
