const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { spawnSync } = require('node:child_process');

const ENV_PATH = path.join(__dirname, '..', '.env');
const ROOT_DIR = path.join(__dirname, '..', '..');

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

function promptHidden(promptText) {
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
    const localOnly = process.argv.includes('--local-only');
    const rawSecret = await promptHidden('Enter MATRIX_WEBHOOK_SECRET (input hidden): ');
    const secret = String(rawSecret || '').trim();

    if (!secret || secret.length < 8) {
        console.error('Error: MATRIX_WEBHOOK_SECRET appears empty or too short. No changes made.');
        process.exit(1);
    }

    upsertEnvVar(ENV_PATH, 'MATRIX_WEBHOOK_SECRET', secret);
    console.log('MATRIX_WEBHOOK_SECRET_LOCAL_PRESENT=true');

    if (localOnly) {
        return;
    }

    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const res = spawnSync(
        npxCmd,
        ['--no-install', 'vercel', 'env', 'add', 'MATRIX_WEBHOOK_SECRET', 'production', '--type', 'secret'],
        {
            cwd: ROOT_DIR,
            input: secret,
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe']
        }
    );

    if (res.status !== 0) {
        console.error('VERCEL_MATRIX_WEBHOOK_SECRET_ADDED=false');
        process.exit(1);
    }

    console.log('VERCEL_MATRIX_WEBHOOK_SECRET_ADDED=true');
}

main().catch((err) => {
    console.error('Failed to configure MATRIX_WEBHOOK_SECRET:', err.message);
    process.exit(1);
});
