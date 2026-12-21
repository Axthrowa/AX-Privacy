// A menu a button opened: account, language, cart. It floats on top and often holds links to the
// site's other addresses, as ad layers do. What tells it apart: the button says that it opens
// something, and the menu appears right at it.

type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

/** The control declares a menu, list or dialog of its own. */
export function opensMenu(control: Pick<Element, 'getAttribute'>): boolean {
  const popup = control.getAttribute('aria-haspopup');
  return (popup !== null && popup !== 'false') || control.getAttribute('aria-expanded') !== null;
}

/** Room between a button and its menu, which often starts below the whole top bar. */
const GAP = 40;
/** A layer covering more of the window than this is not a button's menu. */
const MAX_SHARE = 0.6;

export function isBeside(
  menu: Box,
  control: Box,
  view: { width: number; height: number },
): boolean {
  if (menu.width <= 0 || menu.height <= 0) return false;
  if (menu.width * menu.height > MAX_SHARE * view.width * view.height) return false;
  return (
    menu.left <= control.right + GAP &&
    menu.right >= control.left - GAP &&
    menu.top <= control.bottom + GAP &&
    menu.bottom >= control.top - GAP
  );
}
