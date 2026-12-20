# 10. Configuration and deployment

[← Testing](09-testing.md) · [Index](README.md) · Next: [Extending →](11-extending.md)

## 10.1 Environment variables

Loaded by `dotenv` in [`src/config.ts`](../src/config.ts) into the `config` singleton. Template: [`.env.development.example`](../.env.development.example).

| Variable | Used for | Default if unset |
|---|---|---|
| `DATABASE_URL` | Mongo connection string | `mongodb://admin:YH2xFchzgufv@localhost:27017/chat-backend?authSource=admin` (the local compose login) |
| `JWT_TOKEN` | JWT signing secret | **required** |
| `NODE_ENV` | `development`/`test` → non-secure cookies | `''` |
| `SECRET_KEY_ONE`, `SECRET_KEY_TWO` | cookie-session signing keys | **required** |
| `CLIENT_URL` | CORS origin (HTTP + Socket.IO), reset-password link | **required** |
| `REDIS_HOST` | Redis URL (`redis://[user:password@]host:6379`) for cache, BullMQ and the Socket.IO adapter. Locally `redis://admin:YH2xFchzgufv@localhost:6379` | **required** |
| `OPENINARY_URL` | Openinary API the server uploads to | `http://localhost:4000` |
| `OPENINARY_PUBLIC_URL` | Base URL clients load media from (`{base}/t/{path}`), when it differs from `OPENINARY_URL` | `OPENINARY_URL` |
| `OPENINARY_API_KEY` | Openinary API key (`make openinary-key` fills it in locally); empty → startup warning, uploads fail with 503 | `''` |
| `SENDER_EMAIL` | From address | `no-reply@refchat.local` |
| `SMTP_HOST`, `SMTP_PORT` | Mailpit SMTP server (all environments) | `localhost`, `1025` |
| `OPS_USERNAME`, `OPS_PASSWORD` | HTTP Basic auth for `/queues`, `/api-monitoring` and `/env`. With no password those pages are open in development and return 404 elsewhere | `admin`, `''` |
| `API_URL` | Used only by [`seeds.ts`](../src/seeds.ts) | — |

`config.validateConfig()` runs at startup and throws, listing every missing value, when a **required** variable is unset or empty. The other variables fall back to the defaults above.

To add a variable: add a property and a constructor assignment in `Config` (and its name to `REQUIRED_KEYS` if it has no safe default), add it to `.env.development.example`, and add it to the deployed `.env.develop` (see below).

## 10.2 Local development

Prerequisites: Node 26 (`.nvmrc`) and Docker.

Every local service uses the test login `admin` / `YH2xFchzgufv`: the MongoDB root user, the Redis `admin` ACL user (the default user takes the same password), and the Mailpit, Mongo Express and Redis Commander web UIs. Openinary has no accounts; it uses the API key from `make openinary-key`.

```bash
docker compose up -d                  # MongoDB 9 :27017, Redis 8 :6379, Mailpit SMTP :1025 / UI :8025, Openinary :4000
                                      # --profile tools adds Mongo Express :8081 and Redis Commander :8082
cp .env.development.example .env      # fill in values; NODE_ENV=development
node tools/openinary-key.js           # = make openinary-key: copies the Openinary API key into .env
npm install
npm run dev                           # nodemon + ts paths, logs piped through bunyan, port 5000
```

- With `NODE_ENV=development` the session cookie is `SameSite=Lax` and not `Secure`, so plain HTTP works; nothing needs editing in [`setupServer.ts`](../src/setupServer.ts).
- The npm scripts and `make` targets work from bash on Linux/macOS and from PowerShell, cmd or Git Bash on Windows (GNU Make must be installed on Windows, e.g. `choco install make`).
- Useful tools: Bull Board at `/queues`, swagger-stats at `/api-monitoring`, redis-commander, MongoDB Compass.

### Scripts

| Script | What it does |
|---|---|
| `dev` | `nodemon -r tsconfig-paths/register src/app.ts \| bunyan` |
| `build` | `tsc` (TypeScript 7) → `build/`, then `tsc-alias` rewrites aliases to relative paths |
| `typecheck` | `tsc --noEmit` with TypeScript 7. Part of `make check`; tests transpile per file (`isolatedModules`) and don't type-check |
| `start` | `NODE_ENV=production pm2 start ./build/src/app.js -i 5 --attach --watch \| bunyan` |
| `stop` / `delete` | `pm2 stop all` / `pm2 delete all` |
| `test` | jest with coverage, `-w=1 --forceExit --detectOpenHandles`, run with `NODE_OPTIONS=--experimental-vm-modules` so Jest can load ESM-only packages (`jose`) |
| `lint:check` / `lint:fix` | ESLint 10 flat config (`eslint.config.mjs`, typescript-eslint, prettier): single quotes, semicolons required |
| `prettier:check` / `prettier:fix` | printWidth 140, singleQuote, no trailing commas |
| `seeds:dev` / `seeds:prod` | Create 10 fake users through `POST {API_URL}/signup` (generates canvas avatars) |

## 10.3 AWS infrastructure (Terraform)

