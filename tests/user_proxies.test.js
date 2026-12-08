"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ws-user-proxies-"));
process.env.DATA_DIR = DATA_DIR;
process.env.WEB_SECRET = "user-proxy-test-secret-0123456789abcdef0123456789abcdef";
process.env.NODE_ENV = "test";
process.env.OWNER_ID = "99900001";
delete process.env.DATABASE_URL;

const config = require("../config");
const database = require("../database");
const proxyManager = require("../proxy_manager");
const proxyTester = require("../proxy_tester");

async function main() {
    await database.initDB();
    const db = database.getDB();
    db.users[1001] = { id: 1001, username: "alice", name: "Alice", banned: false };
    db.users[1002] = { id: 1002, username: "bob", name: "Bob", banned: false };
    database.saveDB(db);

    assert.throws(() => proxyManager.addUserProxy(1001, "file:///etc/passwd"), /protocol/i);
    assert.throws(() => proxyManager.addUserProxy(1001, "http://127.0.0.1:8080"), /private|local/i);
    assert.throws(() => proxyManager.addUserProxy(1001, "http://192.168.1.10:8080"), /private|local/i);
    assert.throws(() => proxyManager.addUserProxy(1001, "not-a-url"), /invalid/i);
    const canonical = "http://user:pass@proxy.example.com:8080/";
    for (const format of [
        "proxy.example.com:8080:user:pass",
        "http://proxy.example.com:8080:user:pass",
        "user:pass@proxy.example.com:8080",
        "proxy.example.com:8080@user:pass",
        "proxy.example.com:8080|user|pass",
        "proxy.example.com:8080,user,pass",
        "proxy.example.com,8080,user,pass",
        "\"proxy.example.com\",\"8080\",\"user\",\"pass\"",
        "proxy.example.com:8080|user:pass",
        "proxy.example.com:8080;user;pass",
        "proxy.example.com:8080\tuser\tpass",
        "proxy.example.com:8080 user:pass",
        "http://user:pass@proxy.example.com:8080",
    ]) {
        assert.strictEqual(proxyManager.normalizeUserProxyUrl(format), canonical, format);
    }
    for (const format of [
        "http://proxy.example.com:8080",
        "http://proxy.example.com:8080/",
        "https://proxy.example.com:8080/",
        "proxy.example.com:8080/",
    ]) {
        assert.strictEqual(proxyManager.normalizeUserProxyUrl(format), "http://proxy.example.com:8080/".replace("http:", format.startsWith("https:") ? "https:" : "http:"), format);
    }
    assert.strictEqual(proxyManager.normalizeUserProxyUrl("socks5://proxy.example.com:1080/"), "socks5://proxy.example.com:1080");
    assert.strictEqual(proxyManager.normalizeUserProxyUrl("proxy.example.com:8080/"), "http://proxy.example.com:8080/");
    assert.strictEqual(
        proxyManager.normalizeUserProxyUrl("proxy.example.com:8080:user:p@ss"),
        "http://user:p%40ss@proxy.example.com:8080/"
    );
    assert.throws(() => proxyManager.normalizeUserProxyUrl("http://proxy.example.com:8080/path"), /path/i);
    assert.throws(() => proxyManager.normalizeUserProxyUrl("http://proxy.example.com:8080/?token=secret"), /query/i);
    assert.strictEqual(
        proxyManager.normalizeUserProxyUrl("proxy.example.com:8080:user:p%40ss"),
        "http://user:p%40ss@proxy.example.com:8080/"
    );
    assert.strictEqual(
        proxyManager.normalizeUserProxyUrl("proxy.example.com:8080:user:pass:with:colon"),
        "http://user:pass%3Awith%3Acolon@proxy.example.com:8080/"
    );
    assert.strictEqual(
        proxyManager.normalizeUserProxyUrl("\"proxy.example.com:8080\",\"user\",\"p,ss\""),
        "http://user:p%2Css@proxy.example.com:8080/"
    );
    assert.strictEqual(
        proxyManager.normalizeUserProxyUrl("proxy.example.com:8080:user:p,ss"),
        "http://user:p%2Css@proxy.example.com:8080/"
    );
    assert.strictEqual(
        proxyManager.normalizeUserProxyUrl("socks5h://proxy.example.com:1080:user:pass"),
        "socks5://user:pass@proxy.example.com:1080"
    );
    assert.strictEqual(
        proxyManager.normalizeUserProxyUrl("[2001:4860:4860::8888]:8080:user:pass"),
        "http://user:pass@[2001:4860:4860::8888]:8080/"
    );
    assert.match(proxyManager.normalizeUserProxyUrl("proxy.example.com:8080:user"), /^http:\/\/user@proxy\.example\.com:8080\/$/);
    assert.throws(() => proxyManager.normalizeUserProxyUrl("proxy.example.com:99999"), /port/i);

    config.setDynamicConfig({ USER_PROXY_POOL: true, USER_PROXY_LIMIT: 1 });
    const aliceProxy = proxyManager.addUserProxy(
        1001,
        "http://alice-user:super-secret-password@proxy.example.com:8080",
        "Alice Residential",
        { ok: true, testedAt: "2026-12-08T00:00:00.000Z", latencyMs: 123, error: "" }
    );
    assert.strictEqual(aliceProxy.label, "Alice Residential");
    assert.strictEqual(aliceProxy.lastTestOk, true);
    assert.strictEqual(aliceProxy.testLatencyMs, 123);
    assert.strictEqual(proxyManager.hasUserProxy(1001, "http://alice-user:super-secret-password@proxy.example.com:8080"), true);
    assert.strictEqual(proxyManager.hasUserProxy(1002, "http://alice-user:super-secret-password@proxy.example.com:8080"), false);
    assert.strictEqual(proxyManager.hasUserProxy(1001, "proxy.example.com:8080:alice-user:super-secret-password"), true, "URL and shorthand duplicates must match");
    assert.match(aliceProxy.masked, /proxy\.example\.com:8080/);
    assert.ok(!aliceProxy.masked.includes("super-secret-password"));
    assert.ok(!JSON.stringify(aliceProxy).includes("urlEnc"));
    assert.throws(() => proxyManager.addUserProxy(1001, "http://second.example.com:8080"), /limit reached/i);
    assert.throws(() => proxyManager.addUserProxy(1001, "http://alice-user:super-secret-password@proxy.example.com:8080"), /already/i);

    const stored = JSON.parse(fs.readFileSync(path.join(DATA_DIR, config.DB_FILE), "utf8"));
    const storedAlice = stored.users[1001].proxies[0];
    assert.ok(storedAlice.urlEnc);
    assert.ok(!JSON.stringify(stored).includes("super-secret-password"));
    assert.ok(!JSON.stringify(stored).includes("alice-user"));
    assert.strictEqual(proxyManager.decryptUserProxyUrl(storedAlice.urlEnc, 1001), "http://alice-user:super-secret-password@proxy.example.com:8080/");
    assert.strictEqual(proxyManager.decryptUserProxyUrl(storedAlice.urlEnc, 1002), null, "proxy ciphertext must be bound to its owner");

    assert.deepStrictEqual(proxyManager.listUserProxies(1002), []);
    assert.throws(() => proxyManager.deleteUserProxy(1002, aliceProxy.id), /not found/i);
    assert.strictEqual(proxyManager.getProxyForSession("s_1002_1", 1002), null);

    const assignment = proxyManager.getProxyForSession("s_1001_1", 1001);
    assert.ok(assignment);
    assert.strictEqual(assignment.id, aliceProxy.id);
    assert.strictEqual(assignment.uid, 1001);
    assert.match(assignment.url, /super-secret-password/);
    assert.strictEqual(proxyManager.getProxyForSession("s_1001_1", 1002), null, "a session assignment cannot cross accounts");
    assert.strictEqual(proxyManager.releaseProxy("s_1001_1", 1002), false);
    assert.ok(proxyManager.getProxyForSession("s_1001_1", 1001).reused);
    assert.strictEqual(proxyManager.releaseProxy("s_1001_1", 1001), true);

    config.setDynamicConfig({ USER_PROXY_LIMIT: 2 });
    const bobProxy = proxyManager.addUserProxy(1002, "socks5://bob-user:bob-secret@bob-proxy.example.com:1080", "Bob SOCKS");
    assert.strictEqual(bobProxy.protocol, "socks5:");
    proxyManager.markProxyResult(1001, aliceProxy.id, false, 0, "test failure");
    const aliceAfter = proxyManager.listUserProxies(1001)[0];
    const bobAfter = proxyManager.listUserProxies(1002)[0];
    assert.strictEqual(aliceAfter.health.fail, 1);
    assert.strictEqual(bobAfter.health.fail, 0, "health must remain isolated per user");

    const aggregate = proxyManager.getAggregateUserProxyStatus();
    assert.strictEqual(aggregate.total, 2);
    assert.strictEqual(aggregate.usersWithProxies, 2);
    assert.ok(!JSON.stringify(aggregate).includes("proxy.example.com"));
    assert.ok(!JSON.stringify(aggregate).includes("bob-proxy.example.com"));

    config.setDynamicConfig({ USER_PROXY_POOL: false });
    assert.strictEqual(proxyManager.getProxyForSession("s_1001_2", 1001), null);
    assert.throws(() => proxyManager.addUserProxy(1001, "http://third.example.com:8080"), /disabled/i);

    const localTest = await proxyTester.testProxy("http://127.0.0.1:8080");
    assert.strictEqual(localTest.ok, false);
    assert.match(localTest.error, /private|local/i);
    const invalidTest = await proxyTester.testProxy("not-a-url");
    assert.strictEqual(invalidTest.ok, false);
    assert.match(invalidTest.error, /invalid/i);
    const batchTests = await proxyTester.testProxyBatch(["http://127.0.0.1:8080", "http://192.168.1.10:8080"], { concurrency: 2 });
    assert.strictEqual(batchTests.length, 2);
    assert.ok(batchTests.every(item => item.ok === false));

    console.log("PASS private user proxy encryption, limits, isolation, sticky assignment, health separation, and pre-add testing");
    await apiIntegrationTests();
}

