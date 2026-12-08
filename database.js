// ============================================================
//   WS CHECKER v6 | database.js
//   Advanced Database: VIP Tiers, Webhooks, Rotating Backups
// ============================================================

"use strict";

const fs   = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("./config");
const pgStore = require("./pg_store");

const PG_ENABLED = pgStore.enabled;
const DB_PATH = config.dataPath(config.DB_FILE);

// ── Default Schema ──────────────────────────────────────────
function defaultDB() {
    return {
        admins: [config.OWNER_ID],
        subscribers: [], // Normal PRO users
        vips: [],        // NEW: VIP / Reseller users
        users: {},
        sessionMeta: {},
        history: {},
        banned: [],
        dailyStats: {},
        vouchers: {},
        meta: { 
            version: 4, 
            maintenance: false, 
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        },
    };
}

// ── Schema repair / migrations (shared by file + PG paths) ──
// Returns { db, changed } — changed=true when a repair modified the document.
function parseUid(val) {
    if (typeof val === "number") return Number.isSafeInteger(val) && val > 0 ? val : null;
    const clean = String(val ?? "").trim().replace(/^#/, "");
    if (!/^[1-9]\d*$/.test(clean)) return null;
    const n = Number(clean);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normalizeUidArray(arr) {
    if (!Array.isArray(arr)) return { list: [], changed: true };
    const seen = new Set();
    const out = [];
    let changed = false;
    for (const item of arr) {
        const n = parseUid(item);
        if (!n || seen.has(n)) { changed = true; continue; }
        if (item !== n) changed = true;
        seen.add(n);
        out.push(n);
    }
    return { list: out, changed };
}

function repairDB(db) {
    let changed = false;
    const now = Date.now();
    if (!db.admins) { db.admins = [config.OWNER_ID]; changed = true; }
    if (!db.subscribers) { db.subscribers = []; changed = true; }
    if (!db.vips) { db.vips = []; changed = true; }
    if (!db.users) { db.users = {}; changed = true; }
    if (!db.sessionMeta) { db.sessionMeta = {}; changed = true; }
    if (!db.history) { db.history = {}; changed = true; }
    if (!db.banned) { db.banned = []; changed = true; }
    if (!db.vouchers) { db.vouchers = {}; changed = true; }
    if (!db.dailyStats) { db.dailyStats = {}; changed = true; }
    if (!db.meta) { db.meta = {}; changed = true; }
    if (!db.meta.userProxyAssignments || typeof db.meta.userProxyAssignments !== "object" || Array.isArray(db.meta.userProxyAssignments)) {
        db.meta.userProxyAssignments = {};
        changed = true;
    }
    if (db.meta.maintenance === undefined) { db.meta.maintenance = false; changed = true; }
    if (!db.meta.version) { db.meta.version = 5; changed = true; }
    if (!Array.isArray(db.owners)) { db.owners = [parseUid(config.OWNER_ID) || 1]; changed = true; }
    for (const [k, u] of Object.entries(db.users)) {
        const uid = parseUid(k);
        const isGhost = u && u.username === "NoUser" && u.name === "Unknown" && !u.passwordHash && !u.web_pass && !u.email;
        if (!uid || !u || typeof u !== "object" || isGhost) {
            delete db.users[k];
            changed = true;
            continue;
        }
        if (String(uid) !== k) {
            if (!db.users[uid]) db.users[uid] = u;
            delete db.users[k];
            changed = true;
        }
        if (Number(u.id) !== uid) { u.id = uid; changed = true; }
    }
    if (db.history && typeof db.history === "object") {
        for (const k of Object.keys(db.history)) {
            if (!parseUid(k)) { delete db.history[k]; changed = true; }
        }
    }
    for (const key of ["owners", "admins", "subscribers", "vips", "banned"]) {
        const norm = normalizeUidArray(db[key]);
        if (norm.changed) { db[key] = norm.list; changed = true; }
    }
    const primaryOwner = parseUid(config.OWNER_ID) || 1;
    if (!db.owners.includes(primaryOwner)) { db.owners.unshift(primaryOwner); changed = true; }
    if (!db.admins.includes(primaryOwner)) { db.admins.unshift(primaryOwner); changed = true; }
    for (const oid of db.owners) {
        if (!db.admins.includes(oid)) { db.admins.push(oid); changed = true; }
    }
    if (!db.meta.uidAliases || typeof db.meta.uidAliases !== "object") { db.meta.uidAliases = {}; changed = true; }
    if (!Array.isArray(db.meta.retiredUids)) { db.meta.retiredUids = []; changed = true; }
    if (!db.meta.uid8MigratedV1) {
        db.meta.uid8MigratedV1 = true;
        changed = true;
        const moveMap = {};
        for (const k of Object.keys(db.users)) {
            const oldUid = parseUid(k);
            if (!oldUid || oldUid === primaryOwner || oldUid >= 10000000) continue;
            const newUid = nextUserId(db);
            moveMap[oldUid] = newUid;
            const userCopy = { ...db.users[k], id: newUid, legacyUid: oldUid };
            delete db.users[k];
            db.users[newUid] = userCopy;
            db.meta.uidAliases[String(oldUid)] = newUid;
            if (!db.meta.retiredUids.includes(oldUid)) db.meta.retiredUids.push(oldUid);
        }
        const replaceUidArr = (arr) => {
            if (!Array.isArray(arr)) return [];
            const seen = new Set();
            const out = [];
            for (const x of arr) {
                const mapped = moveMap[Number(x)] || parseUid(x);
                if (mapped && !seen.has(mapped)) { seen.add(mapped); out.push(mapped); }
            }
            return out;
        };
        for (const key of ["owners", "admins", "subscribers", "vips", "banned"]) {
            db[key] = replaceUidArr(db[key]);
        }
        for (const u of Object.values(db.users)) {
            if (!u) continue;
            if (Array.isArray(u.notes)) {
                for (const n of u.notes) {
                    if (n && moveMap[Number(n.admin)]) n.admin = moveMap[Number(n.admin)];
                }
            }
            if (Array.isArray(u.payments)) {
                for (const p of u.payments) {
                    if (p && moveMap[Number(p.admin)]) p.admin = moveMap[Number(p.admin)];
                }
            }
        }
        if (db.history && typeof db.history === "object") {
            for (const [oldStr, newUid] of Object.entries(moveMap)) {
                if (db.history[oldStr] !== undefined) {
                    db.history[newUid] = db.history[oldStr];
                    delete db.history[oldStr];
                }
            }
        }
        if (db.sessionMeta && typeof db.sessionMeta === "object") {
            for (const meta of Object.values(db.sessionMeta)) {
                if (meta && moveMap[Number(meta.owner)]) meta.owner = moveMap[Number(meta.owner)];
            }
        }
        if (db.vouchers && typeof db.vouchers === "object") {
            for (const v of Object.values(db.vouchers)) {
                if (v && Array.isArray(v.usedBy)) v.usedBy = replaceUidArr(v.usedBy);
            }
        }
        if (Array.isArray(db.meta.tickets)) {
            for (const t of db.meta.tickets) {
                if (!t) continue;
                if (moveMap[Number(t.uid)]) t.uid = moveMap[Number(t.uid)];
                if (Array.isArray(t.messages)) {
                    for (const m of t.messages) {
                        if (m && moveMap[Number(m.authorUid)]) m.authorUid = moveMap[Number(m.authorUid)];
                    }
                }
            }
        }
        for (const mapKey of ["webhookLogs", "webSessions"]) {
            const m = db.meta[mapKey];
            if (m && typeof m === "object") {
                for (const [oldStr, newUid] of Object.entries(moveMap)) {
                    if (m[oldStr] !== undefined) {
                        m[String(newUid)] = m[oldStr];
                        delete m[oldStr];
                    }
                }
            }
        }
        if (db.meta.shares && typeof db.meta.shares === "object") {
            for (const sh of Object.values(db.meta.shares)) {
                if (sh && moveMap[Number(sh.uid)]) sh.uid = moveMap[Number(sh.uid)];
            }
        }
        if (Array.isArray(db.meta.auditLogs)) {
            for (const a of db.meta.auditLogs) {
                if (!a) continue;
                if (moveMap[Number(a.actor)]) a.actor = moveMap[Number(a.actor)];
                if (moveMap[Number(a.target)]) a.target = String(moveMap[Number(a.target)]);
            }
        }
        try {
            const jobDir = path.join(config.DATA_ROOT, "job_state");
            if (fs.existsSync(jobDir)) {
                for (const [oldStr, newUid] of Object.entries(moveMap)) {
                    const src = path.join(jobDir, `${oldStr}.json`);
                    const dst = path.join(jobDir, `${newUid}.json`);
                    if (fs.existsSync(src) && !fs.existsSync(dst)) fs.renameSync(src, dst);
                }
            }
        } catch (_) {}
    }

    // Auto-Expire PRO Users
    const subsBefore = db.subscribers.length;
    db.subscribers = db.subscribers.filter(uid => {
        const u = db.users[uid];
        return !(u && u.proExpiry && u.proExpiry < now);
    });
    if (db.subscribers.length !== subsBefore) changed = true;

    // Auto-Expire VIP Users
    const vipsBefore = db.vips.length;
    db.vips = db.vips.filter(uid => {
        const u = db.users[uid];
        return !(u && u.vipExpiry && u.vipExpiry < now);
    });
    if (db.vips.length !== vipsBefore) changed = true;

    return { db, changed };
}

// Encrypted, retention-managed backups are handled by backup.js and the
// owner-controlled scheduler in web_server.js. No plaintext DB copies are made.

// ── Core Read/Write ─────────────────────────────────────────
let _saveTimer = null, _pendingDB = null;

function getDB() {
    // PostgreSQL backend (active when DATABASE_URL is set AND connected)
    if (PG_ENABLED && pgStore.ready) {
        const live = pgStore.getMemory();
        if (live && typeof live === "object") {
            const { changed } = repairDB(live);
            if (changed) pgStore.saveToPG(live); // persist expiry cleanup once
            return live;
        }
    }
    // File fallback: no DATABASE_URL, PG still connecting, or PG init failed.
    try {
        if (!fs.existsSync(DB_PATH)) {
            fs.writeFileSync(DB_PATH, JSON.stringify(defaultDB(), null, 2), "utf-8");
        }
        const raw = fs.readFileSync(DB_PATH, "utf-8");
        const db = JSON.parse(raw);
        repairDB(db);
        return db;
    } catch (err) {
        console.error("⚠️ Database read error, loading default.", err.message);
        return defaultDB();
    }
}

function saveDB(db) {
    try {
        // A synchronous save carries the freshest state. Any older snapshot
        // still waiting in the debounce queue must be dropped — otherwise it
        // would fire ~50ms later and overwrite this newer write (this used to
        // silently revert plan grants: registerUser() queued a debounced save
        // with proExpiry:null, then extendPlanStack() wrote the new expiry,
        // and the stale snapshot clobbered it).
        _cancelPendingSave();
        if (!db.meta) db.meta = {};
        db.meta.updatedAt = new Date().toISOString();
        if (PG_ENABLED && pgStore.ready) {
            pgStore.saveToPG(db);
            return;
        }
        fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), "utf-8");
    } catch (e) { console.error("❌ Save error:", e.message); }
}

