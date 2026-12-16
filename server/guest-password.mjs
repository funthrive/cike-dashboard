import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { hashGuestPassword } from './src/guest-share-policy.js';

if (!process.stdin.isTTY || !process.stderr.isTTY) {
  console.error('Run this command in an interactive local terminal. It does not accept a password argument or pipe.');
  process.exit(1);
}
const muted = new Writable({write(_chunk,_encoding,done){done();}});
const input = createInterface({input:process.stdin,output:muted,terminal:true});
try {
  process.stderr.write('Guest password (hidden) / 访客密码（不回显）: ');
  const password=await input.question('');
  process.stderr.write('\nRepeat / 再输一次: ');
  const confirmation=await input.question('');
  process.stderr.write('\n');
  if(password!==confirmation) throw new Error('Passwords did not match / 两次密码不同。');
  const passwordHash=await hashGuestPassword(password);
  console.log(JSON.stringify({mode:'password',passwordHash},null,2));
} catch(error) {
  console.error(error.message);
  process.exitCode=1;
} finally { input.close(); }
