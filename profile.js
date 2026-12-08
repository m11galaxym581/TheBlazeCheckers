// ============================================================
//   WS CHECKER v6 | profile.js
//   Public WhatsApp profile enrichment (USync + Business + DP)
// ============================================================

"use strict";

const state = require("./state");

let _baileysPromise = null;

async function getBaileys() {
    if (!_baileysPromise) {
        _baileysPromise = (async () => {
            try {
                return require("@whiskeysockets/baileys");
            } catch (err) {
                if (err && err.code === "ERR_REQUIRE_ASYNC_MODULE") return import("@whiskeysockets/baileys");
                throw err;
            }
        })().catch((err) => {
            _baileysPromise = null;
            throw err;
        });
    }
    return _baileysPromise;
}

function cleanText(value) {
    if (value === undefined || value === null) return "";
    return String(value).trim();
}

function httpUrl(value) {
    const text = cleanText(value);
    return /^https?:\/\//i.test(text) ? text : "";
}

function isoDate(value) {
    if (!value) return "";
    const date = value instanceof Date ? value : new Date(value);
    return Number.isFinite(date.getTime()) && date.getTime() > 0 ? date.toISOString() : "";
}

function emptyProfile() {
    return {
        name: "",
        nameSource: "unknown",
        profileName: "",
        savedContactName: "",
        verifiedName: "",
        username: "",
        about: "",
        statusSetAt: "",
        dp: "",
        dpStatus: "not_checked",
        isBiz: false,
        businessStatus: "unknown",
        bizName: "",
        bizVerifiedLevel: "",
        bizCategory: "",
        bizEmail: "",
        bizWebsite: "",
        bizWebsites: [],
        bizAddress: "",
        bizDescription: "",
        bizHoursTimezone: "",
        bizHours: [],
        lid: "",
    };
}

function unEnrichedProfileRow(num) {
    return {
        num: "+" + cleanText(num),
        ...emptyProfile(),
        profileEnriched: false,
        enrichmentStatus: "not_requested",
        enrichedAt: "",
    };
}

/**
 * Stock Baileys contact parsing intentionally returns only a boolean. This
 * protocol keeps the public contact attributes WhatsApp returns while still
 * providing the same existence semantics as onWhatsApp().
 */
class ProfileContactProtocol {
    constructor() {
        this.name = "contact";
        this.parser = this.parse.bind(this);
    }

    getQueryElement() {
        return { tag: "contact", attrs: {} };
    }

    getUserElement(user) {
        if (user.phone) return { tag: "contact", attrs: {}, content: user.phone };
        if (user.username) {
            return {
                tag: "contact",
                attrs: {
                    username: user.username,
                    ...(user.usernameKey ? { pin: user.usernameKey } : {}),
                    ...(user.lid ? { lid: user.lid } : {}),
                },
            };
        }
        if (user.type) return { tag: "contact", attrs: { type: user.type } };
        return { tag: "contact", attrs: {} };
    }

    parse(node) {
        if (!node || node.tag !== "contact" || node.attrs?.type === "error") return { exists: false };
        const attrs = node.attrs || {};
        return {
            exists: attrs.type === "in",
            type: cleanText(attrs.type),
            name: cleanText(attrs.name),
            notify: cleanText(attrs.notify),
            username: cleanText(attrs.username),
            verifiedName: cleanText(attrs.verified_name || attrs.verifiedName),
            imgUrl: cleanText(attrs.img_url || attrs.imgUrl),
            status: cleanText(attrs.status),
        };
    }
}

/**
 * Business identity is a separate USync protocol. The verified name is a
 * protobuf certificate, not a plain XML string, so decode it with the same
 * Baileys protobuf definitions used for incoming messages.
 */
class ProfileBusinessProtocol {
    constructor(baileys) {
        this.name = "business";
        this.baileys = baileys;
        this.parser = this.parse.bind(this);
    }

    getQueryElement() {
        return {
            tag: "business",
            attrs: {},
            content: [{ tag: "verified_name", attrs: {} }],
        };
    }

    getUserElement() {
        return null;
    }