function saveDBDebounced(db) {
    _pendingDB = db;
    if (_saveTimer) clearTimeout(_saveTimer);
    _saveTimer = setTimeout(() => {
        if (_pendingDB) saveDB(_pendingDB);
        _pendingDB = null; _saveTimer = null;
    }, 50);
}

// ── Boot hook: connect Postgres (if configured) before the app starts ──
async function initDB() {
    if (!PG_ENABLED) return "file";
    const ok = await pgStore.initPGStore({ migrateJsonPath: fs.existsSync(DB_PATH) ? DB_PATH : null });
    if (ok) {
        let live = pgStore.getMemory();
        if (!live) { live = defaultDB(); pgStore.saveToPG(live); }
        else {
            const { changed } = repairDB(live);
            if (changed) pgStore.saveToPG(live);
        }
        warnStorageIfEphemeral();
        return "postgres";
    }
    warnStorageIfEphemeral();
    return "file";
}

// Block until every queued DB write reached Postgres (graceful shutdown)
async function syncDB() {
    if (!PG_ENABLED) return true;
    return pgStore.syncPG();
}

// Which backend is effectively serving reads/writes right now?
function dbBackend() {
    return (PG_ENABLED && pgStore.ready) ? "postgres" : "file";
}

// One-stop storage-health summary (used by boot guard + /api endpoints).
// Railway's filesystem is ephemeral: data only survives redeploys when at
// least ONE durable layer is configured:
//   * Railway Volume (RAILWAY_VOLUME_MOUNT_PATH) — covers the file backend
//     AND the session folders; or
//   * PostgreSQL (DATABASE_URL) — the whole app state lives in Postgres:
//     DB document (users/tiers/vouchers/history/sessionMeta…), WhatsApp
//     node auth (wa:<id> rows), force-join channels + limits (dynamic),
//     job state, proxies.txt mirror — no files needed at all.
function storageInfo() {
    const volumeMounted = !!String(process.env.RAILWAY_VOLUME_MOUNT_PATH || "").trim();
    const renderDisk = Object.keys(process.env).some((key) => key.startsWith("RENDER_") && key.includes("DISK"));
    const explicitDataDir = !!String(process.env.DATA_DIR || "").trim();
    const pgConnected = pgStore.enabled && pgStore.ready;
    const dataRoot = config.DATA_ROOT;
    const diskDurable = volumeMounted || renderDisk || explicitDataDir || (!config.isRailway && !config.isRender);
    return {
        backend: dbBackend(),          // "postgres" | "file"
        dataRoot,
        volumeMounted,                 // Railway volume env detected
        pgConnected,                   // Postgres connected at boot
        dataRootDurable: diskDurable,
        durable: diskDurable || pgConnected,
    };
}

