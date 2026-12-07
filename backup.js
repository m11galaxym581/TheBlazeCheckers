"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("./config");
const pgStore = require("./pg_store");

const PREFIX = "backup:";

function encryptionKey(secret) {
    return crypto.createHash("sha256").update(`wschecker-backup-v1:${secret}`).digest();
}

function encryptDatabase(db, secret) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
    const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(db))), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function decryptDatabase(buffer, secret) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 29) throw new Error("Invalid encrypted backup.");
    const iv = buffer.subarray(0, 12);
    const tag = buffer.subarray(12, 28);
    const encrypted = buffer.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(secret), iv);
    decipher.setAuthTag(tag);
    const raw = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.users || !Array.isArray(parsed.admins)) {
        throw new Error("Backup does not contain a valid application database.");
    }
    return parsed;
}

async function createBackup(db, secret, { keep = 10 } = {}) {
    if (!pgStore.enabled || !pgStore.ready) {
        if (config.isRender) throw new Error("Durable backup storage is unavailable. Configure PostgreSQL before enabling backups.");
    }
    const encrypted = encryptDatabase(db, secret);
    const now = new Date();
    const id = `${now.toISOString().replace(/[:.]/g, "-")}-${crypto.randomBytes(3).toString("hex")}`;
    const record = {
        id,
        createdAt: now.toISOString(),
        bytes: encrypted.length,
        sha256: crypto.createHash("sha256").update(encrypted).digest("hex"),
        data: encrypted.toString("base64"),
    };
    let storage = "local";
    if (pgStore.enabled && pgStore.ready) {
        const saved = await pgStore.kvSet(PREFIX + id, record);
        if (!saved) throw new Error("Could not persist encrypted backup to PostgreSQL.");
        storage = "postgres";
        const existing = await pgStore.kvList(PREFIX);
        const remove = existing
            .map((row) => row.data)
            .filter((item) => item && item.createdAt)
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
            .slice(Math.max(1, Math.min(100, Number(keep) || 10)));
        await Promise.all(remove.map((item) => pgStore.kvDelete(PREFIX + item.id)));
    } else {
        const dir = path.join(config.DATA_ROOT, "backups");
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const file = path.join(dir, `${id}.enc`);
        fs.writeFileSync(file, encrypted, { mode: 0o600 });
        const files = fs.readdirSync(dir).filter((name) => name.endsWith(".enc")).sort().reverse();
        for (const old of files.slice(Math.max(1, Math.min(100, Number(keep) || 10)))) fs.rmSync(path.join(dir, old), { force: true });
        record.file = path.basename(file);
    }
    return { id, createdAt: record.createdAt, bytes: record.bytes, sha256: record.sha256, storage, file: record.file || null };
}

async function listBackups() {
    if (pgStore.enabled && pgStore.ready) {
        const rows = await pgStore.kvList(PREFIX);
        return rows.map((row) => row.data).filter(Boolean)
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
            .map(({ data, ...meta }) => meta);
    }
    const dir = path.join(config.DATA_ROOT, "backups");
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((name) => name.endsWith(".enc")).sort().reverse().map((file) => {
        const stat = fs.statSync(path.join(dir, file));
        return { id: file.replace(/\.enc$/, ""), file, bytes: stat.size, createdAt: stat.mtime.toISOString(), storage: "local" };
    });
}

async function readBackup(id) {
    id = String(id || "");
    if (!/^[A-Za-z0-9_.:-]+$/.test(id)) throw new Error("Invalid backup ID.");
    if (pgStore.enabled && pgStore.ready) {
        const row = await pgStore.kvGet(PREFIX + id);
        if (!row?.data) throw new Error("Backup not found.");
        return Buffer.from(row.data, "base64");
    }
    const file = path.join(config.DATA_ROOT, "backups", `${id}.enc`);
    if (!fs.existsSync(file)) throw new Error("Backup not found.");
    return fs.readFileSync(file);
}

module.exports = { encryptDatabase, decryptDatabase, createBackup, listBackups, readBackup, PREFIX };
