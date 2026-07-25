const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const chokidar = require("chokidar");

const {
    uploadDb,
    downloadDb,
    testConnection,
} = require("./drive");

const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || process.env.BACKEND_PORT || 10000);

const dbFile = path.join(__dirname, "db.json");

let uploadTimer = null;
let isDirty = false;
let isUploading = false;

/**
 * Upload only if required.
 */
async function uploadIfNeeded(force = false) {

    if (!force && !isDirty) {
        return;
    }

    if (isUploading) {
        console.log("[Uploader] Upload already in progress. Skipping...");
        return;
    }

    isUploading = true;

    try {

        console.log("[Uploader] Uploading db.json to Google Drive...");

        await uploadDb();

        isDirty = false;

        console.log("[Uploader] Upload successful.");

    } catch (err) {

        console.error("[Uploader] Upload failed:", err.message);

    } finally {

        isUploading = false;

    }
}

/**
 * Watch db.json for modifications.
 */
function watchDatabase() {

    console.log("[Watcher] Watching db.json...");

    chokidar
        .watch(dbFile, {
            ignoreInitial: true,
        })
        .on("change", () => {

            console.log("[Watcher] db.json changed");

            isDirty = true;

            clearTimeout(uploadTimer);

            uploadTimer = setTimeout(() => {
                uploadIfNeeded();
            }, 5000);

        });

}

/**
 * Start json-server.
 */
function startJsonServer() {

    const jsonServerEntry = path.join(
        __dirname,
        "node_modules",
        "json-server",
        "lib",
        "cli",
        "bin.js"
    );

    const child = spawn(
        process.execPath,
        [
            jsonServerEntry,
            "--watch",
            dbFile,
            "--host",
            host,
            "--port",
            String(port),
        ],
        {
            cwd: __dirname,
            stdio: "inherit",
            env: process.env,
        }
    );

    child.on("exit", (code) => {

        console.error(`[Server] json-server exited with code ${code}`);

        process.exit(code || 1);

    });

}

/**
 * Graceful shutdown.
 */
async function shutdown(signal) {

    console.log(`\n[Server] ${signal} received.`);

    clearTimeout(uploadTimer);

    try {

        await uploadIfNeeded(true);

    } catch (err) {

        console.error("[Server]", err.message);

    }

    console.log("[Server] Shutdown complete.");

    process.exit(0);

}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("beforeExit", () => uploadIfNeeded(true));

/**
 * Main startup.
 */
(async () => {

    console.log("[Server] Starting application...");

    const connected = await testConnection();

    if (connected) {

        try {

            console.log("[Server] Restoring latest backup...");

            await downloadDb();

        } catch (err) {

            console.error(
                "[Server] Backup restore failed:",
                err.message
            );

            console.log("[Server] Using local db.json");

        }

    } else {

        console.log("[Server] Google Drive unavailable.");

    }

    /**
     * Ensure db.json always exists.
     */
    if (!fs.existsSync(dbFile)) {

        console.log("[Server] Creating new db.json");

        fs.writeFileSync(
            dbFile,
            JSON.stringify(
                {
                    progress: [],
                    currentAffairs: [],
                    answers: [],
                    "$schema": "./node_modules/json-server/schema.json"
                },
                null,
                2
            )
        );

    }

    watchDatabase();

    console.log(
        `[Server] Starting json-server on ${host}:${port}`
    );

    startJsonServer();

})();