// ── Durability guard (run after every PG init attempt) ─────────
// Shout clearly (logs + public status API) when a Railway deploy has no
// persistent layer configured, so an operator notices BEFORE the next
// redeploy silently wipes users/sessions/force-join/vouchers again.
function warnStorageIfEphemeral() {
    if (!config.isRailway && !config.isRender) return;
    const sInfo = storageInfo();
    if (sInfo.durable) {
        console.log(`💾 [DB] Persistent storage OK — Postgres${sInfo.volumeMounted ? " + Volume" : ""}.`);
        return;
    }
    const bar = "=".repeat(70);
    console.warn(`\n${bar}`);
    console.warn("[STORAGE] DATA IS NOT PERSISTENT — EVERY REDEPLOY WIPES ALL DATA");
    console.warn(bar);
    console.warn(`Backend: ${sInfo.backend} | Data root: ${sInfo.dataRoot} | Volume: not detected | Postgres: not connected`);
    console.warn("");
    console.warn("The hosted filesystem is ephemeral. Restarts/redeploys currently destroy:");
    console.warn("users + PRO/VIP tiers, vouchers, history, WhatsApp node sessions,");
    console.warn("proxies, job state, proxy file and backups.");
    console.warn("");
    console.warn("FIX — do one of these:");
    console.warn("  A) Attach Railway PostgreSQL to this project (recommended): Railway");
    console.warn("     auto-injects DATABASE_URL. The app then stores EVERYTHING in");
    console.warn("     Postgres — users, sessions, force-join, jobs — no volume needed.");
    console.warn("  B) Attach a Volume to this service and mount it at: " + sInfo.dataRoot);
    console.warn("     Railway → your service → Volumes → New Volume → Mount path = " + sInfo.dataRoot);
    console.warn("");
    console.warn("Verify after deploying: GET /api/public-status → \"storage\" shows");
    console.warn('"durable": true.');
    console.warn(bar + "\n");
}

