/**
 * Whether an "enter" event is a real hover. A finger has none: highlighting on enter would leave the
 * item lit after the tap. WebKit can also send a made-up mouse event after a tap, hence the device check.
 */
export function isHover(e: { pointerType?: string }): boolean {
  if (e.pointerType === 'touch') return false;
  return typeof matchMedia !== 'function' || matchMedia('(any-hover: hover)').matches;
}
