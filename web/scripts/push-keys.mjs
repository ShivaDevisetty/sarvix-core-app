// Prints a new VAPID key pair for web push. Set them as secrets:
//   wrangler secret put VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
// Changing the keys later makes every browser subscribe again.
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");

const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]));
const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
console.log(`VAPID_PUBLIC_KEY="${b64url(await crypto.subtle.exportKey("raw", pair.publicKey))}"`);
console.log(`VAPID_PRIVATE_KEY="${jwk.d}"`);