// Restore a full DB document (admin backup-restore). Works on both backends.
function restoreDatabase(obj) {
    const db = (obj && typeof obj === "object") ? obj : defaultDB();
    if (PG_ENABLED && pgStore.ready) { pgStore.saveToPG(db); return "postgres"; }
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), "utf-8");
    return "file";
}

// ── User Management ─────────────────────────────────────────
function registerUser(from) {
    const db = getDB(); const uid = Number(from.id);
    if (!db.users[uid]) {
        db.users[uid] = { 
            id: uid, 
            username: from.username || "NoUser", 
            name: from.first_name || "Unknown", 
            count: 0, 
            banned: false, 
            web_pass: "", 
            apiKey: null, 
            webhookUrl: null, // NEW: Webhook logic
            lang: "en",
            proExpiry: null, 
            vipExpiry: null,
            joinedAt: new Date().toISOString(),
            lastSeen: new Date().toISOString()
        };
        saveDB(db);
    } else {
        db.users[uid].lastSeen = new Date().toISOString();
        if (from.first_name) db.users[uid].name = from.first_name;
        if (from.username) db.users[uid].username = from.username;
        saveDBDebounced(db);
    }
    return db;
}

// ── Support Desk Session (opt-in, persisted per user) ───────
// Records whether the user has an *open* support chat so that a
// redeploy/restart between tapping 💬 Support and typing a message
// never drops the user back to the generic handler.
function openSupport(uid) {
    const db = getDB(); uid = Number(uid);
    if (!db.users[uid]) db.users[uid] = { id: uid, username: "User", name: "User", count: 0, banned: false, lang: "en", joinedAt: new Date().toISOString() };
    db.users[uid].supportOpen = true;
    _cancelPendingSave(); // drop any older snapshot that could overwrite this
    saveDB(db); // sync — getDB() re-reads the store, so flush immediately
    return true;
}
function _cancelPendingSave() {
    if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
    _pendingDB = null;
}
function isSupportOpen(uid) {
    const u = getDB().users[Number(uid)];
    return !!(u && u.supportOpen);
}
function closeSupport(uid) {
    const db = getDB(); uid = Number(uid);
    if (db.users[uid] && db.users[uid].supportOpen) {
        delete db.users[uid].supportOpen;
        _cancelPendingSave(); // drop any older snapshot that could overwrite this
        saveDB(db); // sync flush
    }
    return true;
}

// ── Webhook Management ──────────────────────────────────────
function setWebhook(uid, url) {
    const db = getDB(); uid = Number(uid);
    if (db.users[uid]) { db.users[uid].webhookUrl = url; saveDB(db); return true; }
    return false;
}

function ensureWebhookSecret(uid) {
    const db = getDB();
    uid = Number(uid);
    const user = db.users[uid];
    if (!user) return null;
    if (!user.webhookSecret) {
        user.webhookSecret = crypto.randomBytes(24).toString("hex");
        saveDB(db);
    }
    return user.webhookSecret;
}

// ── Voucher System (Promo Codes) ────────────────────────────
// Type: 'PRO' or 'VIP'
function createVoucher(type, days, count = 1, opts = {}) {
    const db = getDB(); 
    const code = opts.code || ("BLAZE" + type + "-" + crypto.randomBytes(4).toString("hex").toUpperCase());
    db.vouchers[code] = { type, days, uses: count, usedBy: [], disabled: false, createdAt: new Date().toISOString(), expiresAt: opts.expiresAt || null }; 
    saveDB(db); 
    return code;
}

