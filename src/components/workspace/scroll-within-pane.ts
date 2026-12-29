/**
 * Scrolls `targetEl` into view strictly inside its pane scroll container
 * (`<section>` with `overflow-y: auto|scroll`). Avoids `Element.scrollIntoView()`,
 * which walks up all ancestors and can programmatically scroll `html`, `body`,
 * or `overflow: hidden` layout shells, clipping the stationary header/sidebar.
 */
export function scrollWithinPane(
  paneContentEl: HTMLElement,
  targetEl: HTMLElement,
): void {
  const scrollContainer = paneContentEl.parentElement;
  if (!scrollContainer) return;

  const { overflowY } = window.getComputedStyle(scrollContainer);
  const isScrollable =
    (overflowY === 'auto' || overflowY === 'scroll') &&
    scrollContainer.scrollHeight > scrollContainer.clientHeight;
  if (!isScrollable) return;

  const containerRect = scrollContainer.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();

  // Keep the pane stationary when the clicked or matched item is already visible
  if (
    targetRect.top >= containerRect.top &&
    targetRect.bottom <= containerRect.bottom
  ) {
    return;
  }

  const margin = 16;
  const targetTopInContainer =
    targetRect.top - containerRect.top + scrollContainer.scrollTop;
  const maxScrollTop =
    scrollContainer.scrollHeight - scrollContainer.clientHeight;
  const desiredTop =
    targetRect.height >= scrollContainer.clientHeight - margin * 2
      ? targetTopInContainer - margin
      : targetTopInContainer -
        (scrollContainer.clientHeight - targetRect.height) / 2;

  const prefersReducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;

  scrollContainer.scrollTo({
    top: Math.max(0, Math.min(maxScrollTop, desiredTop)),
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
  });
}
