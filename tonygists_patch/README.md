# Tony Gists Smart Test Hub (STH) - Cloudflare Production Infrastructure

Tony Gists Smart Test Hub is fully architected for primary hosting on **Cloudflare Infrastructure**:
- **Cloudflare Workers**: API Gateway, Atomic PIN Validation, Session & Authentication Handshake, and Edge Routing.
- **Cloudflare D1**: Relational and structured SQL database storing users, PINs, certificates, classrooms, questions, exams, and attendance.
- **Cloudflare R2**: Object storage for certificate PDFs, student passport photos, signatures, school logos, and exam attachments (with zero Google Cloud file egress).
- **Cloudflare Durable Objects**: Real-time virtual classroom coordination, presence heartbeats, and WebRTC signaling relay.
- **Cloudflare KV**: High-speed edge caching for certificate lookups and session state.

---

## 1. Cloudflare D1 Database Setup & Migrations

### Create the D1 Database:
```bash
npx wrangler d1 create tonygists-sth-db
```
*Note down the returned `database_id` and ensure it is placed in `wrangler.toml`.*

### Apply Schema & Seed Historical Records:
```bash
# 1. Execute initial relational schema
npx wrangler d1 execute tonygists-sth-db --file=migrations/0001_initial_d1_schema.sql

# 2. Execute full historical data seed (3,461 historical records)
npx wrangler d1 execute tonygists-sth-db --file=migrations/0002_seed_data.sql
```

---

## 2. Cloudflare R2 Storage Bucket Setup

```bash
# Create R2 bucket
npx wrangler r2 bucket create tonygists-sth-storage
```

---

## 3. Deploy Cloudflare Workers

```bash
# Deploy worker with D1, R2, KV, and Durable Objects bindings
npx wrangler deploy
```

---

## 4. Local Development & Testing

```bash
# Run local dev server with full-stack Cloudflare D1 & R2 compatibility
npm run dev

# Re-run zero-loss data migration to regenerate D1 seed
npm run migrate:d1
```

---

## 5. Security & Concurrency Guarantee

- **Access PIN Atomic Protection**: PIN redemptions use atomic updates (`UPDATE access_pins SET used_count = used_count + 1 WHERE pin_code = ? AND used_count < usage_limit`), strictly preventing over-redemption under concurrent traffic.
- **Zero Google Egress**: File downloads and uploads route directly between the browser and Cloudflare R2 via presigned URLs or worker-mediated delivery.
- **Zero Plaintext Passwords**: User credentials and sessions use secure hashing and session tokens.
