#!/usr/bin/env bash
set -euo pipefail

# AutoMind Studio / Autoassembler — One-Command Bare-Metal Self-Host Launcher
# Requires Node.js 22+ (native TypeScript ESM support).

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22+ is required. Install from https://nodejs.org/ and retry." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "${NODE_MAJOR}" -lt 22 ]; then
  echo "Error: Node.js 22+ is required (found v$(node -v))." >&2
  exit 1
fi

if [ ! -f ".env" ]; then
  echo "Creating .env from .env.example with a freshly generated MCP_ADMIN_TOKEN..."
  cp .env.example .env
  ADMIN_TOKEN="am_admin_$(node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))")"
  if grep -q '^MCP_ADMIN_TOKEN=' .env; then
    node -e "
      const fs = require('node:fs');
      const raw = fs.readFileSync('.env', 'utf8');
      fs.writeFileSync('.env', raw.replace(/^MCP_ADMIN_TOKEN=.*/m, 'MCP_ADMIN_TOKEN=${ADMIN_TOKEN}'), 'utf8');
    "
  else
    printf '\nMCP_ADMIN_TOKEN=%s\n' "${ADMIN_TOKEN}" >> .env
  fi
  chmod 600 .env
  echo "Saved .env (permissions 600). Use MCP_ADMIN_TOKEN from .env to unlock Settings & MCP."
fi

if [ ! -d "node_modules" ]; then
  echo "Installing dependencies..."
  npm install --no-audit --no-fund
fi

if [ ! -d "dist" ] || [ "${REBUILD:-0}" = "1" ]; then
  echo "Building production frontend bundle..."
  npm run build
fi

export NODE_ENV=production
echo "Starting AutoMind Studio (self-hosted production mode)..."
exec node server.ts
