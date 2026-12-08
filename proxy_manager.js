"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("./config");
const { getDB, saveDB } = require("./database");

const USER_PROXY_PROTOCOLS = new Set(["http:", "https:", "socks:", "socks4:", "socks5:"]);
const DEFAULT_USER_PROXY_LIMIT = 3;
const MAX_USER_PROXY_LIMIT = 100;

function proxyFilePath() {
    const dyn = config.dynamic;
    // Rooted at the persistent data dir (Railway Volume) so the proxy list
    // survives redeploys; absolute PROXY_FILE overrides are passed through.
    return config.dataPath(process.env.PROXY_FILE || dyn.PROXY_FILE || "proxies.txt");
}

function loadProxyList() {
    const dyn = config.dynamic;
    const out = [];
    if (process.env.PROXY_URL) out.push(process.env.PROXY_URL.trim());
    const fp = proxyFilePath();
    if (fs.existsSync(fp)) {
        const lines = fs.readFileSync(fp, "utf-8").split(/\r?\n/)
            .map(x => x.trim()).filter(x => x && !x.startsWith("#"));
        out.push(...lines);
    }
    if (Array.isArray(dyn.PROXY_LIST)) out.push(...dyn.PROXY_LIST.map(String));
    return [...new Set(out)].filter(isValidProxyUrl);
}

function isValidProxyUrl(url) {
    try { const u = new URL(url); return USER_PROXY_PROTOCOLS.has(u.protocol); }
    catch (_) { return false; }
}

function proxyId(url) {
    return crypto.createHash("sha1").update(String(url)).digest("hex").slice(0, 12);
}

function maskProxy(url) {
    try {
        const u = new URL(url);
        return `${u.protocol}//${u.username ? "***:***@" : ""}${u.hostname}${u.port ? `:${u.port}` : ""}`;
    } catch (_) {
        return "Invalid proxy";
    }
}

function ensureProxyDB(db) {
    if (!db.meta) db.meta = {};
    if (!db.meta.proxyAssignments) db.meta.proxyAssignments = {};
    if (!db.meta.proxyHealth) db.meta.proxyHealth = {};
    if (!db.meta.userProxyAssignments || typeof db.meta.userProxyAssignments !== "object" || Array.isArray(db.meta.userProxyAssignments)) {
        db.meta.userProxyAssignments = {};
    }
    return db;
}

function userProxyPoolEnabled() {
    return config.dynamic.USER_PROXY_POOL !== false;
}

function getUserProxyLimit() {
    const value = Number(config.dynamic.USER_PROXY_LIMIT);
    if (!Number.isFinite(value)) return DEFAULT_USER_PROXY_LIMIT;
    return Math.max(1, Math.min(MAX_USER_PROXY_LIMIT, Math.floor(value)));
}

function proxyError(message, statusCode = 400) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