    parse(node) {
        if (!node || node.tag !== "business" || node.attrs?.type === "error") return null;
        const out = {
            present: true,
            verifiedName: "",
            verifiedLevel: cleanText(node.attrs?.verified_level),
            serial: "",
            issuer: "",
        };
        const certNode = Array.isArray(node.content)
            ? node.content.find((child) => child?.tag === "verified_name")
            : null;
        if (certNode?.content instanceof Uint8Array) {
            try {
                const cert = this.baileys.proto.VerifiedNameCertificate.decode(certNode.content);
                const details = this.baileys.proto.VerifiedNameCertificate.Details.decode(cert.details);
                out.verifiedName = cleanText(details.verifiedName);
                out.serial = details.serial === undefined ? "" : String(details.serial);
                out.issuer = cleanText(details.issuer);
                out.verifiedLevel = out.verifiedLevel || cleanText(certNode.attrs?.verified_level);
            } catch (_) {
                // A malformed/rotated certificate must not fail the whole scan.
            }
        }
        out.verifiedName = out.verifiedName || cleanText(certNode?.attrs?.verified_name || node.attrs?.verified_name);
        return out;
    }
}

function createProfileQuery(baileys, numbers) {
    const query = new baileys.USyncQuery().withContext("interactive").withMode("query");
    query.protocols.push(new ProfileContactProtocol(), new ProfileBusinessProtocol(baileys));
    query.withStatusProtocol().withUsernameProtocol().withLIDProtocol();
    for (const raw of Array.isArray(numbers) ? numbers : []) {
        const digits = cleanText(raw).replace(/\D/g, "");
        if (digits) query.withUser(new baileys.USyncUser().withPhone("+" + digits));
    }
    return query;
}

function normalizeUsyncProfile(row, cachedContact = null) {
    const profile = emptyProfile();
    const contact = row?.contact && typeof row.contact === "object" ? row.contact : {};
    const status = row?.status && typeof row.status === "object" ? row.status : {};
    const business = row?.business && typeof row.business === "object" ? row.business : {};
    const cached = cachedContact && typeof cachedContact === "object" ? cachedContact : {};

    profile.profileName = cleanText(contact.notify || cached.notify);
    // `name` in WhatsApp contact sync is the session owner's address-book
    // label, not the target's public profile name. Never use or cache it.
    profile.savedContactName = "";
    profile.verifiedName = cleanText(business.verifiedName || contact.verifiedName || cached.verifiedName);
    profile.name = profile.verifiedName || profile.profileName;
    profile.nameSource = profile.verifiedName
        ? "verified_business"
        : (profile.profileName ? "profile_push_name" : "unknown");
    profile.username = cleanText(row?.username || contact.username || cached.username);
    profile.about = cleanText(status.status ?? contact.status ?? cached.status);
    profile.statusSetAt = isoDate(status.setAt);
    profile.dp = httpUrl(cached.imgUrl);
    profile.dpStatus = profile.dp ? "available" : "not_checked";
    profile.isBiz = !!(business.present || profile.verifiedName);
    profile.businessStatus = profile.isBiz ? "business" : "unknown";
    profile.bizName = profile.verifiedName;
    profile.bizVerifiedLevel = cleanText(business.verifiedLevel);
    profile.lid = cleanText(row?.lid);
    return profile;
}

/**
 * Run one batched USync query that returns registration plus every public
 * metadata field supported by the installed Baileys protocol set.
 */
async function queryProfileBatch(sock, numbers) {
    if (!sock || typeof sock.executeUSyncQuery !== "function") {
        throw new Error("WhatsApp profile queries are not available on this node.");
    }
    const digits = (Array.isArray(numbers) ? numbers : []).map((n) => cleanText(n).replace(/\D/g, "")).filter(Boolean);
    if (!digits.length) return [];
    const baileys = await getBaileys();
    const result = await sock.executeUSyncQuery(createProfileQuery(baileys, digits));
    return (Array.isArray(result?.list) ? result.list : []).map((row) => {
        const jid = cleanText(row?.id);
        const contact = row?.contact && typeof row.contact === "object" ? row.contact : {};
        return {
            jid,
            exists: !!contact.exists,
            profile: normalizeUsyncProfile(row, state.getContactProfile(jid)),
        };
    }).filter((row) => row.jid);
}

function withDeadline(promise, timeoutMs, message) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), Math.max(1, Number(timeoutMs) || 8000));
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Add the two fields that are not part of USync: the public business profile
 * and the profile-picture URL. Each lookup is independent and bounded, so a
 * private/missing field never discards the rest of a result.
 */
