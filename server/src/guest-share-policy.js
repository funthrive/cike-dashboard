import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
const derive=promisify(scrypt);
const passwordPattern=/^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$/;
export function readGuestShare(value) {
  if (value === undefined || value?.mode === 'off') return { mode:'off' };
  if (value?.mode === 'public' && Object.keys(value).length === 1) return { mode:'public' };
  if (value?.mode === 'password' && Object.keys(value).length === 2 && passwordPattern.test(value.passwordHash ?? '')) {
    return { mode:'password', passwordHash:value.passwordHash };
  }
  throw new Error('Invalid guestShare configuration. Choose off, public, or password with a generated passwordHash.');
}

export async function hashGuestPassword(password, salt = randomBytes(16).toString('hex')) {
  if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') < 12 ||
      Buffer.byteLength(password, 'utf8') > 256) throw new Error('Guest passwords must be 12–256 UTF-8 bytes.');
  return 'scrypt-v1:' + salt + ':' + (await derive(password, Buffer.from(salt,'hex'), 32)).toString('hex');
}
