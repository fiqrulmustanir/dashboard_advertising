#!/bin/bash
set -e

echo "deployment docker-v.3.0.2 - app:$APPNAME"

APPPATH="${APPPATH%/}"

echo "prepare deploy destination - app:$APPNAME"
mkdir -p $APPPATH/$APPNAME/src
mkdir -p $APPPATH/$APPNAME/vols
mkdir -p $APPPATH/$APPNAME/img
# stop latest container
cd $APPPATH/$APPNAME/img/
docker-compose stop && docker-compose rm -f

# Check if the project is already cloned
if [ ! -d "$APPPATH/$APPNAME/src/.git" ]; then
  echo "Project not found, cloning the repository..."
  cd $APPPATH/$APPNAME/src
  # Ensure the directory is empty before cloning
  rm -rf *
  echo "REPO_URL : $REPO_URL"
  GIT_SSH_COMMAND="ssh -o StrictHostKeyChecking=accept-new" git clone -b $BRANCH $REPO_URL .
else
  echo "Project already cloned, pulling the latest changes..."
  cd $APPPATH/$APPNAME/src
  git checkout -- .
  if [ -n "$REPO_URL" ]; then
    git remote set-url origin "$REPO_URL"
  fi
  GIT_SSH_COMMAND="ssh -o StrictHostKeyChecking=accept-new" git pull origin $BRANCH
fi

echo "set environment - app:$APPNAME"
cd $APPPATH/$APPNAME/src/deploy-ext
echo $ENV_DEPLOY | base64 --decode > .envorig
envsubst < .envorig > .env
set -a
source .env
envsubst '${APPNAME},${SSL_MODE},${NGINX_PORT}, ${SSL_CMN}' < app-tpl.conf > app.conf

if [[ $MODE_ENV = 'production' ]]
then
  echo "set ssl mode - app:$APPNAME"
  mkdir -p sslcert
  grep 'SSLKEY=' .env | sed "s/^SSLKEY='\{0,1\}//;s/'\{0,1\}$//" | base64 --decode > sslcert/server.key
  grep 'SSLCERT=' .env | sed "s/^SSLCERT='\{0,1\}//;s/'\{0,1\}$//" | base64 --decode > sslcert/ssl-bundle.crt
  cat <<EOT >> app.conf
    server {
        listen 80 default_server;
        server_name _;
        return 301 https://\$host\$request_uri;
    }
EOT
else
  echo "set only http mode - app:$APPNAME"
fi

envsubst < docker-compose-tpl.yml > docker-compose.yml

echo "cleanup - app:$APPNAME"
cp -rf docker-compose.yml $APPPATH/$APPNAME/img/docker-compose.yml
cp -rf docker-compose.yml $APPPATH/$APPNAME/img/docker-compose.yml.$COMMIT

echo "build container - app:$APPNAME"
docker-compose -f docker-compose.yml up -d --build
docker info
docker container ls -a
docker-compose ps

echo "prune unused data - app:$APPNAME"
docker system prune --force

echo "finish - app:$APPNAME"