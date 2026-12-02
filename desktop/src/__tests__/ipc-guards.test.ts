import { describe, expect, it } from 'vitest';
import {
  classifyNavigation,
  isTrustedDashboardSender,
  isTrustedPopoverSender,
  type WebContentsLike,
} from '../ipc-guards.js';

describe('classifyNavigation', () => {
  it('allows only exact port-matched http://127.0.0.1:<port> navigations in dashboardWindow', () => {
    expect(classifyNavigation('http://127.0.0.1:31415/keys', { port: 31415, isPopover: false }))
      .toEqual({ allowInWindow: true, openExternal: false });

    // Different port on 127.0.0.1 is NOT allowed inside the preload window.
    expect(classifyNavigation('http://127.0.0.1:8080/evil', { port: 31415, isPopover: false }))
      .toEqual({ allowInWindow: false, openExternal: true });

    // External HTTPS (e.g. OIDC 302 redirect) is blocked in-window and opened externally.
    expect(classifyNavigation('https://idp.example.com/authorize', { port: 31415, isPopover: false }))
      .toEqual({ allowInWindow: false, openExternal: true });

    // Non-HTTP(S) schemes (file://, javascript:, data:) are blocked outright and never passed to openExternal.
    for (const unsafe of ['file:///etc/passwd', 'data:text/html,<script>1</script>', 'javascript:alert(1)']) {
      expect(classifyNavigation(unsafe, { port: 31415, isPopover: false }))
        .toEqual({ allowInWindow: false, openExternal: false });
    }
  });

  it('allows only file://.../popover.html inside the tray popover window', () => {
    expect(classifyNavigation('file:///Applications/FreeLLMAPI.app/Contents/Resources/app.asar/renderer/popover.html', { port: 31415, isPopover: true }))
      .toEqual({ allowInWindow: true, openExternal: false });
    expect(classifyNavigation('file:///etc/passwd', { port: 31415, isPopover: true }))
      .toEqual({ allowInWindow: false, openExternal: false });
    expect(classifyNavigation('http://127.0.0.1:31415/', { port: 31415, isPopover: true }))
      .toEqual({ allowInWindow: false, openExternal: true });
  });
});

describe('IPC sender validation', () => {
  const dashFrame = { url: 'http://127.0.0.1:31415/keys' };
  const dashContents: WebContentsLike = { mainFrame: dashFrame };
  const popFrame = { url: 'file:///app/renderer/popover.html' };
  const popContents: WebContentsLike = { mainFrame: popFrame };

  it('accepts main-frame dashboard IPC on the exact port and rejects subframes or foreign origins', () => {
    expect(isTrustedDashboardSender({ sender: dashContents, senderFrame: dashFrame }, dashContents, 31415)).toBe(true);
    expect(isTrustedDashboardSender({ sender: dashContents, senderFrame: { url: 'http://127.0.0.1:31415/' } }, dashContents, 31415)).toBe(false); // subframe !== mainFrame
    expect(isTrustedDashboardSender({ sender: dashContents, senderFrame: dashFrame }, dashContents, 9999)).toBe(false); // wrong port
    expect(isTrustedDashboardSender({ sender: popContents, senderFrame: popFrame }, dashContents, 31415)).toBe(false); // wrong webContents
  });

  it('accepts main-frame popover IPC from popover.html and rejects everything else', () => {
    expect(isTrustedPopoverSender({ sender: popContents, senderFrame: popFrame }, popContents)).toBe(true);
    expect(isTrustedPopoverSender({ sender: dashContents, senderFrame: dashFrame }, popContents)).toBe(false);
    const tamperedPop = { mainFrame: { url: 'file:///tmp/evil.html' } };
    expect(isTrustedPopoverSender({ sender: tamperedPop, senderFrame: tamperedPop.mainFrame }, tamperedPop)).toBe(false);
  });
});
