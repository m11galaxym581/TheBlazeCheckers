"use strict";

const fs = require("fs");
const path = require("path");
const config = require("./config");
const pgStore = require("./pg_store");

const PREFIX = "queue:";
const DIR = path.join(config.DATA_ROOT, "job_queue");

function validId(id) {
    return /^[a-f0-9]{16,64}$/.test(String(id || ""));
}

async function saveJob(job) {
    if (!job || !validId(job.id)) return false;
    if (pgStore.enabled && pgStore.ready) return pgStore.kvSet(PREFIX + job.id, job);
    try {
        fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(DIR, `${job.id}.json`), JSON.stringify(job), { mode: 0o600 });
        return true;
    } catch (_) {
        return false;
    }
}

async function deleteJob(id) {
    if (!validId(id)) return false;
    if (pgStore.enabled && pgStore.ready) return pgStore.kvDelete(PREFIX + id);
    try { fs.rmSync(path.join(DIR, `${id}.json`), { force: true }); return true; } catch (_) { return false; }
}

async function listJobs() {
    let jobs = [];
    if (pgStore.enabled && pgStore.ready) {
        jobs = (await pgStore.kvList(PREFIX)).map((row) => row.data).filter(Boolean);
    } else {
        try {
            const files = fs.readdirSync(DIR).filter((name) => name.endsWith(".json")).slice(0, 100);
            jobs = files.map((name) => {
                try { return JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8")); } catch (_) { return null; }
            }).filter(Boolean);
        } catch (_) {}
    }
    return jobs.filter((job) => validId(job.id) && Array.isArray(job.numbers))
        .sort((a, b) => String(a.queuedAt || "").localeCompare(String(b.queuedAt || "")))
        .slice(0, 50);
}

module.exports = { saveJob, deleteJob, listJobs };
