export interface NativeShareBridge {
  share(title: string, text: string, url: string): void;
}

declare global {
  interface Window {
    MyScouteeNativeShare?: NativeShareBridge;
  }
}

export function isAndroidNativeContainer(): boolean {
  return typeof navigator !== 'undefined'
    && /(?:^|\s)MyScouteeMobile\/Android(?:\s|$)/.test(navigator.userAgent);
}

export function isIOSNativeContainer(): boolean {
  return typeof navigator !== 'undefined'
    && /(?:^|\s)MyScouteeMobile\/iOS(?:\s|$)/.test(navigator.userAgent);
}

export function isNativeMobileContainer(): boolean {
  return isAndroidNativeContainer() || isIOSNativeContainer();
}
