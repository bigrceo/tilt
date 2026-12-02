#!/bin/bash
# scripts/set-ca.sh 0x<coin address>   writes the CA into the site and redeploys
set -e
[[ "$1" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "usage: scripts/set-ca.sh 0x<address>"; exit 1; }
sed -i '' "s|ca: \"[^\"]*\"|ca: \"$1\"|" public/brand.js
npx wrangler deploy
