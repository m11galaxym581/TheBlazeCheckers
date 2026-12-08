// ============================================================
//   WS CHECKER v6 | state.js
//   Global In-Memory State — Live Metrics, Chat & Notifications
// ============================================================

"use strict";

if (!global.webState) global.webState = {};

function initWebState(uid, total) {
    global.webState[uid] = {
        current: 0, 
        total: total, 
        reg: 0, 
        unreg: 0,
        bizCount: 0, // NEW: V4.0 Business Number Tracking
        status: "Starting", 
        startedAt: Date.now(), 
        updatedAt: Date.now(),
    };
}

function updateWebState(uid, patch) {
    if (!global.webState[uid]) return;
    Object.assign(global.webState[uid], patch, { updatedAt: Date.now() });
}

function getWebState(uid) {
    return global.webState[uid] || null;
}

function cancelUser(uid) {
    if (global.webState[uid]) {
        global.webState[uid].status = "Cancelled";
        global.webState[uid].updatedAt = Date.now();
    }
    // Do not release the processing lock here; the checker will release it in finally.
}


const state = {
    sessions: {},
    processingUsers: new Set(),
    lastResults: {},
    userState: {},
    // Public contact metadata learned from WhatsApp sync events. Saved
    // address-book names are intentionally excluded so one tenant's private
    // contacts can never leak into another tenant's results.
    contactProfiles: {},
    rememberContacts(contacts = []) {
        if (!Array.isArray(contacts)) return;
        for (const contact of contacts) {
            if (!contact || !contact.id) continue;
            const id = String(contact.id);
            const previous = this.contactProfiles[id] || {};
            const next = { ...previous };
            for (const field of ["notify", "verifiedName", "username", "status", "imgUrl"]) {
                const value = contact[field];
                if (value !== undefined && value !== null && String(value).trim() !== "") next[field] = value;
            }
            next.updatedAt = Date.now();
            const aliases = [id, contact.lid, contact.phoneNumber].filter(Boolean).map(String);
            for (const alias of aliases) this.contactProfiles[alias] = { ...next };
        }
        // Keep the cache bounded for long-running multi-tenant processes.
        if (Object.keys(this.contactProfiles).length > 25000) {
            const keys = Object.keys(this.contactProfiles).slice(0, 1000);
            for (const key of keys) delete this.contactProfiles[key];
        }
    },
    getContactProfile(jid) {
        return jid ? this.contactProfiles[String(jid)] || null : null;
    },
    linkContactIds(pn, lid) {
        if (!pn || !lid) return;
        const profile = this.contactProfiles[String(pn)] || this.contactProfiles[String(lid)];
        if (!profile) return;
        this.contactProfiles[String(pn)] = { ...profile };
        this.contactProfiles[String(lid)] = { ...profile };
    },
    APP_INFO: { name: "WS CHECKER", version: "v2.0.0", mode: "web-only" },

    // 🔥 Live Node Health & Smart Load-Balancer Metrics 🔥
    nodeHealth: {},
    nodeMetrics: {},
    updateNodeHealth(nodeId, latencyMs) {
        this.nodeHealth[nodeId] = latencyMs;
        if (!this.nodeMetrics[nodeId]) this.nodeMetrics[nodeId] = { success:0, fail:0, totalLatency:0, avgLatency:0, lastActive:null, cooldownUntil:0 };
        const m = this.nodeMetrics[nodeId]; m.totalLatency += Number(latencyMs)||0; m.avgLatency = Math.round(m.totalLatency / Math.max(1, m.success + m.fail)); m.lastActive = new Date().toISOString();
    },
    recordNodeResult(sock, ok, latencyMs = 0) {
        const nodeId = sock?.user?.id || "node";
        if (!this.nodeMetrics[nodeId]) this.nodeMetrics[nodeId] = { success:0, fail:0, totalLatency:0, avgLatency:0, lastActive:null, cooldownUntil:0 };
        const m = this.nodeMetrics[nodeId]; if (ok) m.success++; else { m.fail++; if (m.fail >= 5 && m.fail > m.success) m.cooldownUntil = Date.now() + 60000; }
        if (latencyMs) { m.totalLatency += latencyMs; m.avgLatency = Math.round(m.totalLatency / Math.max(1, m.success + m.fail)); }
        m.lastActive = new Date().toISOString(); this.nodeHealth[nodeId] = m.avgLatency || latencyMs || this.nodeHealth[nodeId] || 0;
    },
    sortSocksByHealth(socks = []) {
        return [...socks].sort((a,b) => {
            const aid=a?.user?.id||"node", bid=b?.user?.id||"node"; const am=this.nodeMetrics[aid]||{}, bm=this.nodeMetrics[bid]||{};
            const ac=(am.cooldownUntil||0)>Date.now(), bc=(bm.cooldownUntil||0)>Date.now(); if(ac!==bc) return ac?1:-1;
            return (am.avgLatency||9999) - (bm.avgLatency||9999);
        });
    },

    // ── V3/V4: Chat & Notifications ──
    notifications: [],
    userNotifications: {},
    chats: {},

    pushUserNotification(uid, text, type = 'info') {
        const id = String(uid);
        if (!this.userNotifications[id]) this.userNotifications[id] = [];
        this.userNotifications[id].unshift({ id: Date.now(), text, type, time: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour:'2-digit', minute:'2-digit', second:'2-digit' }), read:false });
        if (this.userNotifications[id].length > 50) this.userNotifications[id].pop();
    },
    pushNotification(text, type = 'info') {
        this.notifications.unshift({ 
            id: Date.now(), 
            text, 
            type, 
            time: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute:'2-digit', second:'2-digit' }), 
            read: false 
        });
        if (this.notifications.length > 50) this.notifications.pop(); // Keeps RAM optimized
    },

    // ── Session Management ──
    setSession(id, data) { 
        this.sessions[id] = { ...this.sessions[id], ...data }; 
    },
    removeSession(id) { 
        delete this.sessions[id]; 
        delete this.nodeHealth[id]; delete this.nodeMetrics[id]; // Cleanup health stats when node dies
    },
    
    getConnectedSocks() { return Object.values(this.sessions).filter(s => s.status === "Connected").map(s => s.sock); },
    getPrivateSocks(ownerId) {
        const target = Number(ownerId);
        return Object.values(this.sessions)
            .filter(s => s.status === "Connected" && Number(s.owner) === target)
            .map(s => s.sock);
    },
    getPublicSocks() {
        return Object.values(this.sessions)
            .filter(s => s.status === "Connected" && String(s.type || "private").toLowerCase() === "public")
            .map(s => s.sock);
    },
    
    getActiveSocksForUser(ownerId) {
        // V4 Logic: Prioritizes private nodes. If none available, falls back to public.
        const priv = this.getPrivateSocks(ownerId);
        if (priv.length > 0) return this.sortSocksByHealth(priv);
        return this.sortSocksByHealth(this.getPublicSocks());
    },

    // ── Job Processing ──
    isProcessing(uid) { return this.processingUsers.has(Number(uid)); },
    addProcessing(uid) { this.processingUsers.add(Number(uid)); },
    removeProcessing(uid) { this.processingUsers.delete(Number(uid)); },

    // ── Step Navigation ──
    setUserStep(uid, step) { this.userState[uid] = step; },
    getUserStep(uid) { return this.userState[uid]; },
    clearUserStep(uid) { delete this.userState[uid]; },
};

module.exports = Object.assign(state, {
    initWebState, updateWebState, getWebState, cancelUser,
});
