// Pure navigation & IPC sender origin guards for main.ts, kept free of Electron
// runtime imports so they can be unit-tested in plain Node.

export interface SenderFrameLike {
  url: string;
}

export interface WebContentsLike {
  mainFrame: SenderFrameLike;
}

export interface IpcEventLike {
  sender: WebContentsLike;
  senderFrame: SenderFrameLike | null;
}

export function dashboardOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/**
 * Only top-level navigations/redirects matching the window's intended origin
 * may load inside Electron. Everything else is blocked (`preventDefault()`),
 * and only `http:` / `https:` URLs are handed to `shell.openExternal`.
 */
export function classifyNavigation(
  url: string,
  opts: { port: number; isPopover: boolean },
): { allowInWindow: boolean; openExternal: boolean } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { allowInWindow: false, openExternal: false };
  }

  if (opts.isPopover) {
    const allowPopover = parsed.protocol === 'file:' && parsed.pathname.endsWith('/popover.html');
    return {
      allowInWindow: allowPopover,
      openExternal: !allowPopover && (parsed.protocol === 'http:' || parsed.protocol === 'https:'),
    };
  }

  const allowDashboard = parsed.origin === dashboardOrigin(opts.port);
  return {
    allowInWindow: allowDashboard,
    openExternal: !allowDashboard && (parsed.protocol === 'http:' || parsed.protocol === 'https:'),
  };
}

export function isTrustedDashboardSender(
  event: IpcEventLike,
  dashboardContents: WebContentsLike | null | undefined,
  port: number,
): boolean {
  const frame = event.senderFrame;
  if (!frame || !dashboardContents || event.sender !== dashboardContents || frame !== event.sender.mainFrame) {
    return false;
  }
  try {
    return new URL(frame.url).origin === dashboardOrigin(port);
  } catch {
    return false;
  }
}

export function isTrustedPopoverSender(
  event: IpcEventLike,
  popoverContents: WebContentsLike | null | undefined,
): boolean {
  const frame = event.senderFrame;
  if (!frame || !popoverContents || event.sender !== popoverContents || frame !== event.sender.mainFrame) {
    return false;
  }
  try {
    const parsed = new URL(frame.url);
    return parsed.protocol === 'file:' && parsed.pathname.endsWith('/popover.html');
  } catch {
    return false;
  }
}
