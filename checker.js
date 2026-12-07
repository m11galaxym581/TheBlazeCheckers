// ============================================================
//   WS CHECKER v6 | checker.js (WebOnly)
//   Batched USync Checker Engine (1-Session 10k Optimized)
// ============================================================

"use strict";

const fs = require("fs");
const path = require("path");
const { appendHistory, getDB, saveDB, ensureWebhookSecret } = require("./database");
const { chunkArray } = require("./utils");
const config = require("./config");
const state = require("./state");
const { safeWebhookFetch } = require("./webhook_safety");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randBetween = (min, max) => min + Math.floor(Math.random() * Math.max(1, max - min + 1));

async function triggerWebhook(user, payload) {
    if (!user?.webhookUrl) return;
    const db = getDB();
    const uid = Number(user.id || payload?.userId || 0);
    const secret = user.webhookSecret || ensureWebhookSecret(uid) || "";
    let ok = false, status = 0, error = "";
    let host = "unknown";
    try { host = new URL(user.webhookUrl).hostname; } catch (_) {}
    try {
        const result = await safeWebhookFetch(user.webhookUrl, payload, { secret, timeoutMs: 10000 });
        ok = result.ok;
        status = result.status;
        if (!ok) error = `HTTP ${status}`;
    } catch (e) {
        error = e.message;
    }
    if (!db.meta) db.meta = {};
    if (!db.meta.webhookLogs) db.meta.webhookLogs = {};
    const key = String(uid);
    if (!db.meta.webhookLogs[key]) db.meta.webhookLogs[key] = [];
    db.meta.webhookLogs[key].unshift({ id: Date.now(), ts: new Date().toISOString(), ok, status, error, type: "scan_completed", host });
    db.meta.webhookLogs[key] = db.meta.webhookLogs[key].slice(0, 100);
    saveDB(db);
    console.log(`[Webhook] ${ok ? "Delivered" : "Failed"} scan_completed payload to ${host}${error ? `: ${error}` : ""}`);
}

