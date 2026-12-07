"use strict";

const http = require("http");
const https = require("https");

const upstream = new URL(process.env.WS_API_UPSTREAM || "https://ws-checker.richxguyy.com");
if (!["http:", "https:"].includes(upstream.protocol)) {
    throw new Error("WS_API_UPSTREAM must use HTTP or HTTPS.");
}

const port = Number(process.env.NODE_API_PORT || process.env.PORT || 3001);
const host = process.env.NODE_API_HOST || "127.0.0.1";
const hopByHop = new Set([
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailer", "transfer-encoding", "upgrade", "host", "content-length",
]);

function json(res, status, payload) {
    const body = Buffer.from(JSON.stringify(payload));
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": body.length,
        "Cache-Control": "no-store",
    });
    res.end(body);
}

const server = http.createServer((req, res) => {
    const requestUrl = new URL(req.url, "http://api.local");

    if (requestUrl.pathname === "/healthz") {
        return json(res, 200, { ok: true, service: "theblaze-checkers-api" });
    }

    if (requestUrl.pathname === "/") {
        return json(res, 200, {
            ok: true,
            service: "The Blaze Checkers API",
            docs: "https://ws-checker.richxguyy.com/docs",
            status: "https://status.richxguyy.com",
            endpoints: "https://api.richxguyy.com/api/*",
        });
    }

    if (requestUrl.pathname === "/docs") {
        res.writeHead(302, { Location: "https://ws-checker.richxguyy.com/docs", "Cache-Control": "no-store" });
        return res.end();
    }

    if (requestUrl.pathname !== "/api" && !requestUrl.pathname.startsWith("/api/")) {
        return json(res, 404, { ok: false, error: "API route not found." });
    }

    if (["key", "token", "api_key"].some((name) => requestUrl.searchParams.has(name))) {
        return json(res, 400, { ok: false, error: "Do not put API keys in URLs. Use Authorization: Bearer <key> or X-API-Key." });
    }

    const length = Number(req.headers["content-length"] || 0);
    if (Number.isFinite(length) && length > 15 * 1024 * 1024) {
        return json(res, 413, { ok: false, error: "Request body is too large." });
    }

    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) {
        if (!hopByHop.has(name.toLowerCase()) && value !== undefined) {
            headers[name] = value;
        }
    }
    headers.Host = upstream.host;
    headers["X-Forwarded-Host"] = req.headers.host || "api.richxguyy.com";
    headers["X-Forwarded-Proto"] = req.headers["x-forwarded-proto"] || "https";
    headers["X-Forwarded-For"] = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "";

    const path = upstream.pathname.replace(/\/$/, "") + requestUrl.pathname + requestUrl.search;
    const transport = upstream.protocol === "https:" ? https : http;
    const proxyReq = transport.request({
        protocol: upstream.protocol,
        hostname: upstream.hostname,
        port: upstream.port || (upstream.protocol === "https:" ? 443 : 80),
        method: req.method,
        path,
        headers,
        timeout: 30000,
    }, (proxyRes) => {
        const responseHeaders = {};
        for (const [name, value] of Object.entries(proxyRes.headers)) {
            if (!hopByHop.has(name.toLowerCase()) && value !== undefined) {
                responseHeaders[name] = value;
            }
        }
        responseHeaders["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0";
        responseHeaders.Pragma = "no-cache";
        res.writeHead(proxyRes.statusCode || 502, responseHeaders);
        if (req.method === "HEAD") {
            proxyRes.resume();
            return res.end();
        }
        proxyRes.pipe(res);
    });

    proxyReq.on("timeout", () => proxyReq.destroy(new Error("API upstream timed out.")));
    proxyReq.on("error", () => {
        if (!res.headersSent) {
            json(res, 502, { ok: false, error: "API upstream is unavailable." });
        } else {
            res.destroy();
        }
    });
    req.on("aborted", () => proxyReq.destroy());
    req.pipe(proxyReq);
});

server.listen(port, host, () => {
    console.log(`The Blaze Checkers API gateway listening on ${host}:${port}`);
    console.log(`API upstream: ${upstream.origin}`);
});
