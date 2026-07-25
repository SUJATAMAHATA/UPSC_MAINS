const fs = require("fs");
const path = require("path");
const { authenticate } = require("@google-cloud/local-auth");
const { google } = require("googleapis");

const SCOPES = [
    "https://www.googleapis.com/auth/drive.file",
];

const CREDENTIALS_PATH = path.join(__dirname, "credentials.json");
const TOKEN_PATH = path.join(__dirname, "token.json");

async function authorize() {

    const auth = await authenticate({
        scopes: SCOPES,
        keyfilePath: CREDENTIALS_PATH,
    });

    fs.writeFileSync(
        TOKEN_PATH,
        JSON.stringify(auth.credentials, null, 2)
    );

    console.log("\nRefresh token saved to token.json\n");
}

authorize().catch(console.error);