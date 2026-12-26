"use strict";
const http = require("node:http");
const net = require("node:net");
const dns = require("node:dns").promises;

function destination(url) {
  const u = new URL(url);
  const host = u.hostname.replace(/\.$/, "");
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !host.includes(".") ||
    net.isIP(host) ||
    host.includes(":") ||
    /\.(localhost|local|internal|home|lan|arpa|onion|test|invalid)$/i.test(host)
  )
    throw Error("Only public HTTPS websites on port 443 are supported.");
  return u;
}
function publicIP(ip) {
  if (!net.isIPv4(ip)) return false;
  const [a, b, c] = ip.split(".").map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && [0, 2].includes(c)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}
// Resolve and connect to the same public address, including after redirects.
async function proxy() {
  const server = http.createServer((req, res) => res.writeHead(403).end());
  server.on("connect", async (req, client, head) => {
    client.on("error", () => client.destroy());
    try {
      if (!/^[a-z0-9.-]+:443$/i.test(req.url)) throw Error();
      const { hostname } = destination("https://" + req.url);
      const { address } = await dns.lookup(hostname, { family: 4 });
      if (!publicIP(address) || client.destroyed) throw Error();
      const remote = net.connect(443, address, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) remote.write(head);
        client.pipe(remote).pipe(client);
      });
      remote.setTimeout(90000, () => remote.destroy());
      remote.on("error", () => remote.destroy());
      remote.on("close", () => client.destroy());
      client.on("close", () => remote.destroy());
    } catch {
      client.destroy();
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  return { server: "http://127.0.0.1:" + server.address().port, bypass: "<-loopback>" };
}
function challenge(text) {
  return /verify (that )?you('re| are) (a )?human|i.m not a robot|unusual traffic from|complete the (security check|captcha)|أثبت أنك لست روبوت|التحقق من أنك إنسان|confirm this search was made by a human/i.test(
    text,
  );
}
module.exports = { destination, publicIP, proxy, challenge };
