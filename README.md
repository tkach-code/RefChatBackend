# RefChatBackend App Backend

RefChatBackend App backend server is an interesting real-time social network application. It is developed using [node.js](https://nodejs.org/en/), [typescript](https://www.typescriptlang.org/), [redis](https://redis.io/download/) and [mongodb](https://www.mongodb.com/docs/manual/administration/install-community/).

## Features

1. Signup and signin authentication
2. Forgot password and reset password
3. Change password when logged in
4. Create, read, update and delete posts
5. Post reactions
6. Comments
7. Followers, following, block and unblock
8. Private chat messaging with text, images, gifs, and reactions
9. Image upload
10. In-app notification and email notification

## Main tools

- Node.js
- Typescript
- MongoDB
- Mongoose
- Redis
- Express
- BullMQ
- PM2
- AWS
- Terraform
- Nodemailer (with Mailpit)
- Openinary (self-hosted image and video storage)
- Jest
- Lodash
- Socket.io

## Requirements

- Node 26 or higher (see `.nvmrc`)
- Redis ([https://redis.io/download/](https://redis.io/download/))
- MongoDB ([https://www.mongodb.com/docs/manual/administration/install-community/](https://www.mongodb.com/docs/manual/administration/install-community/))
- Typescript
- Openinary for images and video [https://github.com/openinary/openinary](https://github.com/openinary/openinary) (started by `docker compose up -d`; `make openinary-key` puts its API key in `.env`)
- Mailpit for email [https://mailpit.axllent.org/](https://mailpit.axllent.org/) (started by `docker compose up -d`)

You'll need to copy the contents of `.env.development.example`, add to `.env` file and update with the necessary information.

## Local Installation

- There are three different branches develop, staging and main. The develop branch is the default branch.

```bash
cd RefChatBackend
npm install
```
- To start the server after installation, run
```bash
npm run dev
```
- Inside the `setupServer.ts` file, comment the line `sameSite: 'none'`.
- You'll need to uncomment that line again before you deploy to AWS.

Make sure MongoDB and Redis are running: `docker compose up -d` starts them (MongoDB 9, Redis 8) together with Mailpit and Openinary. Every local service uses the test login `admin` / `YH2xFchzgufv`; see the header of `docker-compose.yml`.

## Unit tests

- You can run the command `npm run test` to execute the unit tests added to the features controllers.

## API Endpoints

- The actual endpoints for the application can be found inside the folder named `endpoints`.
- The endpoint files all have a `.http` extension.
- Update the endpoints http files before using.
- The files inside the endpoints folder contains APIs for
  - Authentication
  - Chat
  - Comments
  - Followers, following, block and unblock
  - Health
  - Images
  - Notification
  - Posts
  - Reactions
  - User

## View Data

- `docker compose --profile tools up -d` (or `make up-tools`) also starts Redis Commander at http://localhost:8082 and Mongo Express at http://localhost:8081; log in with `admin` / `YH2xFchzgufv`.
- Download mongodb compass to view data. [https://www.mongodb.com/try/download/compass](https://www.mongodb.com/try/download/compass).

# AWS Setup

- You can create an account on AWS if you don't have one already.
- Download and install aws cli.
- On AWS, create an IAM user. You'll get a key and secret.
- Use aws configure command to add your iam secret and key to your local machine.
- To deploy the backend server on AWS, it is required you have a domain to use.

## AWS Resources Used

- VPC
- Subnets
- Internet gateways
- Route tables
- Elastic ips
- Nat gateways
- Security groups
- ALB target groups
- Route53
- AWS Certificate Manager
- Application load balancers
- IAM roles
- Elasticache
- EC2 launch config
- EC2 instances
- Autoscaling group
- S3
- Code deploy
- Cloudwatch

## AWS Infrastructure Setup with Terraform

- Make sure to uncomment this line `sameSite: 'none'` inside `setupServer.ts` file.
- Install [terraform](https://www.terraform.io/downloads)
- Terraform stores state about your managed infrastructure and configuration. This state is used by Terraform to map real world resources to your configuration, keep track of metadata, and to improve performance for large infrastructures.
- This state is stored by default in a local file named "terraform.tfstate", but it can also be stored remotely, which works better in a team environment.
- Update the `variables.tf` file with the correct data. Update the properties with comments.
- To store your terraform remote state on AWS, first create a unique S3 bucket with a sub-folder name called `develop`.
- Add that S3 bucket name to `main.tf` file. Also add your region to the file.
- Create a keyPair on AWS. Keep the key safe on your local machine and add the name of the keyPair to `ec2_launch_config.tf` and `bastion_hosts.tf` files.
- Before running the terraform apply command to your resources, you need to
  - create a new s3 bucket to store env files
  - inside the created s3 bucket, add a sub-folder called backend and inside the backend folder another sub-folder called develop. Bucket path should be something like `<your-s3-bucket>/backend/develop`
  - in your project, create a `.env.develop` file. Add the contents of `.env` to the new file.
  - the contents of `.env.develop` needs to be properties that will be used when deployed
    - `DATABASE_URL` should be an actual mongodb url. You can create an account on [mongodb atlas](https://www.mongodb.com/atlas/database) and create a new database.
    - `NODE_ENV` can be set to production
    - `CLIENT_URL` can be set to the frontend application local url or actual domain
    - `API_URL` should be `https://api.dev.<your-backend-domain>` that you specified inside your terraform `variables.tf` file.
    - `SMTP_HOST` and `SMTP_PORT` should point at a Mailpit instance the server can reach.
  - after updating the `.env.develop` file, you can zip it and upload it to the new s3 bucket you created to store env files. Upload using aws cli
    - `zip env-file.zip .env.develop`. The file must be called `env-file.zip`.
    - `aws --region <your-region> s3 cp env-file.zip s3://<your-s3-bucket>/backend/develop/`
- Go into the `user-data.sh` and `update-env-file.sh` files and update.
- Once the `env-file.zip` has been added to your s3 bucket, you can execute inside the `deploy` folder, the commands:
  - `terraform init`
  - `terraform validate`
  - `terraform fmt`
  - `terraform plan`
  - `terraform apply -auto-approve`
- It will take sometime to create the resources. If everything works well, you should be able to access the backend dev api endpoints.
- To destroy all created resources, run
  - `terraform destroy`

## Makefile commands

```bash
make install
make up
make dev
```
