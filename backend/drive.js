const { google } = require("googleapis");
const fs = require("fs");
const path = require("path");

const DB_FILE = path.join(__dirname, "db.json");

const FOLDER_ID =
    process.env.GOOGLE_DRIVE_FOLDER_ID ||
    "194IUdqYUFIQs6aH1El0EEHWH-XzC8vqm";

/* ---------------- OAuth2 Authentication ---------------- */

const credentialsPath =
    process.env.GOOGLE_CREDENTIALS_FILE ||
    path.join(__dirname, "credentials.json");

const tokenPath =
    process.env.GOOGLE_TOKEN_FILE ||
    path.join(__dirname, "token.json");

const credentials = require(credentialsPath);
const token = require(tokenPath);

const { client_id, client_secret, redirect_uris } =
    credentials.installed || credentials.web;

const oauth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    redirect_uris[0]
);

oauth2Client.setCredentials(token);

const drive = google.drive({
    version: "v3",
    auth: oauth2Client,
});

/* ------------------------------------------------------- */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function retry(fn, retries = 3, delay = 2000) {
    let lastError;

    for (let i = 1; i <= retries; i++) {
        try {
            return await fn();
        } catch (err) {
            lastError = err;

            console.log(
                `[Google Drive] Attempt ${i}/${retries} failed: ${err.message}`
            );

            if (i < retries) {
                await sleep(delay);
            }
        }
    }

    throw lastError;
}

async function getExistingFile() {
    const response = await drive.files.list({
        q: `'${FOLDER_ID}' in parents and name='db.json' and trashed=false`,
        fields: "files(id,name,size,modifiedTime)",
        pageSize: 1,
    });

    return response.data.files.length
        ? response.data.files[0]
        : null;
}

async function uploadDb() {
    return retry(async () => {

        if (!fs.existsSync(DB_FILE)) {
            throw new Error("db.json not found");
        }

        const existing = await getExistingFile();

        if (existing) {

            await drive.files.update({
                fileId: existing.id,
                media: {
                    mimeType: "application/json",
                    body: fs.createReadStream(DB_FILE),
                },
            });

            console.log(
                `[Google Drive] Updated db.json (${new Date().toISOString()})`
            );

        } else {

            await drive.files.create({
                requestBody: {
                    name: "db.json",
                    parents: [FOLDER_ID],
                },
                media: {
                    mimeType: "application/json",
                    body: fs.createReadStream(DB_FILE),
                },
            });

            console.log(
                `[Google Drive] Uploaded new db.json (${new Date().toISOString()})`
            );
        }
    });
}

async function downloadDb() {
    return retry(async () => {

        const existing = await getExistingFile();

        if (!existing) {
            console.log("[Google Drive] No backup found. Using local db.json.");
            return false;
        }

        const destination = fs.createWriteStream(DB_FILE);

        const response = await drive.files.get(
            {
                fileId: existing.id,
                alt: "media",
            },
            {
                responseType: "stream",
            }
        );

        await new Promise((resolve, reject) => {
            response.data
                .pipe(destination)
                .on("finish", resolve)
                .on("error", reject);
        });

        console.log(
            `[Google Drive] Downloaded latest db.json (${new Date().toISOString()})`
        );

        return true;
    });
}

async function testConnection() {
    try {

        const about = await drive.about.get({
            fields: "user",
        });

        console.log(
            `[Google Drive] Connected as ${about.data.user.displayName}`
        );

        return true;

    } catch (err) {

        console.error(
            "[Google Drive] Authentication failed:",
            err.message
        );

        return false;
    }
}

module.exports = {
    uploadDb,
    downloadDb,
    testConnection,
};