function redeemVoucher(uid, code) {
    const db = getDB(); uid = Number(uid);
    if (!db.vouchers[code] || db.vouchers[code].uses <= 0 || db.vouchers[code].usedBy.includes(uid)) return null;
    const v = db.vouchers[code];
    if (v.disabled || (v.expiresAt && Date.now() > Number(v.expiresAt))) return null;
    
    v.uses--; 
    v.usedBy.push(uid); 
    saveDB(db);
    
    if (v.type === 'VIP') addVIP(uid, v.days);
    else addSubscriber(uid, v.days);
    
    return { type: v.type, days: v.days };
}

// ── Analytics ───────────────────────────────────────────────
function updateDailyStats(t, r, u) {
    const db = getDB(); const d = new Date().toISOString().split("T")[0];
    if (!db.dailyStats[d]) db.dailyStats[d] = { total: 0, reg: 0, unreg: 0 };
    db.dailyStats[d].total += t; db.dailyStats[d].reg += r; db.dailyStats[d].unreg += u;
    saveDB(db);
}

function appendHistory(uid, res) {
    const db = getDB();
    if (!db.history[uid]) db.history[uid] = [];
    db.history[uid].unshift({ 
        date: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }), 
        total: res.total, reg: res.reg, unreg: res.unreg, failed: res.failed || 0, isBiz: res.bizCount || 0 
    });
    if (db.history[uid].length > config.MAX_HISTORY) db.history[uid] = db.history[uid].slice(0, config.MAX_HISTORY);

    // Update daily stats on the same DB object to avoid overwriting by stale saves.
    const d = new Date().toISOString().split("T")[0];
    if (!db.dailyStats[d]) db.dailyStats[d] = { total: 0, reg: 0, unreg: 0 };
    db.dailyStats[d].total += res.total;
    db.dailyStats[d].reg += res.reg;
    db.dailyStats[d].unreg += res.unreg;
    saveDB(db);
}

// ── Permissions & Roles ─────────────────────────────────────
const isOwner = (uid) => {
    const n = Number(uid);
    if (!n) return false;
    if (n === config.OWNER_ID) return true;
    const db = getDB();
    return Array.isArray(db.owners) && db.owners.map(Number).includes(n);
};
const isAdmin = (uid) => {
    const n = Number(uid);
    return getDB().admins.includes(n) || isOwner(n);
};
const isFreeMode = () => String(config.dynamic.SYSTEM_MODE || "subscription").toLowerCase() === "free";
// Admin/Owner keep full access rights. Free Mode makes every user eligible.
const isVIP = (uid) => { const db = getDB(); return db.vips.includes(Number(uid)) || isAdmin(uid); };
const isSub = (uid) => {
    if (isFreeMode()) return true;
    const db = getDB();
    return db.subscribers.includes(Number(uid)) || isVIP(uid);
};
const isBanned = (uid) => !isOwner(uid) && getDB().users[Number(uid)]?.banned === true;

// ── Role Management ─────────────────────────────────────────
function addAdmin(uid) {
    const db = getDB();
    uid = parseUid(uid);
    if (!uid || !db.users[uid]) return false;
    if (!db.admins.includes(uid)) { db.admins.push(uid); saveDB(db); }
    return true;
}
function removeAdmin(uid) {
    const db = getDB();
    uid = parseUid(uid);
    if (!uid || isOwner(uid)) return false;
    db.admins = db.admins.filter(i => Number(i) !== uid);
    saveDB(db);
    return true;
}
function addOwner(uid) {
    const db = getDB();
    uid = parseUid(uid);
    if (!uid || !db.users[uid]) return false;
    if (!Array.isArray(db.owners)) db.owners = [parseUid(config.OWNER_ID) || 1];
    if (!db.owners.includes(uid)) db.owners.push(uid);
    if (!db.admins.includes(uid)) db.admins.push(uid);
    saveDB(db);
    return true;
}
function removeOwner(uid) {
    const db = getDB();
    uid = parseUid(uid);
    const primaryOwner = parseUid(config.OWNER_ID) || 1;
    if (!uid || uid === primaryOwner) return false;
    db.owners = (db.owners || []).filter(i => Number(i) !== uid);
    saveDB(db);
    return true;
}

// NOTE: grants STACK on any remaining time (matching extendPlanStack and the
// shop's "renewals stack" promise). These used to do an absolute
// `Date.now() + days`, so redeeming a voucher or running /addpro on a user who
// still had time left could silently SHORTEN their paid plan.
function addSubscriber(uid, days = 30) {
    const db = getDB(); uid = Number(uid); if (!db.users[uid]) return false;
    const now = Date.now();
    const cur = Number(db.users[uid].proExpiry) || 0;
    const base = cur > now ? cur : now;
    db.users[uid].proExpiry = base + Number(days) * 86400000;
    if (!db.subscribers.includes(uid)) db.subscribers.push(uid);
    saveDB(db); return true;
}