const ROOT = path.resolve(__dirname, "..");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function loginHttp(port, identifier, password) {
    const base = `http://127.0.0.1:${port}`;
    const challengeResponse = await fetch(`${base}/api/human-challenge`);
    const challenge = (await challengeResponse.json()).challenge;
    const match = /^(\d+)\s*([+-])\s*(\d+)/.exec(challenge.question);
    assert.ok(match);
    const answer = match[2] === "+" ? Number(match[1]) + Number(match[3]) : Number(match[1]) - Number(match[3]);
    const response = await fetch(`${base}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password, challengeToken: challenge.token, challengeAnswer: String(answer) }),
    });
    assert.strictEqual(response.status, 200, await response.text());
    const cookies = response.headers.getSetCookie().map(line => line.split(";", 1)[0]);
    return {
        cookie: cookies.join("; "),
        csrf: (cookies.find(line => line.startsWith("csrf_token=")) || "").slice("csrf_token=".length),
    };
}

async function apiIntegrationTests() {
    const apiDir = fs.mkdtempSync(path.join(os.tmpdir(), "ws-user-proxy-api-"));
    const passwordHash = database.hashUserPassword("StrongPass123");
    const seededProxy = database.getDB().users[1001].proxies[0];
    fs.writeFileSync(path.join(apiDir, "users.json"), JSON.stringify({
        admins: [99900001],
        owners: [99900001],
        subscribers: [],
        vips: [],
        users: {
            1001: { id: 1001, username: "alice", name: "Alice", passwordHash, banned: false, proxies: [seededProxy] },
            1002: { id: 1002, username: "bob", name: "Bob", passwordHash, banned: false },
            99900001: { id: 99900001, username: "owner", name: "Owner", passwordHash, banned: false },
        },
        sessionMeta: {},
        history: {},
        banned: [],
        dailyStats: {},
        vouchers: {},
        meta: { version: 5, maintenance: false },
    }), "utf8");

    const port = 31992;
    const child = spawn(process.execPath, ["index.js"], {
        cwd: ROOT,
        env: {
            ...process.env,
            DATA_DIR: apiDir,
            PORT: String(port),
            NODE_API_HOST: "127.0.0.1",
            NODE_ENV: "test",
            OWNER_ID: "99900001",
            ADMIN_USERNAME: "owner",
            ADMIN_PASSWORD: "StrongPass123",
            DATABASE_URL: "",
        },
        stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", chunk => { output += chunk.toString(); });
    child.stderr.on("data", chunk => { output += chunk.toString(); });

    try {
        let ready = false;
        for (let i = 0; i < 300; i++) {
            if (child.exitCode !== null) throw new Error(`API test app exited early:\n${output}`);
            try {
                const response = await fetch(`http://127.0.0.1:${port}/healthz`);
                if (response.ok) { ready = true; break; }
            } catch (_) {}
            await sleep(100);
        }
        assert.ok(ready, `API test app did not become ready:\n${output}`);

        const alice = await loginHttp(port, "alice", "StrongPass123");
        const bob = await loginHttp(port, "bob", "StrongPass123");
        const owner = await loginHttp(port, "owner", "StrongPass123");
        const base = `http://127.0.0.1:${port}`;

        const addResponse = await fetch(`${base}/api/user/proxies`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Cookie: alice.cookie, "X-CSRF-Token": alice.csrf },
            body: JSON.stringify({ url: "127.0.0.1:8080:user:pass", label: "Must Fail Test" }),
        });
        const addText = await addResponse.text();
        assert.strictEqual(addResponse.status, 400, addText);
        assert.match(JSON.parse(addText).error, /test failed/i);

        const bulkResponse = await fetch(`${base}/api/user/proxies/bulk`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Cookie: alice.cookie, "X-CSRF-Token": alice.csrf },
            body: JSON.stringify({ urls: ["127.0.0.1:8080", "192.168.1.10:8080:user:pass"] }),
        });
        const bulkText = await bulkResponse.text();
        assert.strictEqual(bulkResponse.status, 200, bulkText);
        const bulkBody = JSON.parse(bulkText);
        assert.strictEqual(bulkBody.added, 0);
        assert.strictEqual(bulkBody.failed, 2);
        assert.strictEqual(bulkBody.tested, 2);

        const mixedResponse = await fetch(`${base}/api/user/proxies/bulk`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Cookie: alice.cookie, "X-CSRF-Token": alice.csrf },
            body: JSON.stringify({ urls: [
                "\"host\",\"port\",\"username\",\"password\"",
                { host: "127.0.0.1", port: "8080", username: "user", password: "pass", protocol: "http", label: "JSON invalid" },
                "127.0.0.1:8080|user|pass",
            ] }),
        });
        const mixedText = await mixedResponse.text();
        assert.strictEqual(mixedResponse.status, 200, mixedText);
        const mixedBody = JSON.parse(mixedText);
        assert.strictEqual(mixedBody.added, 0);
        assert.strictEqual(mixedBody.failed, 2);
        assert.strictEqual(mixedBody.tested, 2, "CSV header must be ignored");

        const added = seededProxy;

        const bobList = await fetch(`${base}/api/user/proxies`, { headers: { Cookie: bob.cookie } });
        const bobBody = await bobList.json();
        assert.strictEqual(bobBody.ok, true);
        assert.deepStrictEqual(bobBody.proxies, []);

        const crossDelete = await fetch(`${base}/api/user/proxies/${added.id}`, {
            method: "DELETE",
            headers: { Cookie: bob.cookie, "X-CSRF-Token": bob.csrf },
        });
        assert.strictEqual(crossDelete.status, 404);

        const aliceList = await fetch(`${base}/api/user/proxies`, { headers: { Cookie: alice.cookie } });
        const aliceBody = await aliceList.json();
        assert.strictEqual(aliceBody.proxies.length, 1);
        assert.strictEqual(aliceBody.proxies[0].id, added.id);
        assert.ok(!JSON.stringify(aliceBody.proxies[0]).includes("super-secret-password"));
        assert.ok(!JSON.stringify(aliceBody.proxies[0]).includes("urlEnc"));
        assert.strictEqual(aliceBody.proxies[0].lastTestOk, true);

        const settingsResponse = await fetch(`${base}/api/admin/user-proxy-settings`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Cookie: owner.cookie, "X-CSRF-Token": owner.csrf },
            body: JSON.stringify({ enabled: true, limit: 7 }),
        });
        const settingsText = await settingsResponse.text();
        assert.strictEqual(settingsResponse.status, 200, settingsText);
        const settings = JSON.parse(settingsText);
        assert.strictEqual(settings.limit, 7);
        assert.strictEqual(settings.total, 1);
        assert.ok(!JSON.stringify(settings).includes("alice-proxy.example.com"));

        const adminUsers = await fetch(`${base}/api/admin/users/audit`, { headers: { Cookie: owner.cookie } });
        const adminUsersBody = await adminUsers.json();
        const aliceAdminDto = Object.values(adminUsersBody.users).find(user => user.username === "alice");
        assert.strictEqual(aliceAdminDto.proxiesCount, 1);
        assert.ok(!JSON.stringify(aliceAdminDto).includes("urlEnc"));

        const proxyPage = fs.readFileSync(path.join(ROOT, "php/pages/my_proxies.php"), "utf8");
        assert.ok(proxyPage.includes("id=\"proxy-search\""));
        assert.ok(proxyPage.includes("id=\"proxy-page-size\""));
        assert.ok(proxyPage.includes("data-proxy-row"));
        assert.ok(proxyPage.includes("json_decode"));

        console.log("PASS private proxy HTTP APIs enforce pre-add testing, bulk/CSV/JSON handling, pagination UI, authentication, CSRF, owner-only settings, and cross-user isolation");
    } finally {
        if (child.exitCode === null) {
            child.kill("SIGTERM");
            for (let i = 0; i < 50 && child.exitCode === null; i++) await sleep(100);
            if (child.exitCode === null) child.kill("SIGKILL");
        }
    }
}

main().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