async function enrichProfile(sock, match) {
    const num = cleanText(match?.num).replace(/\D/g, "");
    const jid = cleanText(match?.jid);
    const cached = state.getContactProfile(jid);
    const cachedProfile = normalizeUsyncProfile({ contact: {} }, cached);
    const profile = { ...emptyProfile(), ...cachedProfile, ...(match?.profile || {}) };
    if (!profile.name) {
        profile.name = cachedProfile.name;
        profile.nameSource = cachedProfile.nameSource;
    }
    if (!profile.username) profile.username = cachedProfile.username;
    if (!profile.about) profile.about = cachedProfile.about;
    if (!profile.dp) {
        profile.dp = cachedProfile.dp;
        profile.dpStatus = cachedProfile.dpStatus;
    }
    const enrichedAt = new Date().toISOString();

    const businessPromise = typeof sock?.getBusinessProfile === "function"
        ? withDeadline(sock.getBusinessProfile(jid), 6000, "Business profile timed out.")
        : Promise.resolve(undefined);
    const picturePromise = typeof sock?.profilePictureUrl === "function"
        ? withDeadline(sock.profilePictureUrl(jid, "image"), 8000, "Profile picture timed out.")
        : Promise.resolve(undefined);

    const [businessResult, pictureResult] = await Promise.allSettled([businessPromise, picturePromise]);

    if (businessResult.status === "fulfilled") {
        const biz = businessResult.value;
        if (biz && typeof biz === "object") {
            profile.isBiz = true;
            profile.businessStatus = "business";
            profile.bizCategory = cleanText(biz.category);
            profile.bizEmail = cleanText(biz.email);
            profile.bizWebsites = Array.isArray(biz.website) ? biz.website.map(httpUrl).filter(Boolean) : [];
            profile.bizWebsite = profile.bizWebsites[0] || "";
            profile.bizAddress = cleanText(biz.address);
            profile.bizDescription = cleanText(biz.description);
            profile.bizHoursTimezone = cleanText(biz.business_hours?.timezone);
            profile.bizHours = Array.isArray(biz.business_hours?.business_config)
                ? biz.business_hours.business_config
                : (Array.isArray(biz.business_hours?.config) ? biz.business_hours.config : []);
        } else {
            profile.businessStatus = profile.isBiz ? "business" : "not_business";
        }
    } else {
        profile.businessStatus = profile.isBiz ? "business" : "unknown";
    }

    if (pictureResult.status === "fulfilled") {
        profile.dp = httpUrl(pictureResult.value);
        profile.dpStatus = profile.dp ? "available" : "not_public";
    } else {
        profile.dpStatus = profile.dp ? "available" : "not_public";
    }

    return {
        num: "+" + num,
        ...profile,
        profileEnriched: true,
        enrichmentStatus: "attempted",
        enrichedAt,
    };
}

function toApiProfile(row) {
    return {
        number: cleanText(row?.num).replace(/\D/g, ""),
        exists: true,
        name: cleanText(row?.name),
        nameSource: cleanText(row?.nameSource || "unknown"),
        username: cleanText(row?.username),
        about: cleanText(row?.about),
        statusSetAt: cleanText(row?.statusSetAt),
        dp: httpUrl(row?.dp),
        dpStatus: cleanText(row?.dpStatus || "not_public"),
        isBusiness: !!row?.isBiz,
        businessStatus: cleanText(row?.businessStatus || "unknown"),
        businessName: cleanText(row?.bizName || row?.verifiedName),
        verifiedName: cleanText(row?.verifiedName),
        verifiedLevel: cleanText(row?.bizVerifiedLevel),
        category: cleanText(row?.bizCategory),
        email: cleanText(row?.bizEmail),
        website: cleanText(row?.bizWebsite),
        websites: Array.isArray(row?.bizWebsites) ? row.bizWebsites.filter(httpUrl) : [],
        address: cleanText(row?.bizAddress),
        description: cleanText(row?.bizDescription),
        businessHours: {
            timezone: cleanText(row?.bizHoursTimezone),
            config: Array.isArray(row?.bizHours) ? row.bizHours : [],
        },
        profileEnriched: !!row?.profileEnriched,
        enrichmentStatus: cleanText(row?.enrichmentStatus || "not_requested"),
        enrichedAt: cleanText(row?.enrichedAt),
    };
}

module.exports = {
    emptyProfile,
    unEnrichedProfileRow,
    createProfileQuery,
    normalizeUsyncProfile,
    queryProfileBatch,
    enrichProfile,
    toApiProfile,
    getBaileys,
};
