#!/bin/bash

function program_is_installed {
  local return_=1

  type $1 >/dev/null 2>&1 || { local return_=0; }
  echo "$return_"
}

# Amazon Linux 2023 (dnf)
sudo dnf update -y
sudo dnf install ruby wget -y
cd /home/ec2-user
wget https://aws-codedeploy-eu-central-1.s3.eu-central-1.amazonaws.com/latest/install
sudo chmod +x ./install
sudo ./install auto

# Check if NodeJs is installed. If not, install it
if [ $(program_is_installed node) == 0 ]; then
  curl -fsSL https://rpm.nodesource.com/setup_26.x | sudo bash -
  sudo dnf install -y nodejs
fi

if [ $(program_is_installed git) == 0 ]; then
  sudo dnf install git -y
fi

if [ $(program_is_installed docker) == 0 ]; then
  sudo dnf install docker -y
  sudo systemctl enable --now docker
  sudo docker run --name chatapp-redis -p 6379:6379 --restart always --detach redis:8.12-alpine
fi

if [ $(program_is_installed pm2) == 0 ]; then
  npm install -g pm2
fi

cd /home/ec2-user

git clone -b main https://github.com/tkach-code/RefChatBackend.git # replace this github url with your url of your own project
cd RefChatBackend # set your project name
npm install
aws s3 sync s3://chatapp-env-files/backend/develop . # update with your s3 bucket
unzip env-file.zip
cp .env.develop .env
npm run build
npm run start