// Subtract time from a plan (used by refunds). Only drops the tier once the
// remaining time actually runs out — refunding ONE of several stacked
// purchases must not erase the rest of the user's paid access.
function revokePlanDays(uid, tier, days) {
    const db = getDB(); uid = Number(uid);
    if (!db.users[uid]) return null;
    const now = Date.now();
    const isVip = String(tier).toUpperCase() === "VIP";
    const field = isVip ? "vipExpiry" : "proExpiry";
    const cur = Number(db.users[uid][field]) || 0;
    const next = cur - Number(days) * 86400000;
    if (next > now) {
        db.users[uid][field] = next;
    } else {
        db.users[uid][field] = null;
        if (isVip) db.vips = db.vips.filter(i => i !== uid);
        else db.subscribers = db.subscribers.filter(i => i !== uid);
    }
    saveDB(db);
    return db.users[uid][field];
}
function removeSubscriber(uid) {
    const db = getDB(); uid = Number(uid);
    db.subscribers = db.subscribers.filter(i => i !== uid);
    if(db.users[uid]) db.users[uid].proExpiry = null; saveDB(db);
}

// NEW: VIP Management  (stacks on remaining time — see addSubscriber note)
function addVIP(uid, days = 30) {
    const db = getDB(); uid = Number(uid); if (!db.users[uid]) return false;
    const now = Date.now();
    const cur = Number(db.users[uid].vipExpiry) || 0;
    const base = cur > now ? cur : now;
    db.users[uid].vipExpiry = base + Number(days) * 86400000;
    if (!db.vips.includes(uid)) db.vips.push(uid);
    saveDB(db); return true;
}
function removeVIP(uid) {
    const db = getDB(); uid = Number(uid);
    db.vips = db.vips.filter(i => i !== uid);
    if(db.users[uid]) db.users[uid].vipExpiry = null; saveDB(db);
}

// Ensure a numeric uid exists in db.users (minimal record). Returns the user
// row AND persists, so it is safe to use standalone (single getDB under the hood).
// For multi-field mutations prefer extendPlanStack (self-contained on one db).
function ensureUserRow(uid) {
    const db = getDB(); uid = Number(uid);
    if (!db.users[uid]) {
        db.users[uid] = {
            id: uid, username: "NoUser", name: "User", count: 0, banned: false,
            web_pass: "", apiKey: null, webhookUrl: null, lang: "en",
            proExpiry: null, vipExpiry: null,
            joinedAt: new Date().toISOString(), lastSeen: new Date().toISOString()
        };
        saveDB(db);
    }
    return db.users[uid];
}

function extendPlanStack(uid, tier, days) {
    const db = getDB(); uid = Number(uid);
    if (!db.users[uid]) {
        db.users[uid] = {
            id: uid, username: "NoUser", name: "User", count: 0, banned: false,
            web_pass: "", apiKey: null, webhookUrl: null, lang: "en",
            proExpiry: null, vipExpiry: null,
            joinedAt: new Date().toISOString(), lastSeen: new Date().toISOString()
        };
    }
    const u = db.users[uid];
    const ms = Number(days) * 86400000;
    const now = Date.now();
    let expiry;
    if (String(tier).toUpperCase() === "VIP") {
        const base = (u.vipExpiry && Number(u.vipExpiry) > now) ? Number(u.vipExpiry) : now;
        expiry = base + ms;
        u.vipExpiry = expiry;
        if (!db.vips.includes(uid)) db.vips.push(uid);
    } else {
        const base = (u.proExpiry && Number(u.proExpiry) > now) ? Number(u.proExpiry) : now;
        expiry = base + ms;
        u.proExpiry = expiry;
        if (!db.subscribers.includes(uid)) db.subscribers.push(uid);
    }
    saveDB(db);
    return expiry;
}

function banUser(uid) { const db = getDB(); uid = Number(uid); if (isOwner(uid)) return; if (db.users[uid]) db.users[uid].banned = true; if (!db.banned.includes(uid)) db.banned.push(uid); saveDB(db); }
function unbanUser(uid) { const db = getDB(); uid = Number(uid); if (db.users[uid]) db.users[uid].banned = false; db.banned = db.banned.filter(i => i !== uid); saveDB(db); }

function saveSessionMeta(sid, o, t, extra = {}) {
    const db = getDB();
    const previous = db.sessionMeta[sid] || {};
    db.sessionMeta[sid] = { ...previous, owner: o, type: t, connectedAt: new Date().toISOString(), ...extra };
    saveDB(db);
}
function deleteSessionMeta(sid) { const db = getDB(); delete db.sessionMeta[sid]; saveDB(db); }

function makeApiKey() {
    return "BLAZE-" + crypto.randomBytes(16).toString("hex").toUpperCase();
}