All of it is in [`deploy/`](../deploy). Files are numbered in dependency order; values to fill in are in [`1-variables.tf`](../deploy/1-variables.tf). Remote state is an S3 backend configured in [`3-main.tf`](../deploy/3-main.tf). Needs Terraform ≥ 1.17 and AWS provider 6.x ([`2-version.tf`](../deploy/2-version.tf)). EC2 instances run Amazon Linux 2023 with Node 26 from NodeSource; Amazon Linux 2 can't run Node 26.

```mermaid
flowchart TB
    user((Users)) --> r53["Route53<br/>api.dev.(your-domain) alias"]
    r53 --> alb
    subgraph vpc["VPC 10.0.0.0/16 (2 AZs)"]
        subgraph pub["Public subnets 10.0.1.0/24, 10.0.2.0/24"]
            alb["ALB<br/>HTTPS (ACM cert) + HTTP listener"]
            nat["NAT gateway + EIP"]
            bastion["Bastion host"]
        end
        subgraph priv["Private subnets 10.0.3.0/24, 10.0.4.0/24"]
            asg["Auto Scaling Group<br/>EC2 t2.medium (launch config + user-data)<br/>pm2 -i 5"]
            redis["ElastiCache Valkey 9.2<br/>replication group (cache.t4g.micro)"]
        end
    end
    alb -- "target group → :5000 /health" --> asg
    asg --> redis
    asg -- via NAT --> mongo[("MongoDB Atlas")]
    asg -- "OPENINARY_URL (not provisioned here)" --> cloud[Openinary]
    cw["CloudWatch alarms<br/>scale-out / scale-in policies"] --> asg
    s3env[("S3 env bucket<br/>backend/develop/env-file.zip")] --> asg
    cd["CodeDeploy app + deployment group"] --> asg
    s3cd[("S3 CodeDeploy bucket")] --> cd
    bastion -. SSH .-> asg
```

| File(s) | Resources |
|---|---|
| `4-vpc` … `10-private_route_table` | VPC, 2 public + 2 private subnets, IGW, EIP, NAT, route tables |
| `11-security_groups` | bastion, ALB, ASG and ElastiCache security groups |
| `12-alb_target_group`, `15-alb`, `16-alb_route53_alias` | ALB, listeners and rule, target group, DNS alias |
| `13-route53`, `14-route53_certificate` | hosted-zone lookup, ACM certificate + DNS validation |
| `17-iam_ec2_roles` | EC2 role and instance profile (S3, CodeDeploy access) |
| `18-elasticache` | Valkey 9.2 (Redis-compatible) replication group + subnet group; engine version and parameter group (`default.valkey9`) are variables |
| `19-ami-data`, `20-ec2_launch_config`, `21-asg`, `22-asg_policy` | AMI, launch configuration, ASG, CPU-based scaling policies and alarms |
| `23-bastion_hosts` | bastion EC2 |
| `24-s3`, `25-iam_code_deploy`, `26-code_deploy` | CodeDeploy bucket, role, app and deployment group |

### Provisioning steps (summary of the project README)

1. Create the S3 state bucket and put its name and region in `3-main.tf`. Create an EC2 key pair and reference it in `20-ec2_launch_config.tf` and `23-bastion_hosts.tf`. Fill in `1-variables.tf`.
2. Create an env bucket. Put production values in `.env.develop` (`NODE_ENV=production`, Atlas `DATABASE_URL`, `API_URL=https://api.dev.<domain>`, `SMTP_HOST` of a reachable Mailpit …), then `zip env-file.zip .env.develop` and upload it to `s3://<bucket>/backend/develop/`.
3. Update the bucket names and repository URL in [`deploy/userdata/user-data.sh`](../deploy/userdata/user-data.sh) and [`update-env-file.sh`](../deploy/userdata/update-env-file.sh).
4. In `deploy/`, run `terraform init && terraform validate && terraform fmt && terraform plan && terraform apply -auto-approve`.

`update-env-file.sh` rewrites `REDIS_HOST` in the zipped env file to point at the ElastiCache endpoint.

## 10.4 Instance bootstrap and code deployment

```mermaid
sequenceDiagram
    participant ASG as New EC2 (user-data.sh)
    participant S3env as S3 env bucket
    participant GH as Git repo
    participant CD as CodeDeploy
    ASG->>ASG: yum install ruby/wget, CodeDeploy agent, Node LTS, git, docker (+ local redis container), pm2
    ASG->>GH: git clone -b main
    ASG->>S3env: aws s3 sync → unzip env-file.zip → .env
    ASG->>ASG: npm install, npm run build, npm run start
    Note over CD,ASG: later deployments
    CD->>ASG: BeforeInstall: scripts/before_install.sh (remove old dir)
    CD->>ASG: copy bundle → /home/ec2-user/chat-backend (appspec.yml)
    CD->>ASG: AfterInstall: scripts/after_install.sh (fetch env from S3, pm2 delete all, npm install)
    CD->>ASG: ApplicationStart: scripts/application_start.sh (npm run build, npm start)
```

Files: [`appspec.yml`](../appspec.yml), [`scripts/before_install.sh`](../scripts/before_install.sh), [`scripts/after_install.sh`](../scripts/after_install.sh), [`scripts/application_start.sh`](../scripts/application_start.sh).

There is no CI pipeline definition in this repository. The README mentions `develop`, `staging` and `main` branches, and CodeDeploy bundles are uploaded to the CodeDeploy S3 bucket.
