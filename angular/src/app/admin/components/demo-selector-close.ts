// The selector closes when its onSelect promise resolves. Navigate after the closing frame.
export function waitForDemoSelectorClose(): Promise<void> {
  return new Promise(resolve => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
      return;
    }
    setTimeout(resolve, 0);
  });
}