function generateApiKey(uid, expiresInDays = null) {
    const db = getDB(); uid = Number(uid); if (!db.users[uid]) return null;
    const key = makeApiKey();
    db.users[uid].apiKey = key;
    db.users[uid].apiKeyCreatedAt = new Date().toISOString();
    db.users[uid].apiKeyExpiry = expiresInDays ? Date.now() + Number(expiresInDays) * 86400000 : null;
    saveDB(db); return key;
}
function getUidByApiKey(k) {
    const db = getDB();
    for (let id of Object.keys(db.users)) {
        const u = db.users[id];
        if (u.apiKey === k) {
            if (u.apiKeyExpiry && Date.now() > Number(u.apiKeyExpiry)) return null;
            return Number(id);
        }
        if (Array.isArray(u.apiKeys)) {
            const extra = u.apiKeys.find(x => x.key === k && x.active !== false && (!x.expiresAt || Date.now() <= Number(x.expiresAt)));
            if (extra) return Number(id);
        }
    }
    return null;
}
function hashWebPass(pass) {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.createHash("sha256").update(`${salt}:${pass}`).digest("hex");
    return `sha256$${salt}$${hash}`;
}

function verifyWebPass(stored, input) {
    if (!stored || !input) return false;
    const pass = String(input).trim().toUpperCase();
    // Backward compatibility for legacy plaintext web_pass values.
    if (!String(stored).startsWith("sha256$")) return stored === pass;
    const [, salt, hash] = String(stored).split("$");
    if (!salt || !hash) return false;
    const candidate = crypto.createHash("sha256").update(`${salt}:${pass}`).digest("hex");
    try { return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(candidate, "hex")); }
    catch (_) { return false; }
}

function generateWebPass(uid) {
    const db = getDB();
    uid = parseUid(uid);
    if (!uid || !db.users[uid]) return null;
    // 96 bits of entropy, stored with the same scrypt format as user-chosen passwords.
    const pass = crypto.randomBytes(12).toString("base64url");
    db.users[uid].passwordHash = hashUserPassword(pass);
    db.users[uid].web_pass = "";
    saveDB(db);
    return pass;
}

// ── Web-Only Password & Account Auth ────────────────────────
function hashUserPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(String(password), salt, 32).toString("hex");
    return `scrypt$${salt}$${derived}`;
}

function verifyUserPassword(user, inputPassword) {
    if (!user || !inputPassword) return false;
    const raw = String(inputPassword);
    if (user.passwordHash && String(user.passwordHash).startsWith("scrypt$")) {
        const [, salt, hash] = String(user.passwordHash).split("$");
        if (!salt || !hash) return false;
        try {
            const candidate = crypto.scryptSync(raw, salt, 32);
            return crypto.timingSafeEqual(Buffer.from(hash, "hex"), candidate);
        } catch (_) {
            return false;
        }
    }
    if (user.web_pass) return verifyWebPass(user.web_pass, raw);
    return false;
}

function resolveEffectiveUid(db, rawUid) {
    const uid = parseUid(rawUid);
    if (!uid) return null;
    if (db?.users?.[uid]) return uid;
    const aliased = parseUid(db?.meta?.uidAliases?.[String(uid)]);
    if (aliased && db?.users?.[aliased]) return aliased;
    return null;
}

function findUserByLogin(identifier) {
    const db = getDB();
    const raw = String(identifier || "").trim();
    if (!raw) return null;
    const uid = resolveEffectiveUid(db, raw);
    if (uid && db.users[uid]) {
        return db.users[uid];
    }
    const clean = raw.replace(/^@+/, "");
    if (!clean) return null;
    const lower = clean.toLowerCase();
    for (const u of Object.values(db.users || {})) {
        if (!u) continue;
        if (u.username && String(u.username).trim().replace(/^@+/, "").toLowerCase() === lower) return u;
        if (u.email && String(u.email).trim().toLowerCase() === lower) return u;
    }
    return null;
}

function resolveUser(identifier) {
    return findUserByLogin(identifier);
}

function nextUserId(db) {
    const retired = new Set((db?.meta?.retiredUids || []).map(Number));
    const aliases = db?.meta?.uidAliases || {};
    for (let i = 0; i < 200; i++) {
        const candidate = crypto.randomInt(10000000, 100000000);
        if (db?.users?.[candidate] || retired.has(candidate) || aliases[String(candidate)]) continue;
        if (!db.meta) db.meta = {};
        db.meta.lastUid = candidate;
        return candidate;
    }
    return crypto.randomInt(10000000, 100000000);
}

