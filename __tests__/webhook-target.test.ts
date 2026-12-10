import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import {
  sendWebhookRequest,
  vetWebhookUrl,
  webhookLogMessage,
  type AddressLookup,
  type ResolvedAddress,
} from "../lib/forms/safe-webhook";

const publicAddress: ResolvedAddress = { address: "93.184.216.34", family: 4 };

function lookupReturning(...addresses: ResolvedAddress[]): AddressLookup {
  return async () => addresses;
}

const blockedUrls = [
  "http://127.0.0.1/",
  "http://127.0.0.2/latest",
  "http://2130706433/",
  "http://0x7f000001/",
  "http://0177.0.0.1/",
  "http://127.1/",
  "http://0x7f.1/",
  "http://0/",
  "http://0.0.0.0/",
  "http://10.0.0.1/",
  "http://172.16.0.1/",
  "http://172.31.255.255/",
  "http://192.168.1.20/",
  "http://169.254.169.254/latest/meta-data/",
  "http://169.254.1.1/",
  "http://100.64.0.1/",
  "http://100.127.255.255/",
  "http://224.0.0.1/",
  "http://255.255.255.255/",
  "http://[::1]/",
  "http://[::]/",
  "http://[::ffff:127.0.0.1]/",
  "http://[::ffff:7f00:1]/",
  "http://[::ffff:a00:1]/",
  "http://[::ffff:a9fe:a9fe]/",
  "http://[::7f00:1]/",
  "http://[fc00::1]/",
  "http://[fd00:ec2::254]/",
  "http://[fd12:3456:789a::1]/",
  "http://[fe80::1]/",
  "http://[2002:7f00:1::]/",
  "http://[64:ff9b::7f00:1]/",
  "http://[64:ff9b:1::a00:1]/",
  "http://[64:ff9b:1:db8::808:808]/",
  "http://[2001:0:0:0:0:0:80ff:fffe]/",
  "http://localhost/",
  "http://localhost./",
  "http://metadata.google.internal/computeMetadata/v1/",
  "http://METADATA.GOOGLE.INTERNAL./",
  "http://metadata.goog/",
  "http://foo.internal/hook",
  "http://printer.local/hook",
  "http://metadata/",
  "http://user:pass@127.0.0.1/",
  "file:///etc/passwd",
  "gopher://example.com/",
  "http://127.0.0.1.nip.io/latest",
];

describe("vetWebhookUrl", () => {
  it.each(blockedUrls)("blocks %s", async (raw) => {
    const result = await vetWebhookUrl(raw, lookupReturning({ address: "127.0.0.1", family: 4 }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/invalid|blocked/) });
  });

  it("allows a public literal and a mapped public IPv6 address", async () => {
    await expect(vetWebhookUrl("https://8.8.8.8/hook")).resolves.toEqual({
      ok: true,
      target: {
        href: "https://8.8.8.8/hook",
        addresses: [{ address: "8.8.8.8", family: 4 }],
      },
    });
    await expect(vetWebhookUrl("http://[::ffff:8.8.8.8]/hook")).resolves.toEqual({
      ok: true,
      target: {
        href: "http://[::ffff:808:808]/hook",
        addresses: [{ address: "::ffff:808:808", family: 6 }],
      },
    });
    await expect(vetWebhookUrl("http://[2002:808:808::]/hook")).resolves.toMatchObject({
      ok: true,
    });
    await expect(vetWebhookUrl("http://172.15.255.255/")).resolves.toMatchObject({ ok: true });
    await expect(vetWebhookUrl("http://172.32.0.1/")).resolves.toMatchObject({ ok: true });
    await expect(vetWebhookUrl("http://100.63.255.255/")).resolves.toMatchObject({ ok: true });
    await expect(vetWebhookUrl("http://100.128.0.1/")).resolves.toMatchObject({ ok: true });
    await expect(vetWebhookUrl("http://[2606:4700:4700::1111]/")).resolves.toMatchObject({
      ok: true,
    });
  });

  it("blocks a hostname when any resolved address is private", async () => {
    const result = await vetWebhookUrl(
      "https://hooks.example.com/router",
      lookupReturning(publicAddress, { address: "10.0.0.8", family: 4 }),
    );
    expect(result).toEqual({ ok: false, reason: "blocked" });
  });

  it("pins every resolved public address", async () => {
    const v6: ResolvedAddress = { address: "2606:4700:4700::1111", family: 6 };
    const result = await vetWebhookUrl(
      "https://hooks.example.com/router",
      lookupReturning(publicAddress, v6),
    );
    expect(result).toEqual({
      ok: true,
      target: {
        href: "https://hooks.example.com/router",
        addresses: [publicAddress, v6],
      },
    });
  });

  it("stops a slow lookup when the deadline has passed", async () => {
    const result = await vetWebhookUrl(
      "https://hooks.example.com/router",
      () => new Promise(() => {}),
      AbortSignal.timeout(30),
    );
    expect(result).toEqual({ ok: false, reason: "blocked" });
  });

  it("blocks a hostname that does not resolve", async () => {
    const result = await vetWebhookUrl("https://hooks.example.com/router", async () => {
      throw new Error("ENOTFOUND");
    });
    expect(result).toEqual({ ok: false, reason: "blocked" });
  });
});

describe("sendWebhookRequest", () => {
  it("connects to the pinned address and does not follow a redirect", async () => {
    let hits = 0;
    let sawBody = "";
    const server = createServer((incoming, response) => {
      hits += 1;
      incoming.setEncoding("utf8");
      incoming.on("data", (chunk) => {
        sawBody += chunk;
      });
      response.writeHead(302, {
        location: "http://169.254.169.254/latest/meta-data/",
      });
      response.end("metadata-secret-token");
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const port = (server.address() as AddressInfo).port;

    try {
      const result = await sendWebhookRequest(
        {
          href: `http://does-not-resolve.invalid:${port}/hook`,
          addresses: [{ address: "127.0.0.1", family: 4 }],
        },
        JSON.stringify({ email: "ada@example.com" }),
      );
      expect(result).toEqual({ status: 302 });
      expect(hits).toBe(1);
      expect(sawBody).toBe(JSON.stringify({ email: "ada@example.com" }));
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});

describe("webhookLogMessage", () => {
  it("records only a status and a fixed failure message", () => {
    expect(webhookLogMessage({ delivered: false, status: 500 })).toEqual({
      error: "Webhook request failed.",
      status: 500,
    });
    expect(webhookLogMessage({ delivered: false })).toEqual({
      error: "Webhook request failed.",
    });
    expect(JSON.stringify(webhookLogMessage({ delivered: false, status: 500 }))).not.toContain(
      "metadata-secret-token",
    );
  });
});
