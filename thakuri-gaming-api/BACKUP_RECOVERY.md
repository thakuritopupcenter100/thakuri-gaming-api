# Backup and Recovery Guide — Thakuri Topup

## 1. What Is Backed Up

Each backup snapshot created by `scripts/backup.js` captures:
1. **MongoDB collections** (`db/*.json`):
   - `counters`, `users`, `games`, `packages`, `orders`, `paymentaccounts`, `suppliersettings`, `sitesettings`
   - `media` (MongoDB binary payment proofs & site assets, serialized safely via base64)
   - `webhookevents` (Matrix webhook deduplication & audit log)
   - `distributedlocks` (active polling/dispatch locks)
   - `passwordaccessrequests`, `passwordaccessaudits` (owner PIN access audit trail)
2. **Legacy payment proof uploads** (`uploads/*`):
   - Any local uploaded files from `thakuri-gaming-api/uploads/`
3. **Manifest** (`manifest.json`):
   - Timestamp, database name, document counts, and upload file count.

Backups are saved under `thakuri-gaming-api/backups/backup-<YYYY-MM-DD_HHmmss>/` (ignored by `.gitignore` so sensitive data and credentials are never committed).

## 2. Creating a Backup

Run from `thakuri-gaming-api/`:

```bash
node scripts/backup.js
```

For production, schedule this daily and copy `backups/` to off-server storage.

## 3. Restoring From a Backup

> [!WARNING]
> Live restore (`--confirm`) replaces all documents in the backed-up MongoDB collections with the snapshot's contents. Always run a dry-run first and take a fresh safety backup before restoring.

### Step 1: Dry-Run (Safe Inspection)
```bash
node scripts/restore.js --from backups/backup-YYYY-MM-DD_HHmmss
```

### Step 2: Execute Restore
```bash
node scripts/restore.js --from backups/backup-YYYY-MM-DD_HHmmss --confirm
```

To also overwrite existing files in `uploads/` with the backup copies:
```bash
node scripts/restore.js --from backups/backup-YYYY-MM-DD_HHmmss --confirm --overwrite-uploads
```

### Step 3: Post-Restore Verification
1. Start the server (`node server.js`) and check `/api/health`.
2. Confirm game catalog, payment QR accounts, orders, `/api/media/<id>` proofs, and `webhookevents` load properly.
