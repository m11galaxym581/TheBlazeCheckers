"use strict";

const dns = require("dns").promises;
const https = require("https");
const { SocksProxyAgent } = require("socks-proxy-agent");
const { HttpsProxyAgent } = require("https-proxy-agent");
const { normalizeUserProxyUrl, isBlockedProxyHost, maskProxy } = require("./proxy_manager");

const TEST_URL = "https://web.whatsapp.com/favicon.ico";
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CONCURRENCY = 4;

function safeMask(rawUrl) {
    try { return maskProxy(String(rawUrl || "")); }
    catch (_) { return "Invalid proxy"; }
}

function friendlyError(err) {
    const code = String(err?.code || "");
    if (code === "ETIMEDOUT" || /timed? ?out/i.test(String(err?.message || ""))) return "Connection timed out.";
    if (code === "ENOTFOUND") return "Proxy hostname not found.";
    if (code === "ECONNREFUSED") return "Proxy connection refused.";
    if (code === "ECONNRESET") return "Proxy closed the connection.";
    if (code === "ERR_INVALID_PROTOCOL") return "Unsupported proxy protocol or invalid TLS response.";
    return String(err?.message || "Proxy test failed.")
        .replace(/\b(?:https?|socks[45]?):\/\/\S+/gi, "[proxy]")
        .slice(0, 180);
}

async function assertPublicProxyHost(normalizedUrl) {
    const hostname = new URL(normalizedUrl).hostname.replace(/^\[|\]$/g, "");
    let addresses;
    try {
        addresses = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch (err) {
        throw new Error(`Proxy hostname not found (${err.code || "DNS error"}).`);
    }
    if (!addresses.length) throw new Error("Proxy hostname did not resolve.");
    if (addresses.some(item => isBlockedProxyHost(item.address))) {
        throw new Error("Proxy resolves to a local/private address.");
    }
}

async function testProxy(rawUrl, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    const started = Date.now();
    const testedAt = new Date().toISOString();
    const masked = safeMask(rawUrl);
    let normalized;
    try {
        normalized = normalizeUserProxyUrl(rawUrl);
        await assertPublicProxyHost(normalized);
    } catch (err) {
        return { ok: false, error: friendlyError(err), masked, testedAt, latencyMs: Date.now() - started };
    }

    let agent;
    try {
        const protocol = new URL(normalized).protocol;
        agent = protocol.startsWith("socks")
            ? new SocksProxyAgent(normalized)
            : new HttpsProxyAgent(normalized);
    } catch (err) {
        return { ok: false, error: friendlyError(err), masked, testedAt, latencyMs: Date.now() - started };
    }

    return await new Promise(resolve => {
        let settled = false;
        const finish = result => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ ...result, masked, testedAt, latencyMs: Date.now() - started });
        };
        let request;
        const timer = setTimeout(() => {
            if (request) request.destroy(new Error("Proxy test timed out."));
            else finish({ ok: false, error: "Proxy test timed out." });
        }, Math.max(2_000, Math.min(30_000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS)));

        try {
            request = https.request(TEST_URL, {
                method: "HEAD",
                agent,
                headers: { "User-Agent": "WS-Checker-Proxy-Test/1.0" },
            }, response => {
                response.resume();
                const status = Number(response.statusCode || 0);
                if (status === 407) return finish({ ok: false, error: "Proxy authentication failed (HTTP 407)." });
                if (status >= 200 && status < 500) return finish({ ok: true, error: "", httpStatus: status });
                finish({ ok: false, error: `Proxy test returned HTTP ${status || "unknown"}.`, httpStatus: status });
            });
            request.on("error", err => finish({ ok: false, error: friendlyError(err) }));
            request.end();
        } catch (err) {
            finish({ ok: false, error: friendlyError(err) });
        }
    });
}

async function testProxyBatch(items, { concurrency = DEFAULT_CONCURRENCY, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    const list = Array.isArray(items) ? items : [];
    const results = new Array(list.length);
    const workerCount = Math.max(1, Math.min(10, Number(concurrency) || DEFAULT_CONCURRENCY));
    let cursor = 0;
    async function worker() {
        while (cursor < list.length) {
            const index = cursor++;
            const item = list[index];
            const rawUrl = typeof item === "string" ? item : item?.url;
            results[index] = await testProxy(rawUrl, { timeoutMs });
        }
    }
    await Promise.all(Array.from({ length: Math.min(workerCount, list.length) }, worker));
    return results;
}

module.exports = {
    testProxy,
    testProxyBatch,
    assertPublicProxyHost,
    TEST_URL,
    DEFAULT_TIMEOUT_MS,
    DEFAULT_CONCURRENCY,
};