function isBlockedProxyHost(hostname) {
    let host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
    if (!host) return true;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) return true;

    if (host.includes(":")) {
        if (host === "::" || host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;
        if (host.startsWith("::ffff:")) host = host.slice(7);
        else return false;
    }

    const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!match) return false;
    const octets = match.slice(1).map(Number);
    if (octets.some(n => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return false;
}

function encodeProxyCredential(value) {
    const raw = String(value || "");
    try { return encodeURIComponent(decodeURIComponent(raw)); }
    catch (_) { return encodeURIComponent(raw); }
}

function normalizeUserProxyUrl(raw) {
    const value = String(raw || "").trim();
    if (!value || value.length > 2048) throw proxyError("Enter a valid proxy URL (maximum 2048 characters).");

    let candidate = value;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
        // Common proxy-list shorthand: host:port or host:port:user:pass.
        // Scheme-less entries default to HTTP; SOCKS proxies can use an explicit
        // socks5://user:pass@host:port URL instead.
        const parts = value.split(":");
        if (parts.length !== 2 && parts.length !== 4) {
            throw proxyError("Invalid proxy format. Use http://host:port, host:port, or host:port:user:pass.");
        }
        const host = parts[0].trim();
        const port = parts[1].trim();
        if (!host || /[\/\\?#@]/.test(host)) throw proxyError("Invalid proxy hostname.");
        if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw proxyError("Proxy port must be between 1 and 65535.");
        if (parts.length === 4) {
            const username = parts[2].trim();
            const password = parts[3];
            if (!username) throw proxyError("Proxy username is required when a password is provided.");
            candidate = `http://${encodeProxyCredential(username)}:${encodeProxyCredential(password)}@${host}:${port}`;
        } else {
            candidate = `http://${host}:${port}`;
        }
    }

    let url;
    try { url = new URL(candidate); }
    catch (_) { throw proxyError("Invalid proxy URL."); }
    if (!USER_PROXY_PROTOCOLS.has(url.protocol)) throw proxyError("Proxy protocol must be HTTP, HTTPS, SOCKS4, or SOCKS5.");
    if (!url.hostname) throw proxyError("Proxy hostname is required.");
    if (url.pathname && url.pathname !== "/") throw proxyError("Proxy URL must not contain a path.");
    if (url.search || url.hash) throw proxyError("Proxy URL must not contain query parameters or fragments.");
    if (isBlockedProxyHost(url.hostname)) throw proxyError("Local/private proxy addresses are not allowed.");
    return url.toString();
}

function userProxyKey(uid) {
    return crypto.createHash("sha256").update(`wschecker-user-proxy-v1:${config.WEB_SECRET}:${Number(uid)}`).digest();
}

function encryptUserProxyUrl(url, uid) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", userProxyKey(uid), iv);
    cipher.setAAD(Buffer.from(`user-proxy:${Number(uid)}`));
    const encrypted = Buffer.concat([cipher.update(String(url), "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

function decryptUserProxyUrl(payload, uid) {
    try {
        const buffer = Buffer.from(String(payload || ""), "base64");
        if (buffer.length < 29) return null;
        const iv = buffer.subarray(0, 12);
        const tag = buffer.subarray(12, 28);
        const encrypted = buffer.subarray(28);
        const decipher = crypto.createDecipheriv("aes-256-gcm", userProxyKey(uid), iv);
        decipher.setAAD(Buffer.from(`user-proxy:${Number(uid)}`));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    } catch (_) {
        return null;
    }
}

function fingerprintProxyUrl(url) {
    return crypto.createHash("sha256").update(String(url)).digest("hex");
}

function cleanProxyLabel(label, protocol) {
    const clean = String(label || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 60);
    return clean || `${protocol.replace(":", "").toUpperCase()} proxy`;
}

function publicUserProxyDto(proxy, assigned = 0) {
    return {
        id: proxy.id,
        label: proxy.label,
        masked: proxy.masked,
        protocol: proxy.protocol,
        createdAt: proxy.createdAt,
        lastUsedAt: proxy.lastUsedAt || null,
        lastTestedAt: proxy.lastTestedAt || null,
        lastTestOk: proxy.lastTestOk === true,
        lastTestError: proxy.lastTestError || "",
        testLatencyMs: Number(proxy.testLatencyMs || 0),
        assigned,
        health: {
            success: Number(proxy.health?.success || 0),
            fail: Number(proxy.health?.fail || 0),
            avgLatency: Number(proxy.health?.avgLatency || 0),
            lastError: proxy.health?.lastError || "",
            lastActive: proxy.health?.lastActive || null,
            cooldownUntil: proxy.health?.cooldownUntil || 0,
        },
    };
}

function listUserProxies(uid) {
    const db = ensureProxyDB(getDB());
    const user = db.users?.[Number(uid)];
    const proxies = Array.isArray(user?.proxies) ? user.proxies : [];
    const counts = {};
    for (const assignment of Object.values(db.meta.userProxyAssignments)) {
        if (Number(assignment?.uid) === Number(uid) && assignment?.proxyId) {
            counts[assignment.proxyId] = (counts[assignment.proxyId] || 0) + 1;
        }
    }
    return proxies.map(proxy => publicUserProxyDto(proxy, counts[proxy.id] || 0));
}

function getUserProxyStatus(uid) {
    const db = ensureProxyDB(getDB());
    const assignments = Object.entries(db.meta.userProxyAssignments)
        .filter(([, assignment]) => Number(assignment?.uid) === Number(uid))
        .map(([sessionId, assignment]) => ({
            sessionId,
            proxyId: assignment.proxyId,
            assignedAt: assignment.assignedAt,
        }));
    const proxies = listUserProxies(uid);
    return {
        enabled: userProxyPoolEnabled(),
        limit: getUserProxyLimit(),
        used: proxies.length,
        proxies,
        assignments,
    };
}

function hasUserProxy(uid, rawUrl) {
    try {
        const url = normalizeUserProxyUrl(rawUrl);
        const fingerprint = fingerprintProxyUrl(url);
        const user = getDB().users?.[Number(uid)];
        return Array.isArray(user?.proxies) && user.proxies.some(proxy => proxy.fingerprint === fingerprint);
    } catch (_) {
        return false;
    }
}

function addUserProxy(uid, rawUrl, label, testResult = null) {
    uid = Number(uid);
    if (!userProxyPoolEnabled()) throw proxyError("User proxy pool is disabled by the administrator.", 403);
    const db = ensureProxyDB(getDB());
    const user = db.users?.[uid];
    if (!user) throw proxyError("User not found.", 404);
    if (user.banned) throw proxyError("Banned accounts cannot add proxies.", 403);
    if (!Array.isArray(user.proxies)) user.proxies = [];

    const url = normalizeUserProxyUrl(rawUrl);
    const parsed = new URL(url);
    const fingerprint = fingerprintProxyUrl(url);
    if (user.proxies.some(proxy => proxy.fingerprint === fingerprint)) {
        throw proxyError("This proxy is already in your pool.", 409);
    }
    if (user.proxies.length >= getUserProxyLimit()) {
        throw proxyError(`Proxy limit reached (${getUserProxyLimit()}). Delete an existing proxy first.`, 409);
    }

    const proxy = {
        id: crypto.randomBytes(8).toString("hex"),
        label: cleanProxyLabel(label, parsed.protocol),
        urlEnc: encryptUserProxyUrl(url, uid),
        fingerprint,
        masked: maskProxy(url),
        protocol: parsed.protocol,
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
        lastTestedAt: testResult?.testedAt || null,
        lastTestOk: testResult?.ok === true,
        lastTestError: testResult?.ok ? "" : String(testResult?.error || "Proxy was not tested."),
        testLatencyMs: Number(testResult?.latencyMs || 0),
        health: { success: 0, fail: 0, totalLatency: 0, avgLatency: 0, lastError: "", lastActive: null, cooldownUntil: 0 },
    };
    user.proxies.unshift(proxy);
    saveDB(db);
    return publicUserProxyDto(proxy, 0);
}

function deleteUserProxy(uid, id) {
    uid = Number(uid);
    id = String(id || "");
    const db = ensureProxyDB(getDB());
    const user = db.users?.[uid];
    if (!user) throw proxyError("User not found.", 404);
    const proxies = Array.isArray(user.proxies) ? user.proxies : [];
    const before = proxies.length;
    user.proxies = proxies.filter(proxy => proxy.id !== id);
    if (user.proxies.length === before) throw proxyError("Proxy not found.", 404);
    for (const [sessionId, assignment] of Object.entries(db.meta.userProxyAssignments)) {
        if (Number(assignment?.uid) === uid && assignment?.proxyId === id) delete db.meta.userProxyAssignments[sessionId];
    }
    saveDB(db);
    return true;
}

function getProxyForSession(sessionId, uid) {
    uid = Number(uid);
    if (!sessionId || !uid || !userProxyPoolEnabled()) return null;
    const db = ensureProxyDB(getDB());
    const user = db.users?.[uid];
    if (!user || !Array.isArray(user.proxies) || user.proxies.length === 0) return null;

    const assignments = db.meta.userProxyAssignments;
    const existing = assignments[sessionId];
    if (existing && Number(existing.uid) !== uid) return null;
    if (existing) {
        const proxy = user.proxies.find(item => item.id === existing.proxyId);
        const url = proxy ? decryptUserProxyUrl(proxy.urlEnc, uid) : null;
        if (proxy && url) {
            proxy.lastUsedAt = new Date().toISOString();
            saveDB(db);
            return { id: proxy.id, url, masked: proxy.masked, uid, reused: true };
        }
        delete assignments[sessionId];
    }

    const counts = {};
    for (const assignment of Object.values(assignments)) {
        if (Number(assignment?.uid) === uid && assignment?.proxyId) counts[assignment.proxyId] = (counts[assignment.proxyId] || 0) + 1;
    }
    const now = Date.now();
    const candidates = user.proxies
        .filter(proxy => !(Number(proxy.health?.cooldownUntil || 0) > now))
        .sort((a, b) => (counts[a.id] || 0) - (counts[b.id] || 0));
    const usable = (candidates.length ? candidates : user.proxies)
        .map(proxy => ({ proxy, url: decryptUserProxyUrl(proxy.urlEnc, uid) }))
        .find(item => item.url);

    if (!usable) return null;
    const { proxy, url } = usable;
    proxy.lastUsedAt = new Date().toISOString();
    assignments[sessionId] = { uid, proxyId: proxy.id, assignedAt: new Date().toISOString() };
    saveDB(db);
    return { id: proxy.id, url, masked: proxy.masked, uid, reused: false };
}

function releaseProxy(sessionId, uid) {
    const db = ensureProxyDB(getDB());
    const assignment = db.meta.userProxyAssignments[sessionId];
    if (!assignment) return false;
    if (uid !== undefined && Number(assignment.uid) !== Number(uid)) return false;
    delete db.meta.userProxyAssignments[sessionId];
    saveDB(db);
    return true;
}

function markProxyResult(uid, proxyIdentifier, ok, latencyMs = 0, error = "") {
    uid = Number(uid);
    const db = ensureProxyDB(getDB());
    const user = db.users?.[uid];
    if (!user || !Array.isArray(user.proxies)) return false;
    const proxy = user.proxies.find(item => item.id === proxyIdentifier);
    if (!proxy) return false;
    const health = proxy.health || (proxy.health = { success: 0, fail: 0, totalLatency: 0, avgLatency: 0, lastError: "", lastActive: null, cooldownUntil: 0 });
    if (ok) health.success = Number(health.success || 0) + 1;
    else health.fail = Number(health.fail || 0) + 1;
    if (ok && latencyMs > 0) {
        health.totalLatency = Number(health.totalLatency || 0) + Number(latencyMs);
        health.avgLatency = Math.round(health.totalLatency / Math.max(1, Number(health.success || 0) + Number(health.fail || 0)));
    }
    health.lastActive = new Date().toISOString();
    health.lastError = ok ? "" : String(error || "proxy/node failure").slice(0, 160);
    if (ok) health.cooldownUntil = 0;
    else if (health.fail >= 3 && health.fail > health.success) health.cooldownUntil = Date.now() + 5 * 60 * 1000;
    proxy.lastUsedAt = health.lastActive;
    saveDB(db);
    return true;
}

function getAggregateUserProxyStatus() {
    const db = ensureProxyDB(getDB());
    let total = 0;
    let usersWithProxies = 0;
    for (const user of Object.values(db.users || {})) {
        const count = Array.isArray(user?.proxies) ? user.proxies.length : 0;
        total += count;
        if (count > 0) usersWithProxies++;
    }
    return {
        enabled: userProxyPoolEnabled(),
        limit: getUserProxyLimit(),
        total,
        usersWithProxies,
        assignments: Object.keys(db.meta.userProxyAssignments).length,
    };
}

// Legacy admin file-pool diagnostics remain read-only. User WhatsApp nodes
// never fall back to this shared pool.
function createAgent(proxyUrl) {
    if (!proxyUrl) return undefined;
    try {
        const protocol = new URL(proxyUrl).protocol;
        if (protocol.startsWith("socks")) {
            const { SocksProxyAgent } = require("socks-proxy-agent");
            return new SocksProxyAgent(proxyUrl);
        }
        const { HttpsProxyAgent } = require("https-proxy-agent");
        return new HttpsProxyAgent(proxyUrl);
    } catch (e) {
        console.error("⚠️ [Proxy] Agent creation failed:", e.message);
        return undefined;
    }
}

function getProxyStatus() {
    const db = ensureProxyDB(getDB());
    const proxies = loadProxyList();
    const assigned = db.meta.proxyAssignments || {};
    const assignedCounts = {};
    Object.values(assigned).forEach(a => { if (a?.url) assignedCounts[proxyId(a.url)] = (assignedCounts[proxyId(a.url)] || 0) + 1; });
    return {
        enabled: !!config.dynamic.ENABLE_PROXY,
        file: proxyFilePath(),
        total: proxies.length,
        proxies: proxies.map(url => ({ id: proxyId(url), masked: maskProxy(url), assigned: assignedCounts[proxyId(url)] || 0, health: db.meta.proxyHealth[proxyId(url)] || null })),
        assignments: Object.fromEntries(Object.entries(assigned).map(([sid, a]) => [sid, { id: proxyId(a.url), masked: maskProxy(a.url), assignedAt: a.assignedAt }])),
    };
}

module.exports = {
    loadProxyList,
    getProxyForSession,
    releaseProxy,
    markProxyResult,
    createAgent,
    getProxyStatus,
    maskProxy,
    proxyId,
    normalizeUserProxyUrl,
    isBlockedProxyHost,
    hasUserProxy,
    encryptUserProxyUrl,
    decryptUserProxyUrl,
    listUserProxies,
    getUserProxyStatus,
    addUserProxy,
    deleteUserProxy,
    getAggregateUserProxyStatus,
    getUserProxyLimit,
    userProxyPoolEnabled,
};
