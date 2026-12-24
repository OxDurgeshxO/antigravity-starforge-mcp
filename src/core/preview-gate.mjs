/**
 * Two-step writes: a call without a code only previews; the write needs the one-time code from that preview.
 */
import { randomBytes } from 'node:crypto';

const TTL_MS = 10 * 60 * 1000;

export function createPreviewGate() {
  const pending = new Map();
  return {
    issue(args) {
      const code = randomBytes(4).toString('hex');
      pending.set(code, { key: JSON.stringify(args), expires: Date.now() + TTL_MS });
      return code;
    },
    redeem(code, args) {
      const entry = pending.get(code);
      pending.delete(code);
      if (!entry || entry.expires < Date.now() || entry.key !== JSON.stringify(args)) {
        throw new Error('Preview code is wrong or expired; call again without previewCode for a new preview');
      }
    }
  };
}

export const PREVIEW_NOTE = 'Nothing was changed. Show this preview to the user; if they agree, call again with the same arguments, confirm=true and this previewCode.';
