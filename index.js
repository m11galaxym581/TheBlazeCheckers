// ============================================================
//   WS CHECKER v6 | index.js (WebOnly)
//   Main Entry Point — Standalone Web Server & WhatsApp Engine
// ============================================================

"use strict";

require("events").EventEmitter.defaultMaxListeners = 100;

const fs = require("fs");

const config = require("./config");
const { initDB, syncDB, ensureOwnerAccount } = require("./database");
const { loadSavedSessions, closeAllSockets } = require("./whatsapp");
const { startServer } = require("./web_server");
const state = require("./state");

// ── 🚀 Boot Banner ────────────────────────────────────────────
console.log(`
██████╗ ██╗      █████╗ ███████╗███████╗    ███╗   ██╗██╗  ██╗████████╗
██╔══██╗██║     ██╔══██╗╚══███╔╝██╔════╝    ████╗  ██║╚██╗██╔╝╚══██╔══╝
██████╔╝██║     ███████║  ███╔╝ █████╗      ██╔██╗ ██║ ╚███╔╝    ██║   
██╔══██╗██║     ██╔══██║ ███╔╝  ██╔══╝      ██║╚██╗██║ ██╔██╗    ██║   
██████╔╝███████╗██║  ██║███████╗███████╗    ██║ ╚████║██╔╝ ██╗   ██║   
╚═════╝ ╚══════╝╚═╝  ╚═╝╚══════╝╚══════╝    ╚═╝  ╚═══╝╚═╝  ╚═╝   ╚═╝   

      🔥 WS CHECKER v2.0.0 (WebOnly) — READY
      URL: ${config.DASHBOARD_URL} | Port: ${config.PORT}
`);

// ── 🛡️ PROCESS GUARDS ────────────────────────────────────────
process.on("uncaughtException", (err) => {
    console.error("💥 [Process Shield] Blocked Fatal Exception:", err.message);
});

process.on("unhandledRejection", (reason) => {
    console.error("💥 [Process Shield] Blocked Unhandled Rejection:", reason);
});

// ── 🧠 RAM WATCHDOG ──────────────────────────────────────────
setInterval(() => {
    const memUsage = process.memoryUsage().heapUsed / 1024 / 1024;
    if (memUsage > 500) {
        console.warn(`⚠️ [Watchdog] High RAM Usage detected: ${memUsage.toFixed(1)} MB. Initiating cleanup...`);
        state.processingUsers.clear();
        if (global.gc) {
            try { global.gc(); console.log("🧹 [Watchdog] V8 Garbage Collection complete."); } catch (_) {}
        }
    }
}, 15 * 60 * 1000);

// ── 🚀 MAIN BOOT SEQUENCE ────────────────────────────────────
async function main() {
    const backend = await initDB();
    console.log(`🗄️  [DB] Storage backend: ${backend}`);

    if (backend === "postgres") {
        try { await require("./pg_state").bootRestore(); }
        catch (err) { console.error("❌ [PG] Boot restore failed:", err.message); }
    }

    const ownerInfo = ensureOwnerAccount({
        ownerId: config.OWNER_ID,
        username: config.ADMIN_USERNAME,
        password: config.ADMIN_PASSWORD,
        name: "Owner",
    });
    if (ownerInfo.generatedPassword) {
        throw new Error("Owner bootstrap requires ADMIN_PASSWORD (at least 8 characters). Set it in the deployment environment; generated credentials are never written to logs.");
    } else {
        console.log(`🔑 [Auth] Owner account ready — Username: ${ownerInfo.username} (ID: ${ownerInfo.ownerId})`);
    }

    // Start Web Server
    startServer();

    // Restore WhatsApp Sessions
    try {
        console.log("⏳ [WhatsApp] Restoring saved nodes...");
        await loadSavedSessions();
    } catch (err) {
        console.error("❌ [WhatsApp] Node restore failed:", err.message);
    }

    // Graceful Shutdown
    async function shutdown(signal) {
        console.log(`\n🛑 [${signal}] Initiating WS CHECKER shutdown sequence...`);
        setTimeout(() => { console.log("⚡ [Shutdown] Failsafe — forcing exit."); process.exit(0); }, 8000).unref();

        try {
            closeAllSockets();
            const dbPath = config.dataPath(config.DB_FILE);
            if (fs.existsSync(dbPath)) {
                fs.copyFileSync(dbPath, dbPath + ".bak_shutdown");
                console.log("✅ [Shutdown] Final DB Backup created (.bak_shutdown).");
            }
            await syncDB();
            console.log("✅ [Shutdown] Database writes flushed.");
            await require("./pg_state").flushAll();
            console.log("✅ [Shutdown] WhatsApp session state flushed to Postgres.");
        } catch (err) {
            console.error("❌ [Shutdown] Error during shutdown:", err.message);
        }

        console.log("⚡ [Shutdown] Goodbye.");
        process.exit(0);
    }

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    console.log("✅ [Core] All modules online. WS CHECKER v2.0.0 (WebOnly) is ready.");
}

main().catch(err => {
    console.error("❌ [Core] Fatal boot error:", err);
    process.exit(1);
});