function registerWebUser({ username, password, name = "", email = "" }) {
    const db = getDB();
    const cleanUser = String(username || "").trim().replace(/^@/, "");
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanName = String(name || cleanUser).trim();

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(cleanUser)) {
        return { ok: false, error: "Username must be 3-32 characters (letters, numbers, _, ., -)." };
    }
    if (!password || String(password).length < 8) {
        return { ok: false, error: "Password must be at least 8 characters." };
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { ok: false, error: "Invalid email address." };
    }

    for (const u of Object.values(db.users || {})) {
        if (!u) continue;
        if (u.username && u.username.toLowerCase() === cleanUser.toLowerCase()) {
            return { ok: false, error: "Username is already taken." };
        }
        if (cleanEmail && u.email && u.email.toLowerCase() === cleanEmail) {
            return { ok: false, error: "Email is already registered." };
        }
    }

    const uid = nextUserId(db);
    db.users[uid] = {
        id: uid,
        username: cleanUser,
        email: cleanEmail || null,
        name: cleanName || cleanUser,
        count: 0,
        banned: false,
        web_pass: "",
        passwordHash: hashUserPassword(password),
        apiKey: null,
        webhookUrl: null,
        lang: "en",
        proExpiry: null,
        vipExpiry: null,
        joinedAt: new Date().toISOString(),
        lastSeen: new Date().toISOString(),
    };
    saveDB(db);
    return { ok: true, user: db.users[uid] };
}

function changeUserPassword(uid, newPassword) {
    const db = getDB();
    uid = Number(uid);
    if (!db.users[uid]) return false;
    db.users[uid].passwordHash = hashUserPassword(newPassword);
    db.users[uid].web_pass = "";
    saveDB(db);
    return true;
}

function ensureOwnerAccount({ ownerId, username = "admin", password = "", name = "Owner" }) {
    const db = getDB();
    const oid = Number(ownerId) || 1;
    if (!Array.isArray(db.admins)) db.admins = [];
    if (!db.admins.includes(oid)) db.admins.unshift(oid);

    const needsBootstrap = !db.users[oid] || (!db.users[oid].passwordHash && !db.users[oid].web_pass);
    if (needsBootstrap && (!password || String(password).length < 8)) {
        throw new Error("ADMIN_PASSWORD must be configured with at least 8 characters before the owner account can be initialized.");
    }
    if (!db.users[oid]) {
        const initialPass = String(password);
        db.users[oid] = {
            id: oid,
            username: username || "admin",
            email: null,
            name: name || "Owner",
            count: 0,
            banned: false,
            web_pass: "",
            passwordHash: hashUserPassword(initialPass),
            apiKey: null,
            webhookUrl: null,
            lang: "en",
            proExpiry: null,
            vipExpiry: null,
            joinedAt: new Date().toISOString(),
            lastSeen: new Date().toISOString(),
        };
        saveDB(db);
    } else if (!db.users[oid].passwordHash && !db.users[oid].web_pass) {
        // Bootstrap only. Never overwrite an owner-chosen password on every deploy.
        const initialPass = String(password);
        db.users[oid].username = username || db.users[oid].username || "admin";
        db.users[oid].passwordHash = hashUserPassword(initialPass);
        saveDB(db);
    }

    if (!Array.isArray(db.owners)) db.owners = [];
    if (!db.owners.includes(oid)) db.owners.push(oid);
    // Owner roles are never granted from an unverified email address.
    saveDB(db);

    return {
        ownerId: oid,
        username: db.users[oid].username,
        generatedPassword: null,
    };
}

function setUserLang(uid, lang = "en") {
    const db = getDB(); uid = Number(uid);
    if (!db.users[uid]) return false;
    db.users[uid].lang = lang;
    saveDB(db);
    return true;
}
function getUserLang(uid) {
    const db = getDB();
    return db.users[Number(uid)]?.lang || "en";
}

function setMaintenance(s) { const db = getDB(); db.meta.maintenance = s; saveDB(db); }


function getStats() {
    const db = getDB();
    return {
        totalUsers: Object.keys(db.users).length,
        totalAdmins: db.admins.length,
        totalPro: db.subscribers.length,
        totalVIP: db.vips.length, // Added VIP stat
        totalBanned: Object.values(db.users).filter(u => u.banned).length,
        sessions: Object.keys(db.sessionMeta).length,
        graph: db.dailyStats
    };
}

module.exports = {
    getDB, saveDB, saveDBDebounced, registerUser, appendHistory, 
    isAdmin, isSub, isVIP, isFreeMode, isBanned, isOwner, 
    addAdmin, removeAdmin, addOwner, removeOwner, addSubscriber, removeSubscriber, addVIP, removeVIP, 
    banUser, unbanUser, createVoucher, redeemVoucher, 
    makeApiKey, generateApiKey, getUidByApiKey, setWebhook, ensureWebhookSecret, setUserLang, getUserLang,
    setMaintenance, saveSessionMeta, deleteSessionMeta, generateWebPass, verifyWebPass, getStats,
    ensureUserRow, extendPlanStack, revokePlanDays, openSupport, isSupportOpen, closeSupport,
    hashUserPassword, verifyUserPassword, findUserByLogin, parseUid, resolveEffectiveUid, resolveUser, registerWebUser, changeUserPassword, ensureOwnerAccount,
    initDB, syncDB, dbBackend, storageInfo, warnStorageIfEphemeral, restoreDatabase
};
