"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const state = require("../state");
const {
    createProfileQuery,
    normalizeUsyncProfile,
    queryProfileBatch,
    enrichProfile,
    toApiProfile,
    unEnrichedProfileRow,
    getBaileys,
} = require("../profile");
const { getModeProfile, matchUsyncResults } = require("../checker");

async function main() {
    const baileys = await getBaileys();

    // The enriched registration query must ask for every supported public
    // profile protocol in one batch rather than one request per field.
    const query = createProfileQuery(baileys, ["919999999999", "+442071838750"]);
    assert.deepStrictEqual(query.protocols.map((p) => p.name), ["contact", "business", "status", "username", "lid"]);
    assert.strictEqual(query.users.length, 2);
    assert.strictEqual(query.protocols[0].getUserElement(query.users[0]).content, "+919999999999");
    assert.strictEqual(query.protocols[1].getQueryElement().content[0].tag, "verified_name");

    // Verified business names are protobuf certificates and must be decoded.
    const details = baileys.proto.VerifiedNameCertificate.Details;
    const certificate = baileys.proto.VerifiedNameCertificate;
    const certBytes = certificate.encode(certificate.create({
        details: details.encode(details.create({ verifiedName: "Acme Shop", serial: 42, issuer: "smb:wa" })).finish(),
    })).finish();
    const business = query.protocols[1].parser({
        tag: "business",
        attrs: { verified_level: "2" },
        content: [{ tag: "verified_name", attrs: {}, content: new Uint8Array(certBytes) }],
    });
    assert.strictEqual(business.verifiedName, "Acme Shop");
    assert.strictEqual(business.serial, "42");
    assert.strictEqual(business.verifiedLevel, "2");

    // A personal push name is used only when WhatsApp actually supplies it;
    // missing names remain empty rather than being fabricated from digits.
    const personal = normalizeUsyncProfile({
        contact: { exists: true, notify: "Alice" },
        status: { status: "Available", setAt: new Date("2026-01-01T00:00:00Z") },
        username: "alice",
    });
    assert.strictEqual(personal.name, "Alice");
    assert.strictEqual(personal.nameSource, "profile_push_name");
    assert.strictEqual(personal.about, "Available");
    assert.strictEqual(personal.username, "alice");
    assert.strictEqual(personal.isBiz, false);
    const unknown = normalizeUsyncProfile({ contact: { exists: true } });
    assert.strictEqual(unknown.name, "");
    assert.strictEqual(unknown.nameSource, "unknown");

    // Cached public push names and PN/LID aliases fill gaps without
    // overriding a stronger verified business identity returned by USync.
    // Address-book labels must never enter this shared cache.
    state.contactProfiles = {};
    state.rememberContacts([{ id: "919999999999@s.whatsapp.net", name: "Private Address Book Label", notify: "Alice", lid: "123@lid" }]);
    state.linkContactIds("919999999999@s.whatsapp.net", "123@lid");
    assert.strictEqual(state.getContactProfile("123@lid").notify, "Alice");
    assert.strictEqual(state.getContactProfile("123@lid").name, undefined);
    const cached = normalizeUsyncProfile({ contact: { exists: true } }, state.getContactProfile("123@lid"));
    assert.strictEqual(cached.name, "Alice");
    assert.strictEqual(cached.nameSource, "profile_push_name");

    // Exercise the public batch helper with a mock socket and ensure profile
    // metadata survives the registration-result matching path.
    let requestedProtocols = [];
    const batchSock = {
        executeUSyncQuery: async (q) => {
            requestedProtocols = q.protocols.map((p) => p.name);
            return {
                list: [{
                    id: "919999999999@s.whatsapp.net",
                    contact: { exists: true, notify: "Alice" },
                    status: { status: "Hello", setAt: new Date("2026-01-01T00:00:00Z") },
                    username: "alice",
                    business: { present: true, verifiedName: "Acme Shop", verifiedLevel: "2" },
                    lid: "123@lid",
                }],
            };
        },
    };
    const waResults = await queryProfileBatch(batchSock, ["919999999999"]);
    assert.deepStrictEqual(requestedProtocols, ["contact", "business", "status", "username", "lid"]);
    const matched = matchUsyncResults(["919999999999"], waResults);
    assert.strictEqual(matched.found.length, 1);
    assert.strictEqual(matched.found[0].profile.name, "Acme Shop");

    // Business profile and DP enrichment are independent: one private or
    // failed field must not erase the other public fields.
    const enriched = await enrichProfile({
        getBusinessProfile: async () => ({
            category: "Retail",
            email: "hello@example.com",
            website: ["https://example.com"],
            address: "1 Main Street",
            description: "A shop",
            business_hours: {
                timezone: "Europe/London",
                business_config: [{ day_of_week: "1", mode: "always" }],
            },
        }),
        profilePictureUrl: async () => "https://example.com/dp.jpg",
    }, matched.found[0]);
    assert.strictEqual(enriched.name, "Acme Shop");
    assert.strictEqual(enriched.isBiz, true);
    assert.strictEqual(enriched.bizCategory, "Retail");
    assert.strictEqual(enriched.bizWebsite, "https://example.com");
    assert.strictEqual(enriched.bizAddress, "1 Main Street");
    assert.strictEqual(enriched.dpStatus, "available");
    assert.strictEqual(enriched.profileEnriched, true);

    const api = toApiProfile(enriched);
    assert.strictEqual(api.number, "919999999999");
    assert.strictEqual(api.businessName, "Acme Shop");
    assert.strictEqual(api.websites[0], "https://example.com");
    assert.strictEqual(api.businessHours.timezone, "Europe/London");

    const privateProfile = await enrichProfile({
        getBusinessProfile: async () => { throw new Error("not public"); },
        profilePictureUrl: async () => undefined,
    }, { num: "442071838750", jid: "442071838750@s.whatsapp.net", profile: unknown });
    assert.strictEqual(privateProfile.name, "");
    assert.strictEqual(privateProfile.dp, "");
    assert.strictEqual(privateProfile.dpStatus, "not_public");
    assert.strictEqual(privateProfile.profileEnriched, true);

    const validationOnly = unEnrichedProfileRow("919999999999");
    assert.strictEqual(validationOnly.profileEnriched, false);
    assert.strictEqual(validationOnly.enrichmentStatus, "not_requested");
    assert.strictEqual(getModeProfile("deep").enrich, true);
    assert.strictEqual(getModeProfile("safe_10k").enrich, false);
    assert.strictEqual(getModeProfile("fast_10k").enrich, false);

    // Safety gate and both browser UIs must use the enriched path by default.
    const whatsapp = fs.readFileSync(path.join(ROOT, "whatsapp.js"), "utf8");
    assert.ok(whatsapp.includes('"executeUSyncQuery"'));
    const server = fs.readFileSync(path.join(ROOT, "web_server.js"), "utf8");
    const maintenanceLine = server.split("\n").find((line) => line.includes("const publicDuringMaintenance"));
    assert.ok(maintenanceLine && maintenanceLine.includes("req.path.includes('/api/human-challenge')"), "human verification must remain available during maintenance");
    const phpUi = fs.readFileSync(path.join(ROOT, "php/assets/checker.js"), "utf8");
    const phpPage = fs.readFileSync(path.join(ROOT, "php/pages/checker.php"), "utf8");
    const legacyUi = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    assert.ok(phpUi.includes("|| 'deep'"));
    assert.ok(phpPage.includes('<option value="deep" selected>'));
    assert.ok(legacyUi.includes("mode:document.getElementById('deep-scan')?.checked===false?'safe_10k':'deep'"));
    for (const source of [phpUi, legacyUi]) {
        for (const field of ["bizName", "bizAddress", "bizDescription", "bizHoursTimezone", "nameSource"]) {
            assert.ok(source.includes(field), `UI/export missing ${field}`);
        }
    }

    console.log("PASS profile enrichment protocols, cache, business/DP metadata, API mapping, defaults, and exports");
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