function saveJobState(uid, data) {
    try {
        const payload = { ...data, updatedAt: new Date().toISOString() };
        const dir = path.join(config.DATA_ROOT, "job_state");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${uid}.json`), JSON.stringify(payload, null, 2));
        try { require("./pg_state").saveJob(uid, payload); } catch (_) {}
    } catch (_) {}
}

function normalizeScanMode(mode) {
    const m = String(mode || "").trim().toLowerCase();
    if (m === "fast_10k" || m === "turbo") return "fast_10k";
    if (m === "deep") return "deep";
    return "safe_10k";
}

function getModeProfile(mode, dynConfig = {}) {
    if (mode === "fast_10k") {
        return {
            mode: "fast_10k",
            label: "Turbo 10k USync",
            batchSize: 35,
            minGapMs: 200,
            maxGapMs: 420,
            cooldownEvery: 1500,
            cooldownMs: 5000,
            enrich: false,
        };
    }
    if (mode === "deep") {
        return {
            mode: "deep",
            label: "Deep Profile",
            batchSize: 15,
            minGapMs: 400,
            maxGapMs: 750,
            cooldownEvery: 500,
            cooldownMs: 8000,
            enrich: true,
        };
    }
    const batchSize = Math.max(10, Math.min(35, Number(dynConfig.USYNC_BATCH_SIZE) || 25));
    const minGapMs = Math.max(200, Number(dynConfig.USYNC_GAP_MIN_MS) || 450);
    const maxGapMs = Math.max(minGapMs + 50, Number(dynConfig.USYNC_GAP_MAX_MS) || 850);
    return {
        mode: "safe_10k",
        label: "Safe 10k USync",
        batchSize,
        minGapMs,
        maxGapMs,
        cooldownEvery: Math.max(250, Number(dynConfig.USYNC_COOLDOWN_EVERY) || 1000),
        cooldownMs: Math.max(2000, Number(dynConfig.USYNC_COOLDOWN_MS) || 10000),
        enrich: false,
    };
}

/**
 * Generates exact & regional normalized key candidates (BR/MX/AR 9th-digit rules)
 * strictly within the current batch to avoid false cross-number collisions.
 */
function candidateKeysForNumber(digits) {
    const keys = [digits];
    if (digits.startsWith("55") && digits.length === 13 && digits[4] === "9") {
        keys.push(digits.slice(0, 4) + digits.slice(5));
    } else if (digits.startsWith("55") && digits.length === 12) {
        keys.push(digits.slice(0, 4) + "9" + digits.slice(4));
    } else if (digits.startsWith("521") && digits.length === 13) {
        keys.push("52" + digits.slice(3));
    } else if (digits.startsWith("52") && !digits.startsWith("521") && digits.length === 12) {
        keys.push("521" + digits.slice(2));
    } else if (digits.startsWith("549") && digits.length === 13) {
        keys.push("54" + digits.slice(3));
    } else if (digits.startsWith("54") && !digits.startsWith("549") && digits.length === 12) {
        keys.push("549" + digits.slice(2));
    }
    return keys;
}

function matchUsyncResults(chunkNumbers, waResults) {
    const returnedByKey = new Map();
    for (const r of Array.isArray(waResults) ? waResults : []) {
        if (!r || !r.exists || !r.jid) continue;
        const jidDigits = String(r.jid).split("@")[0].split(":")[0].replace(/\D/g, "");
        if (!jidDigits) continue;
        returnedByKey.set(jidDigits, r);
    }

    const found = [];
    const missing = [];
    for (const num of chunkNumbers) {
        let hit = null;
        for (const k of candidateKeysForNumber(num)) {
            if (returnedByKey.has(k)) {
                hit = returnedByKey.get(k);
                break;
            }
        }
        if (hit) found.push({ num, jid: hit.jid });
        else missing.push(num);
    }
    return { found, missing };
}

function isBanError(err) {
    const code = err?.output?.statusCode || err?.status || err?.statusCode;
    const msg = String(err?.message || "").toLowerCase();
    return code === 401 || code === 403 || /ban|restrict|blocked/i.test(msg);
}

function isThrottleOrTransient(err) {
    const code = err?.output?.statusCode || err?.status || err?.statusCode;
    const msg = String(err?.message || "").toLowerCase();
    return code === 429 || code === 408 || code === 503 || /rate|overlimit|timeout|closed|connection|stream/i.test(msg);
}

async function queryUsyncChunkWithRetry(uid, sock, chunkNumbers, timeoutMs = 20000) {
    let attempts = 0;
    while (attempts < 2) {
        attempts++;
        try {
            const started = Date.now();
            const raw = await Promise.race([
                sock.onWhatsApp(...chunkNumbers),
                new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs)),
            ]);
            const latency = Date.now() - started;
            if (state.updateNodeHealth) state.updateNodeHealth(sock.user?.id || "node", latency);
            if (state.recordNodeResult) state.recordNodeResult(sock, true, latency);
            return Array.isArray(raw) ? raw : [];
        } catch (err) {
            if (state.recordNodeResult) state.recordNodeResult(sock, false, 0);
            if (isBanError(err)) throw err;
            if (attempts < 2 && isThrottleOrTransient(err)) {
                const waitMs = 15000 * attempts;
                state.updateWebState(uid, {
                    status: "Checking",
                    phaseNote: `Rate/network backoff pause (${Math.round(waitMs / 1000)}s) before retry...`,
                });
                await delay(waitMs);
                const fresh = state.getActiveSocksForUser(uid);
                if (fresh.length) sock = fresh[0];
                continue;
            }
            throw err;
        }
    }
    return [];
}

async function enrichMatches(sock, matchedList) {
    const out = [];
    for (const chunk of chunkArray(matchedList, 3)) {
        const rows = await Promise.all(chunk.map(async ({ num, jid }) => {
            let isBiz = false, about = "N/A", dp = "No DP";
            let bizCategory = "N/A", bizEmail = "N/A", bizWebsite = "N/A";
            try {
                const biz = await sock.getBusinessProfile(jid);
                if (biz) {
                    isBiz = true;
                    if (biz.category) bizCategory = biz.category;
                    if (biz.email) bizEmail = biz.email;
                    if (biz.website && biz.website.length) bizWebsite = biz.website[0];
                }
            } catch (_) {}
            try { about = (await sock.fetchStatus(jid))?.status || about; } catch (_) {}
            try { dp = await sock.profilePictureUrl(jid, "image"); } catch (_) {}
            return {
                num: "+" + num,
                isBiz,
                about,
                dp,
                bizCategory,
                bizEmail,
                bizWebsite,
            };
        }));
        out.push(...rows);
        await delay(randBetween(180, 360));
    }
    return out;
}

async function waitForActiveSocks(uid, maxWaitMs = 45000) {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
        if (state.getWebState(uid)?.status === "Cancelled") return [];
        const socks = state.getActiveSocksForUser(uid);
        if (socks.length > 0) return socks;
        state.updateWebState(uid, {
            status: "Paused",
            phaseNote: "Session reconnecting — holding queue safely...",
        });
        await delay(2000);
    }
    return [];
}

async function runHumanChecker(uid, numbers, initialSocks = [], options = {}) {
    const seen = new Set();
    const cleanNumbers = [];
    for (const raw of Array.isArray(numbers) ? numbers : []) {
        const d = String(raw || "").replace(/[^0-9]/g, "");
        if (d.length >= 7 && d.length <= 15 && !seen.has(d)) {
            seen.add(d);
            cleanNumbers.push(d);
        }
    }

    const total = cleanNumbers.length;
    const dynConfig = config.dynamic;
    const profile = getModeProfile(normalizeScanMode(options.mode), dynConfig);

    const reg = [];
    const unreg = [];
    const failed = [];
    let bizCount = 0;
    const startedAt = Date.now();
    let lastSaveAt = startedAt;
    let sinceCooldown = 0;

    state.lastResults[uid] = { reg, unreg, failed };
    saveJobState(uid, { status: "Running", mode: profile.mode, total, checked: 0, remaining: cleanNumbers, reg: [], unreg: [], failed: [], bizCount: 0 });

    if (!cleanNumbers.length) {
        state.updateWebState(uid, { status: "Error", error: "No valid phone numbers provided." });
        state.removeProcessing(uid);
        return;
    }

    const queue = [...cleanNumbers];
    let batchIdx = 0;
    let cursor = 0;
    let dynamicBatchSize = profile.batchSize;

    try {
        while (cursor < total) {
            if (state.getWebState(uid)?.status === "Cancelled") break;

            let socks = state.getActiveSocksForUser(uid);
            if (!socks.length && initialSocks.length && batchIdx === 0) socks = initialSocks;
            if (!socks.length) socks = await waitForActiveSocks(uid, 45000);

            if (!socks.length) {
                const pausedErr = "WhatsApp session went offline before completion. Remaining numbers saved — use Resume Job once reconnected.";
                if (state.pushUserNotification) state.pushUserNotification(uid, pausedErr, "error");
                state.updateWebState(uid, { status: "Error", error: pausedErr, phaseNote: "Session disconnected" });
                saveJobState(uid, { status: "Paused", mode: profile.mode, total, checked: cursor, remaining: queue.slice(cursor), reg, unreg, failed, bizCount });
                return;
            }

            if (batchIdx > 0 && profile.cooldownEvery > 0 && sinceCooldown >= profile.cooldownEvery) {
                const pauseSec = Math.round(profile.cooldownMs / 1000);
                state.updateWebState(uid, {
                    status: "Checking",
                    nodes: socks.length,
                    mode: profile.mode,
                    phaseNote: `Anti-ban safety pause (${pauseSec}s) after ${cursor.toLocaleString()} numbers...`,
                });
                await delay(profile.cooldownMs);
                sinceCooldown = 0;
                if (state.getWebState(uid)?.status === "Cancelled") break;
            }

            const slice = queue.slice(cursor, cursor + dynamicBatchSize);
            const nodeCount = socks.length;
            const sock = socks[batchIdx % nodeCount];
            batchIdx++;

            const totalChunksEst = Math.max(batchIdx, Math.ceil(total / Math.max(1, dynamicBatchSize)));
            state.updateWebState(uid, {
                status: "Checking",
                nodes: nodeCount,
                mode: profile.mode,
                phaseNote: `${profile.label}: batch ${batchIdx}/${totalChunksEst} (${slice.length} per USync · ${nodeCount} node${nodeCount > 1 ? "s" : ""})`,
            });

            try {
                const waResults = await queryUsyncChunkWithRetry(uid, sock, slice);
                const { found, missing } = matchUsyncResults(slice, waResults);

                if (profile.enrich && found.length) {
                    const enriched = await enrichMatches(sock, found);
                    for (const row of enriched) {
                        if (row.isBiz) bizCount++;
                        reg.push(row);
                    }
                } else {
                    for (const item of found) {
                        reg.push({ num: "+" + item.num, isBiz: false, about: "N/A", dp: "No DP" });
                    }
                }
                for (const m of missing) unreg.push("+" + m);
                // Recover batch size gradually toward configured target after clean query
                if (dynamicBatchSize < profile.batchSize) {
                    dynamicBatchSize = Math.min(profile.batchSize, dynamicBatchSize + 5);
                }
            } catch (err) {
                if (isBanError(err)) {
                    for (const n of slice) failed.push("+" + n);
                    cursor += slice.length;
                    const errTxt = `Session blocked/restricted by WhatsApp during check. Stopped safely at ${cursor}/${total}; remaining numbers saved.`;
                    if (state.pushUserNotification) state.pushUserNotification(uid, errTxt, "error");
                    state.updateWebState(uid, { status: "Error", error: errTxt, phaseNote: "Stopped on WhatsApp restriction" });
                    saveJobState(uid, { status: "Paused", mode: profile.mode, total, checked: cursor, remaining: queue.slice(cursor), reg, unreg, failed, bizCount });
                    return;
                }
                // Bisect failed chunk once down to smaller batches before marking failed
                if (slice.length > 5 && isThrottleOrTransient(err)) {
                    dynamicBatchSize = Math.max(5, Math.floor(slice.length / 2));
                    const mid = Math.ceil(slice.length / 2);
                    const subChunks = [slice.slice(0, mid), slice.slice(mid)];
                    for (const sub of subChunks) {
                        if (!sub.length) continue;
                        try {
                            await delay(2000);
                            const subRes = await queryUsyncChunkWithRetry(uid, sock, sub, 15000);
                            const { found, missing } = matchUsyncResults(sub, subRes);
                            for (const item of found) reg.push({ num: "+" + item.num, isBiz: false, about: "N/A", dp: "No DP" });
                            for (const m of missing) unreg.push("+" + m);
                        } catch (_) {
                            for (const n of sub) failed.push("+" + n);
                        }
                    }
                } else {
                    for (const n of slice) failed.push("+" + n);
                }
            }

            cursor += slice.length;
            sinceCooldown += slice.length;
            const checked = reg.length + unreg.length + failed.length;

            state.lastResults[uid] = { reg, unreg, failed };
            state.updateWebState(uid, {
                current: checked,
                reg: reg.length,
                unreg: unreg.length,
                failed: failed.length,
                bizCount,
                nodes: nodeCount,
                mode: profile.mode,
                status: "Checking",
            });

            if (Date.now() - lastSaveAt >= 5000 || cursor >= total) {
                lastSaveAt = Date.now();
                saveJobState(uid, {
                    status: "Running",
                    mode: profile.mode,
                    total,
                    checked,
                    remaining: queue.slice(cursor),
                    reg,
                    unreg,
                    failed,
                    bizCount,
                });
            }

            if (cursor < total && state.getWebState(uid)?.status !== "Cancelled") {
                const gapMs = randBetween(profile.minGapMs, profile.maxGapMs);
                // Multi-node pools step faster proportionally while per-socket cadence remains gentle
                await delay(Math.max(120, Math.round(gapMs / Math.max(1, nodeCount))));
            }
        }

        if (state.getWebState(uid)?.status !== "Cancelled") {
            const finalDuration = Date.now() - startedAt;
            state.updateWebState(uid, {
                current: total,
                reg: reg.length,
                unreg: unreg.length,
                failed: failed.length,
                bizCount,
                nodes: Math.max(1, state.getActiveSocksForUser(uid).length),
                mode: profile.mode,
                phaseNote: "Completed",
                status: "Completed",
            });
            appendHistory(uid, { total, reg: reg.length, unreg: unreg.length, failed: failed.length, bizCount, duration: finalDuration });
            saveJobState(uid, { status: "Completed", mode: profile.mode, total, checked: total, remaining: [], reg, unreg, failed, bizCount, duration: finalDuration });
            state.lastResults[uid] = { reg, unreg, failed };

            if (state.pushUserNotification) {
                state.pushUserNotification(uid, `Job completed (${profile.label}): ${reg.length} found, ${unreg.length} unregistered, ${failed.length} failed`, "success");
            }

            if (dynConfig.ENABLE_WEBHOOKS) {
                const db = getDB();
                const u = db.users[Number(uid)];
                if (u && u.webhookUrl) {
                    await triggerWebhook(u, {
                        event: "scan_completed",
                        userId: uid,
                        totalScanned: total,
                        registered: reg,
                        unregistered: unreg,
                        failed,
                        durationMs: finalDuration,
                        timestamp: new Date().toISOString(),
                    });
                }
            }
        }
    } catch (err) {
        console.error("[Checker Error]:", err);
        state.updateWebState(uid, { status: "Error", error: err.message });
        saveJobState(uid, { status: "Error", mode: profile.mode, total, checked: cursor, remaining: queue.slice(cursor), reg, unreg, failed, bizCount });
    } finally {
        if (state.getWebState(uid)?.status === "Cancelled") {
            saveJobState(uid, { status: "Cancelled", mode: profile.mode, total, checked: cursor, remaining: queue.slice(cursor), reg, unreg, failed, bizCount });
        }
        state.removeProcessing(uid);
    }
}

module.exports = { runHumanChecker, normalizeScanMode, getModeProfile, matchUsyncResults };
