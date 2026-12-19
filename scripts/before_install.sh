#!/bin/bash

DIT="/home/ec2-user/chat-backend"
if [ -d "$DIR" ]; then
  cd /home/ec2-user
  sudo rm -rf chat-backend
else
  echo "Directory does not exist"
fi
