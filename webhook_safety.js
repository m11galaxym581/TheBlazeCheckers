"use strict";

// Safe outbound webhook delivery:
// - HTTPS only in production
// - DNS answers are validated for every connection
// - private/loopback/link-local/reserved addresses are blocked for IPv4 and IPv6
// - redirects are never followed
// - every request has a hard timeout

const dns = require("dns").promises;
const http = require("http");
const https = require("https");
const net = require("net");
const crypto = require("crypto");

class WebhookSafetyError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = "WebhookSafetyError";
        this.status = status;
    }
}

const blocked = new net.BlockList();
for (const [addr, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
]) {
    blocked.addSubnet(addr, prefix, "ipv4");
}
for (const [addr, prefix] of [
    ["::", 128],
    ["::1", 128],
    ["64:ff9b::", 96],
    ["100::", 64],
    ["2001::", 32],
    ["2001:db8::", 32],
    ["2002::", 16],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8],
]) {
    blocked.addSubnet(addr, prefix, "ipv6");
}

function mappedIpv4(ip) {
    const lower = String(ip || "").toLowerCase();
    if (!lower.startsWith("::ffff:")) return null;
    const tail = lower.slice(7);
    if (net.isIP(tail) === 4) return tail;
    const match = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (!match) return null;
    const hi = parseInt(match[1], 16);
    const lo = parseInt(match[2], 16);
    return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

function isUnsafeIp(address) {
    const ip = String(address || "").trim();
    const family = net.isIP(ip);
    if (!family) return true;
    const mapped = family === 6 ? mappedIpv4(ip) : null;
    if (mapped) return isUnsafeIp(mapped);
    try {
        return blocked.check(ip, family === 6 ? "ipv6" : "ipv4");
    } catch (_) {
        return true;
    }
}

async function validateWebhookUrl(input, { allowHttp = process.env.NODE_ENV !== "production" } = {}) {
    let url;
    try {
        url = new URL(String(input || ""));
    } catch (_) {
        throw new WebhookSafetyError("Invalid webhook URL.");
    }
    if (!["http:", "https:"].includes(url.protocol)) {
        throw new WebhookSafetyError("Only HTTP(S) webhook URLs are allowed.");
    }
    if (url.protocol === "http:" && !allowHttp) {
        throw new WebhookSafetyError("HTTPS is required for webhooks in production.");
    }
    if (url.username || url.password) {
        throw new WebhookSafetyError("Webhook URLs must not contain embedded credentials.");
    }

    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    let addresses;
    try {
        addresses = net.isIP(hostname)
            ? [{ address: hostname, family: net.isIP(hostname) }]
            : await dns.lookup(hostname, { all: true, verbatim: true });
    } catch (_) {
        throw new WebhookSafetyError("Webhook hostname could not be resolved.");
    }
    if (!Array.isArray(addresses) || addresses.length === 0) {
        throw new WebhookSafetyError("Webhook hostname did not resolve to an address.");
    }
    if (addresses.some((entry) => isUnsafeIp(entry.address))) {
        throw new WebhookSafetyError("Unsafe webhook address.");
    }
    return url;
}

function safeLookup(hostname, _options, callback) {
    dns.lookup(hostname, { all: true, verbatim: true })
        .then((addresses) => {
            if (!addresses.length) return callback(new Error("Webhook hostname did not resolve."));
            if (addresses.some((entry) => isUnsafeIp(entry.address))) {
                return callback(new Error("Unsafe webhook address."));
            }
            callback(null, addresses[0].address, addresses[0].family);
        })
        .catch((err) => callback(err));
}

function signatureFor(secret, body, timestamp) {
    return crypto.createHmac("sha256", String(secret || "")).update(`${timestamp}.`).update(body).digest("hex");
}

async function safeWebhookFetch(input, payload, { secret = "", timeoutMs = 10000, allowHttp = process.env.NODE_ENV !== "production" } = {}) {
    const url = await validateWebhookUrl(input, { allowHttp });
    const body = Buffer.from(JSON.stringify(payload));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers = {
        "Content-Type": "application/json",
        "Content-Length": String(body.length),
        "User-Agent": "Blaze-Webhook/1.0",
        "X-Blaze-Timestamp": timestamp,
    };
    if (secret) headers["X-Blaze-Signature"] = `sha256=${signatureFor(secret, body, timestamp)}`;

    const transport = url.protocol === "https:" ? https : http;
    return new Promise((resolve, reject) => {
        const req = transport.request(url, {
            method: "POST",
            headers,
            lookup: safeLookup,
            timeout: Math.max(1000, Number(timeoutMs) || 10000),
        }, (res) => {
            const chunks = [];
            let size = 0;
            res.on("data", (chunk) => {
                size += chunk.length;
                if (size <= 64 * 1024) chunks.push(chunk);
            });
            res.on("end", () => resolve({
                ok: res.statusCode >= 200 && res.statusCode < 300,
                status: res.statusCode,
                body: Buffer.concat(chunks).toString("utf8").slice(0, 1024),
            }));
        });
        req.on("timeout", () => req.destroy(new Error("Webhook request timed out.")));
        req.on("error", reject);
        req.end(body);
    });
}

module.exports = {
    WebhookSafetyError,
    isUnsafeIp,
    validateWebhookUrl,
    safeWebhookFetch,
    signatureFor,
};
