// Desktop notifications and chimes. Failures are ignored: alerts are a nicety.

import { execFile } from 'node:child_process';

const run = (cmd, args) => {
  try {
    execFile(cmd, args, { timeout: 5000 }, () => {});
  } catch {}
};

const q = (s) => JSON.stringify(String(s));

// kind is 'needsYou' or 'done'; each has its own notification, sound and sound name.
export function alert(cfg, kind, title, message) {
  const notify = cfg.notify?.[kind];
  const sound = cfg.sound?.[kind] ? cfg.soundNames?.[kind] : null;
  if (!notify && !sound) return;
  if (process.platform === 'darwin') {
    if (notify) {
      let script = `display notification ${q(message)} with title ${q('PixelOps')} subtitle ${q(title)}`;
      if (sound) script += ` sound name ${q(sound)}`;
      run('osascript', ['-e', script]);
    } else if (sound) {
      run('afplay', [`/System/Library/Sounds/${sound}.aiff`]);
    }
  } else if (process.platform === 'linux') {
    if (notify) run('notify-send', ['-a', 'PixelOps', title, message]);
    else if (sound) process.stdout.write('\x07');
  }
}
