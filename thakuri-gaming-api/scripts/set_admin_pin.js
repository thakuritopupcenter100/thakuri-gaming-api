const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const ENV_PATH = path.join(__dirname, '..', '.env');

function hashAdminPin(pin) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
    return `${salt}:${hash}`;
}

function upsertEnvVar(envPath, key, value) {
    let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    const lineRegex = new RegExp(`^${key}=.*$`, 'm');
    const newLine = `${key}=${value}`;

    if (lineRegex.test(content)) {
        content = content.replace(lineRegex, newLine);
    } else {
        if (content.length > 0 && !content.endsWith('\n')) {
            content += '\n';
        }
        content += `${newLine}\n`;
    }

    fs.writeFileSync(envPath, content, 'utf8');
}

function promptPin(promptText) {
    return new Promise((resolve) => {
        if (!process.stdin.isTTY) {
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            rl.question(promptText, (answer) => {
                rl.close();
                resolve(answer);
            });
            return;
        }

        process.stdout.write(promptText);
        const stdin = process.stdin;
        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding('utf8');

        let input = '';
        const onData = (char) => {
            if (char === '\r' || char === '\n' || char === '\u0004') {
                stdin.setRawMode(false);
                stdin.pause();
                stdin.removeListener('data', onData);
                process.stdout.write('\n');
                resolve(input);
            } else if (char === '\u0003') {
                stdin.setRawMode(false);
                process.stdout.write('\n');
                process.exit(1);
            } else if (char === '\u007f' || char === '\b') {
                if (input.length > 0) {
                    input = input.slice(0, -1);
                }
            } else {
                input += char;
            }
        };

        stdin.on('data', onData);
    });
}

async function main() {
    const pin = await promptPin('Enter new Admin PIN (min 4 characters): ');
    if (!pin || pin.length < 4) {
        console.error('Error: Admin PIN must be at least 4 characters long.');
        process.exit(1);
    }

    const confirmPin = await promptPin('Confirm new Admin PIN: ');
    if (pin !== confirmPin) {
        console.error('Error: PINs do not match. No changes made.');
        process.exit(1);
    }

    const pinHash = hashAdminPin(pin);
    upsertEnvVar(ENV_PATH, 'ADMIN_PIN_HASH', pinHash);
    console.log('Success: ADMIN_PIN_HASH updated in .env. Restart the API server to apply.');
}

main().catch((err) => {
    console.error('Failed to set Admin PIN:', err.message);
    process.exit(1);
});
